/**
 * 程序化材质烘焙：把原型里每一帧重复绘制的卡包、卡面、卡背、光晕，
 * 在启动时一次性画到离屏 Canvas，再用 drawImage 贴到主画布。
 *
 * 这样做的原因：小程序 Canvas 2D 没有 ctx.filter，也不保证有
 * createConicGradient / createPattern；把渐层、箔片、噪点、柔光全部烘成位图，
 * 既绕开 API 差异，也把每帧成本压到「几次 drawImage」。
 *
 * 尺寸策略（内存优先）：
 *   - 背景 540×960、暗角 270×480（放大 2× 使用，本身就是柔和渐变）
 *   - 卡包 520×794、卡背 600×688、主角卡面 600×688，其余卡面 300×344
 *   - 光晕 256×256，按需缩放
 */
import { mulberry32, hashStr } from './rng';
import { LAYOUT } from './ceremony';
import { FONT_STACK, star4, roundRect, spacedText, measureSpaced } from './draw';
import type { Tier } from './ceremony';

export type CanvasFactory = (w: number, h: number) => any;

export type RarityKey = 'N' | 'R' | 'SR' | 'SSR';

export interface FaceSpec {
  id: string;
  word: string;
  phonetic: string;
  zh: string;
  pos: string;
  level: string;
  rarity: RarityKey;
}

export interface Art {
  bg: any;
  vignette: any;
  pack: any;
  seal: any;
  back: any;
  faces: any[];
  glowWhite: any;
  glowGold: any;
  glowBlue: any;
  shadow: any;
}

interface Palette {
  a: string;
  b: string;
  head: [string, string, string];
  accent: string;
  ink: string;
  label: string;
  stars: number;
  mascot: 'star' | 'drop' | 'petal' | 'blob' | 'triangle';
}

export const RARITY_PALETTE: Record<RarityKey, Palette> = {
  N: {
    a: '#c9ccb4',
    b: '#8f947c',
    head: ['#f0f5e6', '#dbe7c8', '#bed2a8'],
    accent: '#7fa06a',
    ink: '#7c8069',
    label: '常见',
    stars: 0,
    mascot: 'blob',
  },
  R: {
    a: '#6fb4ff',
    b: '#2f6bff',
    head: ['#e2f0ff', '#bcd9ff', '#94b6f0'],
    accent: '#3f6ee8',
    ink: '#2f6bff',
    label: '稀有',
    stars: 1,
    mascot: 'drop',
  },
  SR: {
    a: '#b985ff',
    b: '#7b3cff',
    head: ['#f7e6ff', '#e2bdf9', '#c99ae8'],
    accent: '#9b4fe0',
    ink: '#7b3cff',
    label: '史诗',
    stars: 2,
    mascot: 'petal',
  },
  SSR: {
    a: '#ffb03a',
    b: '#ff5e8a',
    head: ['#fff2cb', '#ffdc95', '#f7c3cb'],
    accent: '#ef9d24',
    ink: '#c06a18',
    label: '传说',
    stars: 3,
    mascot: 'star',
  },
};

function safeCanvas(factory: CanvasFactory, w: number, h: number, s: number): { c: any; g: any } | null {
  try {
    const c = factory(Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s)));
    if (!c) return null;
    c.width = Math.max(1, Math.round(w * s));
    c.height = Math.max(1, Math.round(h * s));
    const g = c.getContext('2d');
    if (!g) return null;
    g.scale(s, s);
    return { c, g };
  } catch (e) {
    return null;
  }
}

function ellipse(g: any, cx: number, cy: number, rx: number, ry: number, rot = 0): void {
  g.save();
  g.translate(cx, cy);
  g.rotate(rot);
  g.scale(rx, ry);
  g.beginPath();
  g.arc(0, 0, 1, 0, Math.PI * 2);
  g.restore();
}

function fitFont(g: any, text: string, maxWidth: number, start: number, weight: number): number {
  let size = start;
  do {
    g.font = `${weight} ${size}px ${FONT_STACK}`;
    if (g.measureText(text).width <= maxWidth) break;
    size -= 1;
  } while (size > 8);
  return size;
}

function radialSprite(factory: CanvasFactory, size: number, stops: Array<[number, string]>): any {
  const made = safeCanvas(factory, size, size, 1);
  if (!made) return null;
  const { c, g } = made;
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [p, col] of stops) grd.addColorStop(p, col);
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  return c;
}

/* ------------------------------------------------------------------ *
 * 背景
 * ------------------------------------------------------------------ */
function buildBg(factory: CanvasFactory): any {
  const made = safeCanvas(factory, 540, 960, 1);
  if (!made) return null;
  const { c, g } = made;
  const W = 540;
  const H = 960;

  const base = g.createLinearGradient(0, 0, W * 0.25, H);
  base.addColorStop(0, '#cde8fb');
  base.addColorStop(0.34, '#eef2f4');
  base.addColorStop(0.58, '#f8f0ea');
  base.addColorStop(0.82, '#fbd9e6');
  base.addColorStop(1, '#f9d0e0');
  g.fillStyle = base;
  g.fillRect(0, 0, W, H);

  const bloom = (x: number, y: number, r: number, col: string) => {
    const rg = g.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, col);
    rg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = rg;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  };
  bloom(470, 130, 310, 'rgba(186,224,250,.55)');
  bloom(540, 590, 380, 'rgba(255,196,220,.50)');
  bloom(30, 750, 350, 'rgba(255,236,198,.55)');
  bloom(70, 210, 260, 'rgba(205,232,250,.45)');

  g.fillStyle = 'rgba(58,70,105,.055)';
  for (let y = 6; y < H; y += 12) {
    for (let x = 6; x < W; x += 12) {
      g.beginPath();
      g.arc(x, y, 0.75, 0, Math.PI * 2);
      g.fill();
    }
  }

  const rnd = mulberry32(777);
  for (let i = 0; i < 16; i += 1) {
    const x = rnd() * W;
    const y = rnd() * H;
    const r = 20 + rnd() * 75;
    const rg = g.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, 'rgba(255,255,255,.16)');
    rg.addColorStop(0.6, 'rgba(255,255,255,.05)');
    rg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = rg;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }

  const vg = g.createRadialGradient(W / 2, H * 0.46, 200, W / 2, H * 0.46, 575);
  vg.addColorStop(0, 'rgba(255,255,255,0)');
  vg.addColorStop(1, 'rgba(120,110,140,.10)');
  g.fillStyle = vg;
  g.fillRect(0, 0, W, H);
  return c;
}

function buildVignette(factory: CanvasFactory): any {
  const made = safeCanvas(factory, 270, 480, 1);
  if (!made) return null;
  const { c, g } = made;
  const vg = g.createRadialGradient(135, 240, 105, 135, 240, 295);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(60,40,80,.13)');
  g.fillStyle = vg;
  g.fillRect(0, 0, 270, 480);
  return c;
}

/* ------------------------------------------------------------------ *
 * 卡包与封条
 * ------------------------------------------------------------------ */
function buildPack(factory: CanvasFactory, label: string): any {
  const pw = LAYOUT.spriteW;
  const ph = LAYOUT.spriteH;
  const made = safeCanvas(factory, pw, ph, 1);
  if (!made) return null;
  const { c: canvas, g } = made;

  g.save();
  roundRect(g, { x: 0, y: 0, w: pw, h: ph }, 8);
  g.clip();

  const base = g.createLinearGradient(40, 0, pw - 30, ph);
  base.addColorStop(0, '#3d51f6');
  base.addColorStop(0.28, '#2a41ee');
  base.addColorStop(0.62, '#2034dc');
  base.addColorStop(1, '#1826b6');
  g.fillStyle = base;
  g.fillRect(0, 0, pw, ph);

  const sh = g.createLinearGradient(0, 0, pw, 0);
  sh.addColorStop(0, 'rgba(0,0,20,.20)');
  sh.addColorStop(0.12, 'rgba(255,255,255,.10)');
  sh.addColorStop(0.3, 'rgba(0,0,0,.06)');
  sh.addColorStop(0.48, 'rgba(255,255,255,.16)');
  sh.addColorStop(0.6, 'rgba(255,255,255,.03)');
  sh.addColorStop(0.82, 'rgba(0,0,30,.14)');
  sh.addColorStop(1, 'rgba(255,255,255,.08)');
  g.fillStyle = sh;
  g.fillRect(0, 0, pw, ph);

  const crimp = g.createLinearGradient(0, 0, 0, 84);
  crimp.addColorStop(0, '#5a6cff');
  crimp.addColorStop(0.55, '#3a4ef4');
  crimp.addColorStop(1, '#2a3de0');
  g.fillStyle = crimp;
  g.fillRect(0, 0, pw, 84);
  for (let x = 0; x < pw; x += 7) {
    g.fillStyle = 'rgba(255,255,255,' + (x % 14 === 0 ? 0.13 : 0.06) + ')';
    g.fillRect(x, 6, 3, 72);
  }
  g.fillStyle = 'rgba(0,0,40,.28)';
  g.fillRect(0, 82, pw, 6);

  g.fillStyle = '#ffffff';
  g.font = `700 40px ${FONT_STACK}`;
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  g.fillText('拆词记', 42, 148);
  g.fillStyle = 'rgba(255,255,255,.55)';
  g.font = `500 11px ${FONT_STACK}`;
  spacedText(g, 'FREQUENCY SELECTED', 44, 170, 1.6);

  g.save();
  g.translate(pw * 0.5, 397);
  g.rotate(-0.03);
  const halo = g.createRadialGradient(0, 0, 20, 0, 0, 285);
  halo.addColorStop(0, 'rgba(255,255,255,.16)');
  halo.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = halo;
  g.fillRect(-300, -300, 600, 600);
  const sg = g.createLinearGradient(-110, -110, 110, 110);
  sg.addColorStop(0, '#ffffff');
  sg.addColorStop(0.35, '#eef2ff');
  sg.addColorStop(0.62, '#b9c7ff');
  sg.addColorStop(1, '#7f92ee');
  g.fillStyle = sg;
  star4(g, 0, 0, 124, 0.3, 0);
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,.65)';
  g.lineWidth = 1.4;
  g.stroke();
  g.globalAlpha = 0.45;
  star4(g, 0, 0, 24, 0.44, Math.PI / 4);
  g.fillStyle = '#6f84f0';
  g.fill();
  g.globalAlpha = 1;
  const rnd = mulberry32(44);
  for (let i = 0; i < 38; i += 1) {
    const a = rnd() * Math.PI * 2;
    const r = rnd() * 110;
    g.fillStyle = 'rgba(255,255,255,' + (0.25 + rnd() * 0.5) + ')';
    g.beginPath();
    g.arc(Math.cos(a) * r, Math.sin(a) * r, 0.5 + rnd() * 1.4, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();

  g.textAlign = 'center';
  g.fillStyle = 'rgba(255,255,255,.88)';
  g.font = `500 13px ${FONT_STACK}`;
  spacedText(g, label, pw / 2 - measureSpaced(g, label, 1.2) / 2, 700, 1.2);
  g.fillStyle = 'rgba(255,255,255,.45)';
  g.font = `400 9px ${FONT_STACK}`;
  g.fillText('frequency weighted', pw / 2, 722);

  const eg = g.createLinearGradient(0, 0, 0, ph);
  eg.addColorStop(0, 'rgba(255,255,255,.10)');
  eg.addColorStop(0.12, 'rgba(0,0,0,0)');
  eg.addColorStop(0.9, 'rgba(0,0,0,0)');
  eg.addColorStop(1, 'rgba(0,0,30,.30)');
  g.fillStyle = eg;
  g.fillRect(0, 0, pw, ph);

  g.globalAlpha = 0.06;
  g.globalCompositeOperation = 'overlay';
  const nr = mulberry32(5);
  for (let i = 0; i < 1400; i += 1) {
    const v = 90 + nr() * 165;
    g.fillStyle = `rgb(${v | 0},${v | 0},${v | 0})`;
    g.fillRect(nr() * pw, nr() * ph, 1.2, 1.2);
  }
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = 1;

  g.restore();

  roundRect(g, { x: 0.8, y: 0.8, w: pw - 1.6, h: ph - 1.6 }, 7.5);
  g.strokeStyle = 'rgba(255,255,255,.30)';
  g.lineWidth = 1.2;
  g.stroke();
  return canvas;
}

function buildSeal(factory: CanvasFactory): any {
  const pw = LAYOUT.spriteW;
  const sh = 96;
  const made = safeCanvas(factory, pw, sh, 1);
  if (!made) return null;
  const { c, g } = made;

  const base = g.createLinearGradient(0, 0, 0, sh);
  base.addColorStop(0, '#6072ff');
  base.addColorStop(0.45, '#3a4ef4');
  base.addColorStop(1, '#2b3ee2');
  g.fillStyle = base;
  g.fillRect(0, 0, pw, 86);
  for (let x = 0; x < pw; x += 7) {
    g.fillStyle = 'rgba(255,255,255,' + (x % 14 === 0 ? 0.14 : 0.05) + ')';
    g.fillRect(x, 4, 3, 74);
  }
  const rnd = mulberry32(991);
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(pw, 0);
  g.lineTo(pw, 84);
  for (let x = pw; x >= 0; x -= 8) g.lineTo(x, 84 + (rnd() - 0.5) * 9);
  g.closePath();
  try {
    g.globalCompositeOperation = 'destination-in';
    g.fillStyle = '#ffffff';
    g.fill();
    g.globalCompositeOperation = 'source-over';
  } catch (e) {
    g.globalCompositeOperation = 'source-over';
  }
  g.strokeStyle = 'rgba(240,244,255,.85)';
  g.lineWidth = 3;
  g.beginPath();
  const rnd2 = mulberry32(991);
  g.moveTo(0, 84);
  for (let x = 0; x <= pw; x += 8) g.lineTo(x, 84 + (rnd2() - 0.5) * 9);
  g.stroke();
  return c;
}

/* ------------------------------------------------------------------ *
 * 卡面
 * ------------------------------------------------------------------ */
function drawMascot(g: any, spec: FaceSpec, pal: Palette, cx: number, cy: number, R: number): void {
  const accent = pal.accent;

  const disc = g.createRadialGradient(cx, cy - 8, 6, cx, cy, R + 34);
  disc.addColorStop(0, 'rgba(255,255,255,.75)');
  disc.addColorStop(0.62, 'rgba(255,255,255,.32)');
  disc.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = disc;
  g.beginPath();
  g.arc(cx, cy, R + 34, 0, Math.PI * 2);
  g.fill();

  g.strokeStyle = 'rgba(255,255,255,.9)';
  g.lineWidth = 2;
  g.beginPath();
  g.arc(cx, cy, R + 14, 0, Math.PI * 2);
  g.stroke();
  g.strokeStyle = 'rgba(255,255,255,.55)';
  g.lineWidth = 1;
  if (g.setLineDash) g.setLineDash([2, 6]);
  g.beginPath();
  g.arc(cx, cy, R + 24, 0, Math.PI * 2);
  g.stroke();
  if (g.setLineDash) g.setLineDash([]);

  g.fillStyle = 'rgba(96,64,26,.13)';
  ellipse(g, cx, cy + R * 0.86, R * 0.72, R * 0.18);
  g.fill();

  const grad = g.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.42, accent);
  grad.addColorStop(1, accent);

  g.fillStyle = grad;
  g.strokeStyle = 'rgba(255,255,255,.98)';
  g.lineWidth = 3;

  if (pal.mascot === 'star') {
    star4(g, cx, cy, R, 0.34, 0);
    g.fill();
    g.stroke();
    g.globalAlpha = 0.55;
    star4(g, cx, cy, R * 0.52, 0.22, Math.PI / 4);
    g.fillStyle = 'rgba(255,255,255,.9)';
    g.fill();
    g.globalAlpha = 1;
  } else if (pal.mascot === 'drop') {
    g.beginPath();
    g.moveTo(cx, cy - R);
    g.bezierCurveTo(cx + R * 0.95, cy - R * 0.1, cx + R * 0.85, cy + R * 0.9, cx, cy + R * 0.92);
    g.bezierCurveTo(cx - R * 0.85, cy + R * 0.9, cx - R * 0.95, cy - R * 0.1, cx, cy - R);
    g.closePath();
    g.fill();
    g.stroke();
  } else if (pal.mascot === 'triangle') {
    g.beginPath();
    g.moveTo(cx, cy - R);
    g.lineTo(cx + R * 1.02, cy + R * 0.78);
    g.lineTo(cx - R * 1.02, cy + R * 0.78);
    g.closePath();
    g.fill();
    g.stroke();
  } else if (pal.mascot === 'petal') {
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2;
      const px = cx + Math.cos(a) * R * 0.6;
      const py = cy + Math.sin(a) * R * 0.6;
      g.beginPath();
      g.arc(px, py, R * 0.44, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
  } else {
    const rnd = mulberry32(hashStr(spec.word));
    g.beginPath();
    for (let i = 0; i < 11; i += 1) {
      const a = (i / 11) * Math.PI * 2;
      const rad = R * (0.86 + rnd() * 0.16);
      const x = cx + Math.cos(a) * rad;
      const y = cy + Math.sin(a) * rad;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.closePath();
    g.fill();
    g.stroke();
  }

  // face
  const ink = '#2f2d3c';
  g.fillStyle = ink;
  ellipse(g, cx - 12, cy + 4, 3, 4);
  g.fill();
  ellipse(g, cx + 12, cy + 4, 3, 4);
  g.fill();
  g.strokeStyle = ink;
  g.lineWidth = 1.8;
  g.beginPath();
  g.arc(cx, cy + 7, 7, 0.22 * Math.PI, 0.78 * Math.PI);
  g.stroke();
  g.fillStyle = 'rgba(255,110,140,.4)';
  g.beginPath();
  g.arc(cx - 21, cy + 12, 4, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.arc(cx + 21, cy + 12, 4, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,.75)';
  ellipse(g, cx - 24, cy - 18, 8, 4.5, -0.6);
  g.fill();
}

function drawHolo(g: any, spec: FaceSpec, W: number, artH: number): void {
  const rnd = mulberry32(hashStr(spec.word));

  const rg = g.createRadialGradient(W * 0.5, 112, 10, W * 0.5, 112, 200);
  rg.addColorStop(0, 'rgba(255,255,255,.18)');
  rg.addColorStop(0.55, 'rgba(255,255,255,.08)');
  rg.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, W, artH);

  // 锥形箔片：小程序不保证支持，存在才画，否则退化到下面的线性虹彩
  const anyG = g as any;
  if (typeof anyG.createConicGradient === 'function') {
    try {
      const cg = anyG.createConicGradient(-0.7, W * 0.5, 110);
      const stops = [
        'rgba(255,110,180,.13)',
        'rgba(90,210,255,.13)',
        'rgba(150,255,150,.10)',
        'rgba(255,215,110,.13)',
        'rgba(255,110,180,.13)',
      ];
      stops.forEach((c, i) => cg.addColorStop(i / (stops.length - 1), c));
      g.save();
      g.globalCompositeOperation = 'overlay';
      g.globalAlpha = 0.4;
      g.fillStyle = cg;
      g.fillRect(0, 0, W, artH);
      g.restore();
    } catch (e) {
      // 忽略：没有锥形渐变就只保留线性虹彩
    }
  }

  for (let i = 0; i < 3; i += 1) {
    g.strokeStyle = 'rgba(255,255,255,' + (0.42 - i * 0.1) + ')';
    g.lineWidth = 1;
    if (i === 1 && g.setLineDash) g.setLineDash([3, 7]);
    g.beginPath();
    g.arc(W * 0.5, 116, 84 + i * 24, 0, Math.PI * 2);
    g.stroke();
    if (g.setLineDash) g.setLineDash([]);
  }

  g.fillStyle = 'rgba(255,255,255,.16)';
  for (let y = 30; y < artH; y += 13) {
    for (let x = 10; x < W; x += 13) {
      g.beginPath();
      g.arc(x + ((y / 13) % 2) * 6, y, 0.7, 0, Math.PI * 2);
      g.fill();
    }
  }
  for (let i = 0; i < 70; i += 1) {
    const x = rnd() * W;
    const y = rnd() * artH;
    const r = rnd() * 1.6 + 0.4;
    g.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,.95)' : 'rgba(255,255,255,.55)';
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  for (let i = 0; i < 14; i += 1) {
    const x = 16 + rnd() * (W - 32);
    const y = 14 + rnd() * (artH - 28);
    const r = 2 + rnd() * 4.5;
    g.fillStyle = 'rgba(255,255,255,' + (0.5 + rnd() * 0.5) + ')';
    star4(g, x, y, r, 0.2, rnd() * 1.5);
    g.fill();
  }

  const corner = g.createRadialGradient(W - 18, artH - 12, 4, W - 18, artH - 12, 120);
  corner.addColorStop(0, spec.rarity === 'SSR' ? 'rgba(255,170,90,.55)' : 'rgba(255,255,255,.35)');
  corner.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = corner;
  g.fillRect(0, 0, W, artH);

  const fade = g.createLinearGradient(0, artH - 80, 0, artH);
  fade.addColorStop(0, 'rgba(255,255,255,0)');
  fade.addColorStop(1, 'rgba(255,255,255,.55)');
  g.fillStyle = fade;
  g.fillRect(0, artH - 80, W, 80);
}

function buildFace(factory: CanvasFactory, spec: FaceSpec, s: number): any {
  const W = 300;
  const H = 344;
  const artH = 236;
  const made = safeCanvas(factory, W, H, s);
  if (!made) return null;
  const { c, g } = made;
  const pal = RARITY_PALETTE[spec.rarity] || RARITY_PALETTE.N;

  g.save();
  roundRect(g, { x: 0, y: 0, w: W, h: H }, 20);
  g.clip();

  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, W, H);

  const lg = g.createLinearGradient(0, 0, W * 0.9, artH);
  lg.addColorStop(0, pal.head[0]);
  lg.addColorStop(0.62, pal.head[1]);
  lg.addColorStop(1, pal.head[2]);
  g.fillStyle = lg;
  g.fillRect(0, 0, W, artH);

  drawHolo(g, spec, W, artH);
  if (spec.rarity === 'SSR') {
    const pc = g.createRadialGradient(W * 0.93, 214, 8, W * 0.93, 214, 132);
    pc.addColorStop(0, 'rgba(186,120,222,.55)');
    pc.addColorStop(0.55, 'rgba(206,150,232,.22)');
    pc.addColorStop(1, 'rgba(220,170,240,0)');
    g.fillStyle = pc;
    g.fillRect(0, 0, W, artH);
  }
  drawMascot(g, spec, pal, W * 0.5, 110, 70);

  g.fillStyle = 'rgba(35,35,48,.55)';
  g.font = `600 10.5px ${FONT_STACK}`;
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.fillText(spec.level, 14, 24);

  g.font = `600 10px ${FONT_STACK}`;
  const tag = spec.rarity;
  const tw = g.measureText(tag).width;
  const bw = tw + 20;
  const bh = 19;
  const bx = W - 12 - bw;
  const by = 14;
  const bg2 = g.createLinearGradient(bx, by, bx + bw, by + bh);
  bg2.addColorStop(0, pal.a);
  bg2.addColorStop(1, pal.b);
  g.fillStyle = bg2;
  roundRect(g, { x: bx, y: by, w: bw, h: bh }, 9.5);
  g.fill();
  if (spec.rarity === 'SSR') {
    g.strokeStyle = 'rgba(255,255,255,.8)';
    g.lineWidth = 1;
    g.stroke();
  }
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.fillText(tag, bx + bw / 2, by + bh / 2 + 0.5);

  g.fillStyle = 'rgba(255,255,255,.96)';
  roundRect(g, { x: 10, y: 226, w: W - 20, h: 100 }, 15);
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,.9)';
  g.lineWidth = 1;
  roundRect(g, { x: 10.5, y: 226.5, w: W - 21, h: 99 }, 15);
  g.stroke();

  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  g.fillStyle = '#14141d';
  fitFont(g, spec.word, W - 48, 25, 700);
  g.fillText(spec.word, 24, 260);

  g.fillStyle = 'rgba(60,60,78,.42)';
  g.font = `400 9px ${FONT_STACK}`;
  g.fillText(spec.phonetic, 24, 275);

  g.fillStyle = 'rgba(36,36,50,.80)';
  fitFont(g, spec.zh, W - 48, 11.5, 400);
  g.fillText(spec.zh, 24, 296);

  g.fillStyle = pal.ink;
  g.font = `600 9.5px ${FONT_STACK}`;
  g.fillText(pal.label, 15, 338);

  if (pal.stars > 0) {
    for (let i = 0; i < pal.stars; i += 1) {
      g.fillStyle = spec.rarity === 'SSR' ? '#3a3346' : 'rgba(60,60,75,.5)';
      star4(g, W - 16 - i * 13, 334, 4.4, 0.22, 0);
      g.fill();
    }
  }

  const gloss = g.createLinearGradient(0, 0, 0, 64);
  gloss.addColorStop(0, 'rgba(255,255,255,.18)');
  gloss.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gloss;
  g.fillRect(0, 0, W, 64);

  if (spec.rarity !== 'N') {
    g.save();
    g.globalCompositeOperation = 'overlay';
    g.globalAlpha = spec.rarity === 'SSR' ? 0.13 : 0.07;
    const fg = g.createLinearGradient(0, 0, W, artH);
    fg.addColorStop(0, '#ff9ad5');
    fg.addColorStop(0.25, '#9ed8ff');
    fg.addColorStop(0.5, '#b6ffb0');
    fg.addColorStop(0.75, '#ffe9a3');
    fg.addColorStop(1, '#e0a8ff');
    g.fillStyle = fg;
    g.fillRect(0, 0, W, artH);
    g.restore();
  }

  g.globalAlpha = 0.05;
  g.globalCompositeOperation = 'overlay';
  const nr = mulberry32(11);
  for (let i = 0; i < 900; i += 1) {
    const v = 90 + nr() * 165;
    g.fillStyle = `rgb(${v | 0},${v | 0},${v | 0})`;
    g.fillRect(nr() * W, nr() * H, 1, 1);
  }
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = 1;

  g.restore();

  roundRect(g, { x: 0.8, y: 0.8, w: W - 1.6, h: H - 1.6 }, 19);
  g.strokeStyle = 'rgba(255,255,255,.92)';
  g.lineWidth = 1.8;
  g.stroke();

  if (spec.rarity === 'SSR') {
    roundRect(g, { x: 2.4, y: 2.4, w: W - 4.8, h: H - 4.8 }, 17);
    const gb = g.createLinearGradient(0, 0, W, H);
    gb.addColorStop(0, '#ffe6a8');
    gb.addColorStop(0.45, '#f6c14b');
    gb.addColorStop(1, '#e09a26');
    g.strokeStyle = gb;
    g.lineWidth = 3.2;
    g.stroke();
  } else if (spec.rarity === 'SR') {
    roundRect(g, { x: 1.4, y: 1.4, w: W - 2.8, h: H - 2.8 }, 18);
    g.strokeStyle = 'rgba(190,140,255,.65)';
    g.lineWidth = 1.6;
    g.stroke();
  }

  roundRect(g, { x: 0, y: 0, w: W, h: H }, 20);
  g.strokeStyle = 'rgba(40,40,60,.10)';
  g.lineWidth = 1;
  g.stroke();
  return c;
}

function buildBack(factory: CanvasFactory, s: number): any {
  const W = 300;
  const H = 344;
  const made = safeCanvas(factory, W, H, s);
  if (!made) return null;
  const { c, g } = made;

  g.save();
  roundRect(g, { x: 0, y: 0, w: W, h: H }, 20);
  g.clip();

  const bg = g.createLinearGradient(0, 0, W * 0.5, H);
  bg.addColorStop(0, '#5a6fff');
  bg.addColorStop(0.35, '#3348f2');
  bg.addColorStop(1, '#1d2cc4');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  g.strokeStyle = 'rgba(255,255,255,.11)';
  g.lineWidth = 1;
  for (let r = 34; r < 220; r += 22) {
    g.beginPath();
    g.arc(W / 2, H * 0.44, r, 0, Math.PI * 2);
    g.stroke();
  }
  const rnd = mulberry32(2031);
  for (let i = 0; i < 80; i += 1) {
    g.fillStyle = 'rgba(255,255,255,' + (0.06 + rnd() * 0.15) + ')';
    g.beginPath();
    g.arc(rnd() * W, rnd() * H, 0.5 + rnd() * 1.5, 0, Math.PI * 2);
    g.fill();
  }

  g.save();
  g.globalAlpha = 0.07;
  g.fillStyle = '#ffffff';
  g.font = `700 12px ${FONT_STACK}`;
  g.textAlign = 'left';
  for (let y = 18; y < H; y += 28) {
    for (let x = -12; x < W; x += 78) {
      g.fillText('WORD', x + ((y / 28) % 2) * 20, y);
    }
  }
  g.restore();

  g.save();
  g.translate(W * 0.5, H * 0.44);
  g.rotate(-0.05);
  const sg = g.createLinearGradient(-90, -90, 90, 90);
  sg.addColorStop(0, '#ffffff');
  sg.addColorStop(0.4, '#e6ebff');
  sg.addColorStop(0.72, '#c2cdff');
  sg.addColorStop(1, '#93a3f5');
  g.fillStyle = sg;
  star4(g, 0, 0, 94, 0.22, 0);
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,.8)';
  g.lineWidth = 1.2;
  g.stroke();
  g.globalAlpha = 0.45;
  star4(g, 0, 0, 24, 0.5, Math.PI / 4);
  g.fillStyle = '#8194ff';
  g.fill();
  g.restore();

  const gl = g.createLinearGradient(0, 0, W, H);
  gl.addColorStop(0, 'rgba(255,255,255,.16)');
  gl.addColorStop(0.35, 'rgba(255,255,255,0)');
  gl.addColorStop(1, 'rgba(0,0,0,.14)');
  g.fillStyle = gl;
  g.fillRect(0, 0, W, H);

  g.restore();

  roundRect(g, { x: 1, y: 1, w: W - 2, h: H - 2 }, 19);
  g.strokeStyle = 'rgba(255,255,255,.85)';
  g.lineWidth = 2;
  g.stroke();
  return c;
}

export function buildArt(
  factory: CanvasFactory | undefined,
  specs: FaceSpec[],
  heroIndex: number,
  packLabel: string,
  tier: Tier,
): Art | null {
  if (!factory) return null;
  try {
    const hiRes = tier !== 'L2';
    const faces = specs.map((spec, i) => buildFace(factory, spec, i === heroIndex && hiRes ? 2 : 1));
    if (faces.some((f) => !f)) return null;
    return {
      bg: buildBg(factory),
      vignette: buildVignette(factory),
      pack: buildPack(factory, packLabel),
      seal: buildSeal(factory),
      back: buildBack(factory, hiRes ? 2 : 1),
      faces,
      glowWhite: radialSprite(factory, 256, [
        [0, 'rgba(255,255,255,.95)'],
        [0.25, 'rgba(255,255,255,.55)'],
        [0.6, 'rgba(255,255,255,.12)'],
        [1, 'rgba(255,255,255,0)'],
      ]),
      glowGold: radialSprite(factory, 256, [
        [0, 'rgba(255,232,170,.85)'],
        [0.35, 'rgba(255,206,110,.34)'],
        [0.7, 'rgba(255,190,90,.08)'],
        [1, 'rgba(255,190,90,0)'],
      ]),
      glowBlue: radialSprite(factory, 256, [
        [0, 'rgba(150,180,255,.7)'],
        [0.4, 'rgba(90,130,255,.22)'],
        [1, 'rgba(90,130,255,0)'],
      ]),
      shadow: radialSprite(factory, 128, [
        [0, 'rgba(44,32,66,.45)'],
        [0.4, 'rgba(44,32,66,.2)'],
        [1, 'rgba(44,32,66,0)'],
      ]),
    };
  } catch (e) {
    return null;
  }
}
