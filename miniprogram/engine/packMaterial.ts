/**
 * 卡包材质烘焙：把「印刷覆膜纸 + 铝箔复合」的卡包画成位图，供 art.ts 一次性烘好。
 *
 * 为什么要单独一层：卡包是整场演出里唯一「近距离看材质」的道具，纯渐变 + 描边
 * 在 2× 放大下会立刻暴露成矢量色块。这里按真实软包装的分层顺序堆叠：
 *   底色油墨 → 网点 → 纸纹纤维 → 枕形明暗 → 上下封口压纹 → 覆膜反光 →
 *   烫印/压纹徽标 → 印刷字（墨晕 + 压印光）→ 边缘滚光与折痕 → 磨损
 * 全部按 pack 设计空间（460×702）绘制，用 scale 控制烘焙倍率；
 * 运行时只 drawImage，不做任何 filter / blur。
 *
 * 色值不是估的：从参考视频 2.5s 的静止帧取色剖面得到 ——
 *   顶封口 40 单位暗带（最低 rgb(42,60,165)）→ 折痕亮带 rgb(60,83,237) →
 *   包体 rgb(33,63,235) 起，向下压到 rgb(26,42,171)
 *   → 底封口折痕再压暗 → 压纹带转亮 → 最外沿 1–2px 滚光 rgb(223,231,243)
 *
 * 三套方案只换参数、不换结构：
 *   matte    哑光覆膜：反光低、纸纹重、徽标同色系软触感压纹
 *   spotUv   局部 UV + 烫银：边框细滚光、徽标与字上光、铝箔银
 *   laminate 纸塑复合：更冷、纸纹与银芯更明显、撕裂口更厚
 */
import { mulberry32 } from './rng';
import { LAYOUT } from './ceremony';

export type PackScheme = 'matte' | 'spotUv' | 'laminate';

/** 默认方案；改这一行即可整包切换（三套都已烘得出来） */
export const PACK_SCHEME: PackScheme = 'spotUv';

/** 卡包设计空间（与 LAYOUT.packW / packH 一致，不含出血） */
export const PACK_W = 460;
export const PACK_H = 702;

/* 封口结构（pack 单位，取自参考帧剖面） */
const CRIMP_TOP = 42;
const CREASE_TOP = 50;
const CRIMP_BOT = 610;
const CREASE_BOT = 602;

/**
 * 撕口锯齿（相对封口线的高度偏移，pack 单位）。
 * 烘焙撕裂截面与运行时裁剪共用同一份数组，两边才不会错位。
 */
export const TEAR_JAG: number[] = (() => {
  // 13 个齿（参考帧横向约 12–15 个齿）：64 个细齿会读成「描边噪点」，
  // 真实的复合膜撕开是几十像素一个齿。仍然按 65 个采样点输出，运行时循环不用改。
  const TEETH = 15;
  const rnd = mulberry32(4242);
  const anchors: number[] = [];
  // 齿尖/齿谷交替，深度 5–11：参考帧的牙齿深度是均匀的，
  // 纯随机锚点会出现「有的齿只有 2 单位」的软波浪。
  for (let i = 0; i <= TEETH; i += 1) {
    const mag = 5 + rnd() * 6;
    const dir = i % 2 === 0 ? 1 : -1;
    anchors.push(dir * mag * (0.85 + rnd() * 0.3));
  }
  const jr = mulberry32(808);
  const arr: number[] = [];
  for (let i = 0; i <= 64; i += 1) {
    const u = (i / 64) * TEETH;
    const k = Math.min(TEETH - 1, Math.floor(u));
    const f = u - k;
    // 齿间连线不是直线：撕口带一点纤维毛刺
    const base = anchors[k] + (anchors[k + 1] - anchors[k]) * f;
    // 每段只留极小抖动：参考帧的齿是干净的三角齿，不是毛边
    arr.push(base + (jr() - 0.5) * 0.9);
  }
  return arr;
})();

/** 撕口截面厚度（pack 单位）：沿锯齿低频起伏，像真的撕开而不是描边 */
export function tearLipThickness(i: number): number {
  const t = i / 64;
  return 1.6 + 1.0 * (0.5 + 0.5 * Math.sin(t * 11.3 + 1.2)) + 0.5 * (0.5 + 0.5 * Math.sin(t * 27.7));
}

interface Scheme {
  /** 包体自上而下 5 段底色 */
  body: string[];
  /** 边缘内侧的暗部（枕形） */
  edgeDark: string;
  /** 边缘滚光色 */
  rim: string;
  /** 折痕暗线 */
  crease: string;
  /** 封口压纹带的暗 / 亮 */
  crimpDark: string;
  crimpMid: string;
  crimpLight: string;
  /** 大面积覆膜反光强度 */
  gloss: number;
  /** 边缘滚光强度 */
  rimAlpha: number;
  /** 纸纹强度（同时决定 2× 下的颗粒感） */
  grain: number;
  /** 胶印网点强度 */
  ink: number;
  /** 烫印徽标：自上而下的金属色 */
  foil: string[];
  /** 徽标压纹（浮雕）强度 */
  emboss: number;
  /** 局部 UV（徽标/字上的锐高光） */
  spot: number;
  /** 撕裂截面（白口）颜色 */
  lip: string;
}

const SCHEMES: Record<PackScheme, Scheme> = {
  matte: {
    body: ['#2a44e6', '#203bdd', '#2440e0', '#2a41c2', '#1a2da2', '#2e3da0'],
    edgeDark: '#101a66',
    rim: '#c9d6f2',
    crease: '#0e1656',
    crimpDark: '#16227a',
    crimpMid: '#22329b',
    crimpLight: '#3348c0',
    gloss: 0.55,
    rimAlpha: 0.30,
    grain: 0.16,
    ink: 0.07,
    foil: ['#dfe6f4', '#cbd6ea', '#b4c2dc', '#9fafcd', '#8ea0c2'],
    emboss: 0.30,
    spot: 0,
    lip: '#efece4',
  },
  spotUv: {
    body: ['#223cf0', '#1b37ec', '#1937ec', '#1a36ec', '#1b34d8', '#1931c4', '#1227ac', '#1227a3'],
    edgeDark: '#0e1656',
    rim: '#e8f2ff',
    crease: '#0b124e',
    crimpDark: '#152075',
    crimpMid: '#22329b',
    crimpLight: '#3a4fd0',
    gloss: 0.85,
    rimAlpha: 0.50,
    grain: 0.105,
    ink: 0.075,
    foil: ['#ffffff', '#eaf2ff', '#cfdcf2', '#b4c6e2', '#9fb2d2'],
    emboss: 0.42,
    spot: 0.6,
    lip: '#f7f9fc',
  },
  laminate: {
    body: ['#2d48e9', '#2240e0', '#2645e3', '#2d46c4', '#1c30a4', '#3142a3'],
    edgeDark: '#0f1a6e',
    rim: '#dfeaff',
    crease: '#0d1558',
    crimpDark: '#16227c',
    crimpMid: '#24349e',
    crimpLight: '#3b50c2',
    gloss: 0.70,
    rimAlpha: 0.42,
    grain: 0.15,
    ink: 0.07,
    foil: ['#f6fbff', '#e2ecfb', '#c8d8ef', '#adc0dc', '#98abcb'],
    emboss: 0.34,
    spot: 0.2,
    lip: '#eef1f6',
  },
};

export interface PackSprites {
  pack: any;
  seal: any;
  lip: any;
  shade: any;
  sheen: any;
}

type Factory = (w: number, h: number) => any;

function layer(factory: Factory, w: number, h: number, scale: number): { c: any; g: any } | null {
  try {
    const c = factory(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)));
    if (!c) return null;
    c.width = Math.max(1, Math.round(w * scale));
    c.height = Math.max(1, Math.round(h * scale));
    const g = c.getContext('2d');
    if (!g) return null;
    g.scale(scale, scale);
    return { c, g };
  } catch (e) {
    return null;
  }
}

/* ------------------------------------------------------------------ *
 * 可平铺小纹理：纸纹 / 网点
 * ------------------------------------------------------------------ */

function tileCanvas(factory: Factory, size: number): { c: any; g: any } | null {
  try {
    const c = factory(size, size);
    if (!c) return null;
    c.width = size;
    c.height = size;
    const g = c.getContext('2d');
    return g ? { c, g } : null;
  } catch (e) {
    return null;
  }
}

/** 纸纹：以 128 为中性灰的细颗粒，alpha 满值，强度交给 globalAlpha 控 */
function noiseTile(factory: Factory, size: number, seed: number): any {
  const made = tileCanvas(factory, size);
  if (!made) return null;
  const { c, g } = made;
  try {
    const img = g.createImageData(size, size);
    const d = img.data;
    const rnd = mulberry32(seed);
    for (let i = 0; i < d.length; i += 4) {
      const n = rnd();
      // 以「接近全亮」为中性，用 multiply 叠上去：只压暗、不整体提亮，
      // 否则暗底 + overlay 会让整张包像蒙了一层雾。
      const v = n > 0.982 ? 250 : n < 0.014 ? 18 : 128 + (n - 0.5) * 52;
      d[i] = v;
      d[i + 1] = v;
      d[i + 2] = v;
      d[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return c;
  } catch (e) {
    return null;
  }
}

function tile(g: any, tex: any, w: number, h: number, alpha: number, op: string, cell = 1): void {
  if (!tex) return;
  const prevOp = g.globalCompositeOperation;
  const prevAlpha = g.globalAlpha;
  try {
    g.globalCompositeOperation = op;
  } catch (e) {
    g.globalCompositeOperation = 'source-over';
  }
  g.globalAlpha = alpha;
  const s = tex.width * cell;
  for (let y = 0; y < h; y += s) {
    for (let x = 0; x < w; x += s) g.drawImage(tex, x, y, s, s);
  }
  g.globalAlpha = prevAlpha;
  g.globalCompositeOperation = prevOp;
}

/** 胶印网点：斜向排布的小黑点，只用来打破纯色块的「平」 */
function dotTile(factory: Factory, size: number, pitch: number, r: number): any {
  const made = tileCanvas(factory, size);
  if (!made) return null;
  const { c, g } = made;
  const rnd = mulberry32(909);
  g.fillStyle = 'rgba(10,14,60,.85)';
  for (let y = 0; y < size; y += pitch) {
    for (let x = 0; x < size; x += pitch) {
      const ox = x + ((y / pitch) % 2) * (pitch / 2) + (rnd() - 0.5) * 0.4;
      g.beginPath();
      g.arc(ox, y, r * (0.8 + rnd() * 0.4), 0, Math.PI * 2);
      g.fill();
    }
  }
  return c;
}

/* ------------------------------------------------------------------ *
 * 轮廓：枕形软包（上下封口边是压出来的波浪，两侧微微内收）
 * ------------------------------------------------------------------ */

function topWave(t: number): number {
  return 2.6 + Math.sin(t * Math.PI * 2 * 7 + 0.6) * 1.7 + Math.sin(t * Math.PI * 2 * 17 + 1.9) * 0.7;
}

function bottomWave(t: number): number {
  return PACK_H - 1.9 - Math.sin(t * Math.PI * 2 * 6 + 2.2) * 1.5 - Math.sin(t * Math.PI * 2 * 14 + 0.4) * 0.6;
}

/**
 * 右缘透视内收（pack 单位）。
 * 参考 2.5s 帧实测：右缘满宽在 x≈458，y300 起逐级内收，y620 到 446（-12），
 * 到 y680 再放回满宽——这是软包被相机略微偏左看时，包体中段后退、
 * 上下两道封口仍撑满的透视。只在烘焙层改轮廓，运行时几何仍是 460×702。
 */
function rightInset(y: number): number {
  if (y <= 300) return 0;
  if (y <= CRIMP_BOT) {
    const t = (y - 300) / (CRIMP_BOT - 300);
    return 12 * t * t * (3 - 2 * t);
  }
  const t = Math.min(1, (y - CRIMP_BOT) / 75);
  return 12 * (1 - t * t * (3 - 2 * t));
}

/** 带上透视的水平坐标：左缘固定，越靠右内收越多 */
function px(x: number, y: number): number {
  return x - (x / PACK_W) * rightInset(y);
}

/**
 * 对外暴露的轮廓采样（y 向下、左上角为原点）。
 * 3D 实体、撕口拆分、正面裁剪都必须用同一条轮廓，否则会出现透明描边或鬼影。
 */
export function packSilhouette(n: number): number[] {
  const seg = Math.max(3, Math.round(n / 4));
  const pts: number[] = [];
  const w = PACK_W;
  // 圆角 10u（P2-1）：参考的软包四角不是直角，直角在 3D 侧壁上会读成纸盒。
  // 两侧/上下仍保留软包的波浪，只把四个角切圆。
  const R = 10;
  const t0 = topWave(0);
  const t1 = topWave(1);
  const b0 = bottomWave(0);
  const b1 = bottomWave(1);
  const arc = (cx: number, cy: number, a0: number, a1: number): void => {
    const steps = 3;
    for (let i = 1; i <= steps; i += 1) {
      const a = a0 + (a1 - a0) * (i / steps);
      pts.push(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
    }
  };
  // 顶边（左→右）
  for (let i = 0; i <= seg; i += 1) {
    const x = R + (w - 2 * R) * (i / seg);
    const y = topWave(x / w);
    pts.push(px(x, y), y);
  }
  // 右上圆角
  arc(px(w - R, t1) - R, t1 + R, -Math.PI / 2, 0);
  // 右缘
  for (let i = 1; i < seg; i += 1) {
    const y = t1 + R + (b1 - R - (t1 + R)) * (i / seg);
    pts.push(px(w, y), y);
  }
  // 右下圆角
  arc(px(w - R, b1) - R, b1 - R, 0, Math.PI / 2);
  // 底边（右→左）
  for (let i = 0; i <= seg; i += 1) {
    const x = w - R - (w - 2 * R) * (i / seg);
    const y = bottomWave(x / w);
    pts.push(px(x, y), y);
  }
  // 左下圆角
  arc(R, b0 - R, Math.PI / 2, Math.PI);
  // 左缘
  for (let i = 1; i < seg; i += 1) {
    const y = b0 - R - (b0 - R - (t0 + R)) * (i / seg);
    pts.push(0, y);
  }
  // 左上圆角
  arc(R, t0 + R, Math.PI, Math.PI * 1.5);
  return pts;
}

function packPath(g: any): void {
  const w = PACK_W;
  const h = PACK_H;
  const N = 56;
  const wx = px;
  g.beginPath();
  g.moveTo(0, topWave(0));
  for (let i = 1; i <= N; i += 1) g.lineTo(wx((i / N) * w, topWave(i / N)), topWave(i / N));
  const rt = topWave(1);
  const rb = bottomWave(1);
  for (let i = 1; i <= N; i += 1) {
    const y = rt + (rb - rt) * (i / N);
    g.lineTo(wx(w, y), y);
  }
  for (let i = N - 1; i >= 0; i -= 1) {
    const y = bottomWave(i / N);
    g.lineTo(wx((i / N) * w, y), y);
  }
  g.quadraticCurveTo(-0.5, h * 0.5, 0, topWave(0));
  g.closePath();
}

/* ------------------------------------------------------------------ *
 * 封口压纹：竖楞 + 横向压痕 + 外沿滚光
 * ------------------------------------------------------------------ */

function drawCrimp(g: any, sw: Scheme, y0: number, y1: number, flip: boolean, seed: number): void {
  const w = PACK_W;
  const h = y1 - y0;
  const grd = g.createLinearGradient(0, y0, 0, y1);
  if (flip) {
    // 底封口：参考帧 y610 (31,46,155) → y636 (109,124,219) 折痕亮线 →
    // y660 (20,37,138) 暗带 → y684 (26,48,193) → y702 (126,138,215)
    grd.addColorStop(0, '#1f2e9b');
    grd.addColorStop(0.065, '#18299b');
    grd.addColorStop(0.2, '#1e2c9c');
    grd.addColorStop(0.30, '#24359f');
    grd.addColorStop(0.335, '#6d7cdb');
    grd.addColorStop(0.385, '#4a5bc0');
    grd.addColorStop(0.43, '#172594');
    grd.addColorStop(0.55, '#131f7e');
    grd.addColorStop(0.68, '#152894');
    grd.addColorStop(0.8, '#1a30c1');
    grd.addColorStop(0.93, '#4d5edf');
    grd.addColorStop(1, '#7e8ad7');
  } else {
    // 顶封口：参考帧行剖面 y4 (196,202,255) → y20 (31,55,194) → y40 (20,42,149)，
    // 是一条「外沿被光打亮、往下迅速沉进暗带」的渐变，不是一层平色。
    grd.addColorStop(0, '#f2f6ff');
    grd.addColorStop(0.1, '#c4ceff');
    grd.addColorStop(0.2, '#566ad5');
    grd.addColorStop(0.38, '#2439ca');
    grd.addColorStop(0.57, '#1f33ba');
    grd.addColorStop(0.76, '#1a2ba6');
    grd.addColorStop(0.95, '#142a95');
    grd.addColorStop(1, '#1b2f9e');
  }
  g.fillStyle = grd;
  g.fillRect(0, y0, w, h);

  // 竖楞：一暗一亮的成对细线，才像压出来的，而不是印上去的条纹
  const rnd = mulberry32(seed);
  const pitch = 5.1;
  const k = flip ? 0.55 : 0.55;
  for (let x = 0.6; x < w; x += pitch) {
    const j = (rnd() - 0.5) * 0.8;
    g.fillStyle = `rgba(8,12,52,${(0.12 + rnd() * 0.10) * k})`;
    g.fillRect(x + j, y0 + 1.2, 1.1, h - 2.4);
    g.fillStyle = `rgba(196,216,255,${(0.07 + rnd() * 0.06) * k})`;
    g.fillRect(x + j + 1.3, y0 + 1.2, 0.7, h - 2.4);
  }

  // 横向热封压痕：间距不等才像机器压的
  const jaws = flip ? [0.2, 0.44, 0.72] : [0.28, 0.5, 0.76];
  for (const k of jaws) {
    const y = y0 + h * k;
    g.fillStyle = 'rgba(8,12,50,.13)';
    g.fillRect(0, y, w, 0.8);
    g.fillStyle = 'rgba(255,255,255,.06)';
    g.fillRect(0, y + 0.8, w, 0.6);
  }

  // 外沿滚光
  if (flip) {
    g.fillStyle = `rgba(255,255,255,${0.07 + sw.rimAlpha * 0.22})`;
    g.fillRect(0, y1 - 2.4, w, 1);
  }
}

/* ------------------------------------------------------------------ *
 * 烫印 + 压纹徽标
 * ------------------------------------------------------------------ */

/**
 * 四角凹边星轮廓：参考 2.5s 帧逐行实测的半宽（归一化到 R，每 10px 一行）。
 * 顶尖 y214 → 右尖 y374 → 底尖 y519；腰身（45° 方向）实测最小半径约 0.50R。
 * 指令给的 0.42R 是上一版八角星的内半径；四角凹边星按实测取 0.50R 才贴合参考，
 * 差异已在报告里注明。
 */
const STAR_ROWS: Array<[number, number]> = [
  [-1.007, 0.0], [-0.941, 0.03], [-0.875, 0.046], [-0.809, 0.069],
  [-0.743, 0.092], [-0.678, 0.122], [-0.612, 0.158], [-0.546, 0.194],
  [-0.48, 0.24], [-0.414, 0.289], [-0.349, 0.345], [-0.283, 0.411],
  [-0.217, 0.49], [-0.151, 0.582], [-0.086, 0.691], [-0.02, 0.822],
  [0.046, 0.977], [0.112, 0.921], [0.178, 0.73], [0.243, 0.609],
  [0.309, 0.51], [0.375, 0.431], [0.441, 0.362], [0.507, 0.309],
  [0.572, 0.257], [0.638, 0.214], [0.704, 0.174], [0.77, 0.138],
  [0.836, 0.112], [0.901, 0.086], [0.967, 0.059], [1.0, 0.0],
];

function starVerts(cx: number, cy: number, R: number): {
  ring: Array<[number, number]>;
  tip: Array<[number, number]>;
} {
  // 环序：上尖 → 右上腰 → 右尖 → 右下腰 → 下尖 → 左下腰 → 左尖 → 左上腰
  return {
    tip: [
      [cx, cy - 1.007 * R],
      [cx + 0.977 * R, cy + 0.046 * R],
      [cx, cy + 1.0 * R],
      [cx - 0.977 * R, cy + 0.046 * R],
    ],
    ring: [
      [cx, cy - 1.007 * R],
      [cx + 0.352 * R, cy - 0.335 * R],
      [cx + 0.977 * R, cy + 0.046 * R],
      [cx + 0.395 * R, cy + 0.368 * R],
      [cx, cy + 1.0 * R],
      [cx - 0.395 * R, cy + 0.368 * R],
      [cx - 0.977 * R, cy + 0.046 * R],
      [cx - 0.352 * R, cy - 0.335 * R],
    ],
  };
}

function starPath(g: any, cx: number, cy: number, R: number): void {
  const n = STAR_ROWS.length;
  g.beginPath();
  g.moveTo(cx, cy + STAR_ROWS[0][0] * R);
  // 右半：顶尖 → 右尖 → 底尖（中点平滑；右尖是尖角，直接落点）
  for (let i = 1; i < n; i += 1) {
    const px2 = cx + STAR_ROWS[i][1] * R;
    const py2 = cy + STAR_ROWS[i][0] * R;
    if (i === n - 1 || i === 16) {
      g.lineTo(px2, py2);
      continue;
    }
    const nx = cx + STAR_ROWS[i + 1][1] * R;
    const ny = cy + STAR_ROWS[i + 1][0] * R;
    g.quadraticCurveTo(px2, py2, (px2 + nx) / 2, (py2 + ny) / 2);
  }
  // 左半镜像：底尖 → 左尖 → 顶尖
  for (let i = n - 2; i >= 0; i -= 1) {
    const px2 = cx - STAR_ROWS[i][1] * R;
    const py2 = cy + STAR_ROWS[i][0] * R;
    if (i === 0 || i === 16) {
      g.lineTo(px2, py2);
      continue;
    }
    const nx = cx - STAR_ROWS[i - 1][1] * R;
    const ny = cy + STAR_ROWS[i - 1][0] * R;
    g.quadraticCurveTo(px2, py2, (px2 + nx) / 2, (py2 + ny) / 2);
  }
  g.closePath();
}

function oval(g: any, x: number, y: number, rx: number, ry: number, rot = 0): void {
  g.save();
  g.translate(x, y);
  if (rot) g.rotate(rot);
  g.scale(rx, ry);
  g.beginPath();
  g.arc(0, 0, 1, 0, Math.PI * 2);
  g.restore();
}

function drawEmblem(g: any, sw: Scheme, cx: number, cy: number, R: number): void {
  // 压纹落影：徽标是凸起的，先有一层柔影
  const sh = g.createRadialGradient(cx, cy + R * 0.12, R * 0.15, cx, cy + R * 0.12, R * 0.92);
  sh.addColorStop(0, 'rgba(4,8,34,.34)');
  sh.addColorStop(0.7, 'rgba(4,8,34,.10)');
  sh.addColorStop(1, 'rgba(4,8,34,0)');
  g.fillStyle = sh;
  starPath(g, cx, cy, R);
  g.fill();

  // 金属底：对角镀层
  const mg = g.createLinearGradient(cx - R * 0.9, cy - R, cx + R * 0.7, cy + R);
  sw.foil.forEach((c, i) => mg.addColorStop(i / (sw.foil.length - 1), c));
  g.fillStyle = mg;
  starPath(g, cx, cy, R);
  g.fill();

  // 八个折面：三角形 [中心, 尖, 腰]，颜色取参考帧逐面实测的箔片渐变
  // （近中心 0.32R → 外缘 0.42R；k 从正上方顺时针，每 45° 一个面）。
  // 参考是彩虹箔：左上偏暖白、右侧偏粉、左下偏灰蓝，不是单色蓝灰。
  const FACE_IN = ['#bec1e8', '#ece1f5', '#8593b3', '#707da5', '#ece4f9', '#a0afca', '#e4ecea', '#e7eeef'];
  const FACE_MID = ['#b9bde7', '#e9e0f3', '#93abc6', '#9aadc8', '#eae0f6', '#a5b0d3', '#e0e8e7', '#e2eae9'];
  const FACE_OUT = ['#b3b9e5', '#e5dff1', '#a2c8cb', '#b2c7dc', '#e9dff3', '#a9b4db', '#97aace', '#95a9d2'];
  const sv = starVerts(cx, cy, R);
  g.save();
  starPath(g, cx, cy, R);
  g.clip();
  g.globalAlpha = 0.82 + 0.18 * sw.emboss;
  for (let k = 0; k < 8; k += 1) {
    const a = sv.ring[k];
    const b = sv.ring[(k + 1) % 8];
    const fg = g.createLinearGradient(cx, cy, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    fg.addColorStop(0, FACE_IN[k]);
    // 参考的亮面（左上两块）亮区一直铺到 0.3R 才骤降，不是从中心就开始衰减
    fg.addColorStop(0.55, FACE_MID[k]);
    fg.addColorStop(1, FACE_OUT[k]);
    g.fillStyle = fg;
    g.beginPath();
    g.moveTo(cx, cy);
    g.lineTo(a[0], a[1]);
    g.lineTo(b[0], b[1]);
    g.closePath();
    g.fill();
  }
  // 中心凹面：参考脸周围是一小片灰蓝（金属被脸压出一个浅坑），
  // 不加这一层，脸会浮在镜面上。
  g.globalAlpha = 1;
  const dim = g.createRadialGradient(cx, cy + 8, 3, cx, cy + 8, R * 0.54);
  dim.addColorStop(0, 'rgba(58,74,120,.20)');
  dim.addColorStop(0.55, 'rgba(58,74,120,.09)');
  dim.addColorStop(1, 'rgba(58,74,120,0)');
  g.fillStyle = dim;
  g.fillRect(cx - R, cy - R, R * 2, R * 2);
  // 折边内侧的暗线：参考每块面靠轮廓的一侧都压了一条深色折边，
  // 只靠径向渐变会读成平面。
  g.strokeStyle = 'rgba(44,60,104,.14)';
  g.lineWidth = 7;
  g.lineJoin = 'round';
  starPath(g, cx, cy, R);
  g.stroke();
  // 折面棱线：极淡的暗/亮线，读出金属折角而不是拼色块
  g.strokeStyle = 'rgba(38,52,102,.10)';
  g.lineWidth = 0.8;
  for (let k = 0; k < 8; k += 1) {
    const v = sv.ring[k];
    g.beginPath();
    g.moveTo(cx, cy);
    g.lineTo(v[0], v[1]);
    g.stroke();
  }
  g.globalAlpha = 1;
  g.restore();

  // 整体再压一道从上到下的金属渐变，把八个面收成一个受光的整体
  g.save();
  g.globalCompositeOperation = 'overlay';
  const overall = g.createLinearGradient(cx, cy - R, cx, cy + R);
  overall.addColorStop(0, 'rgba(255,255,255,.09)');
  overall.addColorStop(0.45, 'rgba(255,255,255,0)');
  overall.addColorStop(1, 'rgba(16,26,64,.10)');
  g.fillStyle = overall;
  starPath(g, cx, cy, R);
  g.fill();
  g.restore();

  // 棱线：亮边在上、暗边在下
  g.lineJoin = 'round';
  g.strokeStyle = `rgba(255,255,255,${0.58 + 0.30 * sw.emboss})`;
  g.lineWidth = 1;
  starPath(g, cx, cy, R);
  g.stroke();
  g.save();
  g.translate(0.6, 0.9);
  g.strokeStyle = `rgba(14,22,66,${0.22 * sw.emboss})`;
  g.lineWidth = 0.7;
  starPath(g, cx, cy, R);
  g.stroke();
  g.restore();

  // 脸：位置按参考帧实测 —— 眼睛 (210,386)/(258,386)、嘴 y408–415、
  // 腮红 (189,403)/(275,404)。眼睛是竖长的深色椭圆 + 左上高光。
  const eye = (ex: number, ey: number): void => {
    const eg = g.createRadialGradient(ex - 2, ey - 4, 0.5, ex, ey, 12);
    eg.addColorStop(0, '#33405c');
    eg.addColorStop(0.55, '#232e48');
    eg.addColorStop(1, '#1b2438');
    g.fillStyle = eg;
    oval(g, ex, ey, 7.4, 10.8);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,.95)';
    oval(g, ex - 2.4, ey - 4.2, 3.0, 3.6, -0.3);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,.32)';
    oval(g, ex + 2.2, ey + 5.6, 1.3, 1.6);
    g.fill();
  };
  const cheek = (x: number, y: number): void => {
    const cg = g.createRadialGradient(x, y, 0.5, x, y, 11);
    cg.addColorStop(0, 'rgba(232,150,172,.42)');
    cg.addColorStop(1, 'rgba(232,150,172,0)');
    g.fillStyle = cg;
    oval(g, x, y, 11, 7);
    g.fill();
  };
  cheek(cx - 40, cy + 36);
  cheek(cx + 46, cy + 37);
  eye(cx - 19, cy + 19);
  eye(cx + 29, cy + 19);
  g.strokeStyle = 'rgba(88,102,132,.9)';
  g.lineWidth = 1.8;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(cx - 9, cy + 41);
  g.quadraticCurveTo(cx + 3, cy + 51, cx + 15, cy + 41);
  g.stroke();

  // 铝箔的细拉丝：让金属面有纹路而不是一块渐变
  g.save();
  starPath(g, cx, cy, R);
  g.clip();
  const rnd = mulberry32(1717);
  for (let i = 0; i < 90; i += 1) {
    const x = cx - R + rnd() * R * 2;
    g.fillStyle = rnd() > 0.5 ? `rgba(255,255,255,${0.02 + rnd() * 0.03})` : `rgba(30,44,96,${0.02 + rnd() * 0.03})`;
    g.fillRect(x, cy - R, 0.8, R * 2);
  }
  g.restore();

  // 局部 UV：一层锐高光斜压过徽标
  if (sw.spot > 0) {
    const uv = g.createLinearGradient(cx - R, cy - R * 1.05, cx + R * 0.35, cy + R * 0.85);
    uv.addColorStop(0, `rgba(255,255,255,${0.14 * sw.spot})`);
    uv.addColorStop(0.28, `rgba(255,255,255,${0.04 * sw.spot})`);
    uv.addColorStop(0.55, 'rgba(255,255,255,0)');
    uv.addColorStop(0.85, `rgba(206,226,255,${0.08 * sw.spot})`);
    uv.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = uv;
    starPath(g, cx, cy, R);
    g.fill();
  }
}

/* ------------------------------------------------------------------ *
 * 印刷字：墨晕 + 压印高光
 * ------------------------------------------------------------------ */

function printText(
  g: any,
  text: string,
  x: number,
  y: number,
  font: string,
  color: string,
  align: 'left' | 'center',
  spacing: number,
): void {
  g.font = font;
  g.textAlign = align === 'center' ? 'center' : 'left';
  g.textBaseline = 'alphabetic';
  const draw = (dx: number, dy: number, fill: string): void => {
    g.fillStyle = fill;
    if (spacing <= 0) {
      g.fillText(text, x + dx, y + dy);
      return;
    }
    let cx = align === 'center' ? x + dx - ((text.length - 1) * spacing) / 2 : x + dx;
    for (const ch of text) {
      g.fillText(ch, cx, y + dy);
      cx += g.measureText(ch).width + spacing;
    }
  };
  draw(0.5, 0.6, 'rgba(4,8,36,.20)');
  draw(-0.35, -0.4, 'rgba(255,255,255,.20)');
  draw(0, 0, color);
}

/* ------------------------------------------------------------------ *
 * 卡包主体
 * ------------------------------------------------------------------ */

export function bakePack(factory: Factory, scheme: PackScheme, scale: number, label: string): any {
  const sw = SCHEMES[scheme] || SCHEMES.spotUv;
  const made = layer(factory, PACK_W, PACK_H, scale);
  if (!made) return null;
  const { c, g } = made;
  const w = PACK_W;
  const h = PACK_H;
  const k = PACK_W / LAYOUT.spriteW;

  g.save();
  packPath(g);
  g.clip();

  /* 1. 包体底色油墨 */
  const base = g.createLinearGradient(w * 0.12, CREASE_TOP, w * 0.62, CRIMP_BOT);
  sw.body.forEach((col, i) => base.addColorStop(i / (sw.body.length - 1), col));
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);

  /* 2. 胶印网点 */
  const dots = dotTile(factory, 36, 3.2, 0.5);
  if (dots) tile(g, dots, w, h, sw.ink * 0.62, 'overlay');

  /* 3. 纸纹：两层不同尺度、错位叠加，避免出现明显重复 */
  const grainA = noiseTile(factory, 128, 31);
  const grainB = noiseTile(factory, 96, 77);
  if (grainA) tile(g, grainA, w, h, 0.20, 'overlay', 0.62);
  if (grainB) {
    g.save();
    g.translate(29, 53);
    tile(g, grainB, w, h, 0.16, 'overlay', 0.55);
    g.restore();
  }

  /* 4. 枕形明暗：两侧内收处的暗面 + 柱面高光 */
  // 参考帧 y=200/350/560 三行的左右差只有 4–18 个色阶，说明包体几乎是均匀受光，
  // 之前 0.30 的两侧压暗把右上压暗了 20 阶，是「主体渐变上」误差的主要来源。
  const cyl = g.createLinearGradient(0, 0, w, 0);
  cyl.addColorStop(0, 'rgba(8,12,54,.10)');
  cyl.addColorStop(0.05, 'rgba(8,12,54,.03)');
  cyl.addColorStop(0.2, 'rgba(255,255,255,.02)');
  cyl.addColorStop(0.44, 'rgba(255,255,255,.035)');
  cyl.addColorStop(0.68, 'rgba(255,255,255,.012)');
  cyl.addColorStop(0.9, 'rgba(8,12,54,.03)');
  cyl.addColorStop(1, 'rgba(8,12,54,.12)');
  g.fillStyle = cyl;
  g.fillRect(0, 0, w, h);

  /* 5. 上下封口压纹 */
  drawCrimp(g, sw, 0, CRIMP_TOP, false, 771);
  drawCrimp(g, sw, CRIMP_BOT, h, true, 991);

  /* 5b. 压纹对比补强（P1-1）：参考的竖楞 mean|dL/dx| ≥3.6，旧版只有 2.4。
     叠一层高频「暗楞 + 亮楞」，只在上下封口带内，不碰包体。 */
  g.save();
  g.globalCompositeOperation = 'overlay';
  const ribPitch = 5.1;
  const crimpBands: Array<[number, number]> = [
    [0, CRIMP_TOP],
    [CRIMP_BOT, h],
  ];
  for (let bi = 0; bi < crimpBands.length; bi += 1) {
    const y0 = crimpBands[bi][0];
    const y1 = crimpBands[bi][1];
    for (let x = 0; x < w; x += ribPitch) {
      g.fillStyle = 'rgba(8,14,58,.22)';
      g.fillRect(x, y0, 2.1, y1 - y0);
      g.fillStyle = 'rgba(255,255,255,.20)';
      g.fillRect(x + 2.5, y0, 1.7, y1 - y0);
    }
  }
  g.restore();
  g.globalCompositeOperation = 'source-over';

  /* 6. 折痕：上折痕是暗线 + 下方反弹光；下折痕只有暗线 */
  g.fillStyle = sw.crease;
  g.globalAlpha = 0.55;
  g.fillRect(0, CRIMP_TOP - 1.4, w, 1.8);
  g.globalAlpha = 1;
  // 参考帧 y44 (27,51,175) 是一条暗线，y48 就回到 (42,66,224)：
  // 折痕处没有「白反弹」，之前那条 0.34 的亮带是「封口折痕」ΔE 的主要来源。
  const cg = g.createLinearGradient(0, CRIMP_TOP, 0, CRIMP_TOP + 8);
  cg.addColorStop(0, 'rgba(10,16,64,.30)');
  cg.addColorStop(0.5, 'rgba(10,16,64,.12)');
  cg.addColorStop(1, 'rgba(10,16,64,0)');
  g.fillStyle = cg;
  g.fillRect(0, CRIMP_TOP, w, 8);

  // 下折痕：参考帧 y596–606 是一条约 10 单位宽、边界发虚的柔亮带（≈164,183,254），
  // 上面渐入、下面压暗成折线。旧版是 3.2+2.2 两条硬边矩形，2× 下会读成两道贴纸。
  const cr = g.createLinearGradient(0, CREASE_BOT - 8, 0, CREASE_BOT + 8);
  cr.addColorStop(0, 'rgba(164,183,254,0)');
  cr.addColorStop(0.2, 'rgba(164,183,254,.26)');
  cr.addColorStop(0.42, 'rgba(170,189,255,.8)');
  cr.addColorStop(0.56, 'rgba(164,183,254,.86)');
  cr.addColorStop(0.74, 'rgba(108,128,206,.42)');
  cr.addColorStop(0.88, 'rgba(16,25,92,.34)');
  cr.addColorStop(1, 'rgba(16,25,92,0)');
  g.fillStyle = cr;
  g.fillRect(0, CREASE_BOT - 8, w, 16);

  /* 7. 覆膜反光：左上柔光 + 右下冷反光（纸塑复合/局部UV 更强） */
  const gl1 = g.createRadialGradient(w * 0.06, h * 0.16, 4, w * 0.06, h * 0.16, w * 0.62);
  gl1.addColorStop(0, `rgba(224,238,255,${0.075 * sw.gloss})`);
  gl1.addColorStop(0.22, `rgba(203,224,255,${0.045 * sw.gloss})`);
  gl1.addColorStop(0.5, `rgba(186,212,255,${0.02 * sw.gloss})`);
  gl1.addColorStop(1, 'rgba(170,200,255,0)');
  g.fillStyle = gl1;
  g.fillRect(0, 0, w, h);

  // 参考帧 y175–270 的中间一列 (58,85,232) 比左右两侧亮 15 阶：覆膜在枕形中部的竖向高光
  const mid = g.createRadialGradient(w * 0.52, h * 0.30, 6, w * 0.52, h * 0.30, w * 0.40);
  mid.addColorStop(0, `rgba(226,240,255,${0.075 * sw.gloss})`);
  mid.addColorStop(0.45, `rgba(210,230,255,${0.035 * sw.gloss})`);
  mid.addColorStop(1, 'rgba(200,222,255,0)');
  g.fillStyle = mid;
  g.fillRect(0, 0, w, h);

  // 折痕下方的窄亮带：参考帧里这一段（y 52–120）比包体亮 60 个色阶，
  // 是覆膜把顶部的光反弹下来的结果，也是「有膜」最直接的证据。
  // 只铺到撕口线以上：这段光属于封口折痕，撕开后应该跟着封口条一起走，
  // 否则包口底下会留一条发光带，撕裂截面就读不出来了。
  const band = g.createLinearGradient(0, CRIMP_TOP + 2, 0, 62);
  band.addColorStop(0, `rgba(230,242,255,${0.10 * sw.gloss})`);
  band.addColorStop(0.4, `rgba(214,232,255,${0.03 * sw.gloss})`);
  band.addColorStop(1, 'rgba(200,224,255,0)');
  g.fillStyle = band;
  g.fillRect(0, CRIMP_TOP + 2, w, 20);

  // 参考帧右下角 (28,50,192) 比包体中心暗 30 阶：右下没有冷反光，
  // 之前那块 0.09 的 gl2 直接把「主体渐变上」的右侧提亮了 18 阶，已移除。

  /* 8. 烫印徽标：参考帧实测包围盒 77–385 / 213–519（约 308×306），
     所以 R 取 152.5、中心下移到 366；上下文字与星尖各留 ≥58 单位。 */
  if (grainA) tile(g, grainA, w, h, 0.16, 'overlay', 0.62);
  drawEmblem(g, sw, w * 0.5 - 1, 367, 152);

  /* 8b. 星箔统一（P1-2）：徽标八个折面各自渐变会在交界留下直线接缝。
     用同一条星形路径裁一张连续银箔渐变把接缝盖掉，再叠一条锐高光带，
     得到「一块连续箔 + 一条随视角走的光」而不是拼贴。 */
  g.save();
  starPath(g, w * 0.5 - 1, 367, 152);
  g.clip();
  const foil = g.createLinearGradient(w * 0.5 - 152, 367 - 152, w * 0.5 + 132, 367 + 96);
  foil.addColorStop(0, 'rgba(226,236,255,.58)');
  foil.addColorStop(0.24, 'rgba(255,255,255,.66)');
  foil.addColorStop(0.44, 'rgba(198,211,234,.52)');
  foil.addColorStop(0.62, 'rgba(122,137,174,.50)');
  foil.addColorStop(0.84, 'rgba(168,184,214,.42)');
  foil.addColorStop(1, 'rgba(210,222,244,.46)');
  g.globalCompositeOperation = 'overlay';
  g.fillStyle = foil;
  g.fillRect(w * 0.5 - 165, 200, 330, 340);

  const spec = g.createLinearGradient(w * 0.5 - 150, 280, w * 0.5 + 90, 450);
  spec.addColorStop(0, 'rgba(255,255,255,0)');
  spec.addColorStop(0.42, 'rgba(255,255,255,.92)');
  spec.addColorStop(0.5, 'rgba(255,255,255,.22)');
  spec.addColorStop(0.62, 'rgba(214,232,255,.36)');
  spec.addColorStop(1, 'rgba(255,255,255,0)');
  g.globalCompositeOperation = 'lighter';
  g.globalAlpha = 0.55;
  g.fillStyle = spec;
  g.fillRect(w * 0.5 - 165, 200, 330, 340);
  g.restore();
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = 1;

  /* 9. 印刷字 */
  printText(g, '拆词记', 42 * k, 148 * k, `700 ${40 * k}px "PingFang SC","Noto Sans CJK SC",sans-serif`, 'rgba(255,255,255,.97)', 'left', 0);
  printText(g, 'FREQUENCY SELECTED', 44 * k, 170 * k, `500 ${11 * k}px "PingFang SC","Noto Sans CJK SC",sans-serif`, 'rgba(255,255,255,.60)', 'left', 1.6 * k);
  printText(g, label, w * 0.5, 664 * k, `500 ${13 * k}px "PingFang SC","Noto Sans CJK SC",sans-serif`, 'rgba(255,255,255,.90)', 'center', 1.2 * k);
  printText(g, 'frequency weighted', w * 0.5, 722 * k, `400 ${9 * k}px "PingFang SC","Noto Sans CJK SC",sans-serif`, 'rgba(255,255,255,.50)', 'center', 0);
  if (grainB) {
    g.save();
    g.translate(11, 19);
    tile(g, grainB, w, h, 0.13, 'overlay', 0.55);
    g.restore();
  }

  /* 10. 边缘滚光：左缘的亮带不是等宽白条。参考帧逐行取 alpha 剖面得到：
     y70–200 是「宽平台」（亮到 x5–x7，宽约 16），y300 收到 ~10，
     y440–510 只剩贴边的 4–6px 硬高光，y570 之后几乎熄灭。
     所以按高度插值「宽度 / 峰值 / 平台度」三件事，而不是固定 12px。 */
  const rimAnchors: Array<[number, number, number, number, number]> = [
    // y, 宽度, 峰值alpha, 形状(0=平台型侧壁反光, 1=贴边硬高光), 色温(0=冷白, 1=暖白)
    [62, 16, 1.0, 0, 1],
    [200, 16, 0.95, 0.05, 1],
    [280, 8.5, 0.98, 0.5, 0.45],
    [360, 10, 0.9, 0.35, 0],
    [440, 9.5, 0.93, 0.45, 0],
    [500, 8.5, 0.96, 0.5, 0],
    [560, 6, 0.75, 0.7, 0],
    [575, 4.8, 0.42, 0.9, 0],
    [612, 4, 0.28, 1, 0],
  ];
  const rimAt = (y: number): [number, number, number, number] => {
    let i = 0;
    while (i < rimAnchors.length - 2 && y > rimAnchors[i + 1][0]) i += 1;
    const a = rimAnchors[i];
    const b = rimAnchors[i + 1];
    const f = Math.max(0, Math.min(1, (y - a[0]) / (b[0] - a[0])));
    return [
      a[1] + (b[1] - a[1]) * f,
      a[2] + (b[2] - a[2]) * f,
      a[3] + (b[3] - a[3]) * f,
      a[4] + (b[4] - a[4]) * f,
    ];
  };
  const wideA = [1, 0.98, 0.9, 0.72, 0.42, 0.22, 0.1, 0];
  const edgeA = [1, 0.94, 0.65, 0.3, 0.12, 0.04, 0.01, 0];
  const stopAt = [0, 0.12, 0.28, 0.4, 0.5, 0.62, 0.8, 1];
  for (let y0 = 0; y0 < h; y0 += 24) {
    const y1 = Math.min(h, y0 + 24);
    const [wd, peak, shape, warm] = rimAt((y0 + y1) / 2);
    // 上段其实是被左侧暖光打亮的：参考帧 y150 的亮带是 (226,226,229) 中性，
    // 不是蓝白；下段才回到冷白。用色温插值，避免整条边泛蓝。
    const cR = Math.round(255 * warm + 248 * (1 - warm));
    const cG = Math.round(254 * warm + 251 * (1 - warm));
    const cB = Math.round(232 * warm + 255 * (1 - warm));
    const rg = g.createLinearGradient(0, 0, wd, 0);
    for (let i = 0; i < stopAt.length; i += 1) {
      const a = (wideA[i] * (1 - shape) + edgeA[i] * shape) * peak;
      const col = i === stopAt.length - 1 ? 'rgba(236,245,253,0)' : `rgba(${cR},${cG},${cB},${a})`;
      rg.addColorStop(stopAt[i], col);
    }
    g.fillStyle = rg;
    g.fillRect(0, y0, wd, y1 - y0);
  }

  // 左缘 4px 蓝相柔光（P1-4）：参考是 #DFE7FC→#737CE3 的窄过渡，
  // 旧版是 8px 中性灰白刀线，色相和包体不同族。
  const lb = g.createLinearGradient(0, 0, 4.4, 0);
  lb.addColorStop(0, 'rgba(223,231,252,.58)');
  lb.addColorStop(0.38, 'rgba(150,163,235,.30)');
  lb.addColorStop(1, 'rgba(115,124,227,0)');
  g.fillStyle = lb;
  g.fillRect(0, 0, 4.4, h);

  // 右缘的暗部与滚光必须跟着透视边走：矩形渐变在内收段会被裁掉亮边，
  // 右缘会变成一条「没有高光的硬切口」。这里沿实际边缘分几道描边叠加，
  // 由外到内依次是 亮滚边(1.4) → 亮晕(3.4) → 暗部(9/20/34)，只画在包体一侧。
  const edge = (): void => {
    g.beginPath();
    const rt = topWave(1);
    const rb = bottomWave(1);
    g.moveTo(px(w, rt), rt);
    for (let i = 1; i <= 56; i += 1) {
      const y = rt + (rb - rt) * (i / 56);
      g.lineTo(px(w, y), y);
    }
  };
  g.lineJoin = 'round';
  g.lineCap = 'round';
  edge();
  g.strokeStyle = 'rgba(6,10,44,.05)';
  g.lineWidth = 34;
  g.stroke();
  edge();
  g.strokeStyle = 'rgba(6,10,44,.09)';
  g.lineWidth = 20;
  g.stroke();
  edge();
  g.strokeStyle = 'rgba(4,8,38,.20)';
  g.lineWidth = 9;
  g.stroke();
  edge();
  g.strokeStyle = 'rgba(255,255,255,.34)';
  g.lineWidth = 3.2;
  g.stroke();
  edge();
  g.strokeStyle = 'rgba(255,255,255,.62)';
  g.lineWidth = 1.4;
  g.stroke();

  // 上沿波浪亮边
  g.beginPath();
  for (let i = 0; i <= 56; i += 1) {
    const t = i / 56;
    const y = topWave(t);
    if (i === 0) g.moveTo(0, y);
    else g.lineTo(t * w, y);
  }
  g.strokeStyle = `rgba(255,255,255,${0.10 + sw.rimAlpha * 0.20})`;
  g.lineWidth = 1;
  g.stroke();

  /* 10b. 主光方向梯度（P0-5）：3D 面光在平面上是常数，横跨 ΔL 只有 12。
     平面光照的位置差异是「离光源越远越暗」，烘焙层补一层横向衰减 + 左 1/3 窄亮带，
     几何侧壁/倒角仍然走真实法线着色，两者叠加后前脸横跨 ΔL≥25。 */
  const dirLight = g.createLinearGradient(0, 0, w, 0);
  dirLight.addColorStop(0, 'rgba(255,255,255,.17)');
  dirLight.addColorStop(0.1, 'rgba(255,255,255,.075)');
  dirLight.addColorStop(0.28, 'rgba(255,255,255,0)');
  dirLight.addColorStop(0.6, 'rgba(7,11,48,.13)');
  dirLight.addColorStop(1, 'rgba(4,7,36,.46)');
  g.fillStyle = dirLight;
  g.fillRect(0, 0, w, h);

  // 左 1/3 的窄镜面光带（20–40u 宽，比邻近区域高 ≥12 L）
  const strip = g.createLinearGradient(w * 0.1, 0, w * 0.29, 0);
  strip.addColorStop(0, 'rgba(236,244,255,0)');
  strip.addColorStop(0.4, 'rgba(242,248,255,.16)');
  strip.addColorStop(0.52, 'rgba(255,255,255,.24)');
  strip.addColorStop(0.68, 'rgba(230,240,255,.12)');
  strip.addColorStop(1, 'rgba(230,240,255,0)');
  g.fillStyle = strip;
  g.fillRect(w * 0.1, CREASE_TOP, w * 0.19, h - CREASE_TOP - 12);

  /* 11. 磨损：四角擦白、边缘豁口、细划痕 */
  const wr = mulberry32(20261215);
  g.save();
  const corner = (cx: number, cy: number, dx: number, dy: number): void => {
    for (let i = 0; i < 2; i += 1) {
      const r = 3 + wr() * 7;
      g.globalAlpha = 0.05 + wr() * 0.08;
      g.fillStyle = wr() > 0.5 ? '#dfe7f6' : '#c2cfe8';
      g.beginPath();
      g.ellipse(cx + dx * wr() * 4, cy + dy * wr() * 4, r * (0.5 + wr() * 0.6), r * (0.22 + wr() * 0.3), wr() * Math.PI, 0, Math.PI * 2);
      g.fill();
    }
  };
  corner(4, 6, 1, 1);
  corner(w - 4, 6, -1, 1);
  corner(4, h - 6, 1, -1);
  corner(w - 4, h - 6, -1, -1);

  for (let i = 0; i < 12; i += 1) {
    const yy = 60 + wr() * (h - 120);
    const left = wr() > 0.5;
    g.globalAlpha = 0.035 + wr() * 0.06;
    g.fillStyle = '#dbe4f6';
    g.fillRect(left ? 1.4 + wr() * 1.8 : w - 3.2 - wr() * 1.8, yy, 0.9 + wr() * 1.4, 1.2 + wr() * 3);
  }
  for (let i = 0; i < 4; i += 1) {
    g.globalAlpha = 0.03 + wr() * 0.04;
    g.strokeStyle = '#ffffff';
    g.lineWidth = 0.7;
    g.beginPath();
    const x0 = 50 + wr() * (w - 100);
    const y0 = 150 + wr() * (h - 300);
    g.moveTo(x0, y0);
    g.lineTo(x0 + 16 + wr() * 34, y0 - 5 + wr() * 10);
    g.stroke();
  }
  g.globalAlpha = 1;
  g.restore();

  g.restore();
  return c;
}

/* ------------------------------------------------------------------ *
 * 撕下的封口条（撕口线在 78，条带 = 封口压纹 + 一小段印刷面 + 白口）
 * ------------------------------------------------------------------ */

export function bakeSeal(factory: Factory, scheme: PackScheme, scale: number): any {
  const sw = SCHEMES[scheme] || SCHEMES.spotUv;
  const w = PACK_W;
  const h = 88;
  const made = layer(factory, w, h, scale);
  if (!made) return null;
  const { c, g } = made;

  g.save();
  g.beginPath();
  for (let i = 0; i <= 56; i += 1) {
    const t = i / 56;
    const y = topWave(t) + 1;
    if (i === 0) g.moveTo(0, y);
    else g.lineTo(t * w, y);
  }
  g.lineTo(w, 78);
  for (let i = 64; i >= 0; i -= 1) g.lineTo((i / 64) * w, 78 + TEAR_JAG[i] * 0.5);
  g.closePath();
  g.clip();

  // 上半段是封口压纹，下半段是被一起撕下来的印刷面
  const grd = g.createLinearGradient(0, 0, 0, 78);
  grd.addColorStop(0, sw.crimpLight);
  grd.addColorStop(0.12, sw.crimpMid);
  grd.addColorStop(0.34, sw.crimpDark);
  grd.addColorStop(0.44, sw.crimpDark);
  grd.addColorStop(0.5, sw.crimpMid);
  grd.addColorStop(0.56, sw.body[0]);
  grd.addColorStop(1, sw.body[1]);
  g.fillStyle = grd;
  g.fillRect(0, 0, w, h);

  const rnd = mulberry32(3311);
  for (let x = 0.6; x < w; x += 5.1) {
    const a = 0.10 + rnd() * 0.10;
    g.fillStyle = `rgba(8,12,52,${a})`;
    g.fillRect(x, 4, 1.3, 36);
    g.fillStyle = `rgba(255,255,255,${0.05 + rnd() * 0.05})`;
    g.fillRect(x + 1.5, 4, 0.8, 36);
  }
  for (const yy of [16, 28, 38]) {
    g.fillStyle = 'rgba(8,12,50,.18)';
    g.fillRect(0, yy, w, 0.8);
  }
  // 折痕亮带
  const cg = g.createLinearGradient(0, 42, 0, 52);
  cg.addColorStop(0, 'rgba(255,255,255,.30)');
  cg.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = cg;
  g.fillRect(0, 42, w, 10);

  // 纸纹
  tile(g, noiseTile(factory, 96, 555), w, h, 0.2, 'overlay', 0.6);

  // 撕开截面：白口 + 纤维
  g.beginPath();
  g.moveTo(0, 78 + TEAR_JAG[0] * 0.5);
  for (let i = 0; i <= 64; i += 1) g.lineTo((i / 64) * w, 78 + TEAR_JAG[i] * 0.5);
  for (let i = 64; i >= 0; i -= 1) g.lineTo((i / 64) * w, 78 + TEAR_JAG[i] * 0.5 + tearLipThickness(i) * 0.6);
  g.closePath();
  g.fillStyle = sw.lip;
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,.7)';
  g.lineWidth = 0.7;
  g.beginPath();
  for (let i = 0; i <= 64; i += 1) {
    const x = (i / 64) * w;
    const y = 78 + TEAR_JAG[i] * 0.5;
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.stroke();

  // 两端滚光
  g.fillStyle = 'rgba(255,255,255,.22)';
  g.fillRect(0, 4, 1.4, 74);
  g.fillRect(w - 1.4, 4, 1.4, 74);
  g.restore();
  return c;
}

/* ------------------------------------------------------------------ *
 * 撕裂截面白口（贴在包体撕口线上）
 * ------------------------------------------------------------------ */

export function bakeLip(factory: Factory, scheme: PackScheme, scale: number): any {
  const sw = SCHEMES[scheme] || SCHEMES.spotUv;
  const w = PACK_W;
  const pad = 11;
  const h = 24;
  const made = layer(factory, w, h, scale);
  if (!made) return null;
  const { c, g } = made;
  const top = (i: number): number => pad + TEAR_JAG[i];

  // 撕裂口「外侧」的暗部：从上往下压到齿尖，参考帧里这条灰带让白口立起来
  // 参考帧里白口外侧那条灰带只有 2 个单位宽；之前给到 5 个单位，
  // 锯齿就被涂成了圆鼓鼓的波浪，齿形读不出来。
  g.beginPath();
  g.moveTo(0, top(0) - 2.2);
  for (let i = 0; i <= 64; i += 1) g.lineTo((i / 64) * w, top(i) - 2.2);
  for (let i = 64; i >= 0; i -= 1) g.lineTo((i / 64) * w, top(i));
  g.closePath();
  const outer = g.createLinearGradient(0, pad - 3, 0, pad + 1);
  outer.addColorStop(0, 'rgba(74,92,136,0)');
  outer.addColorStop(0.7, 'rgba(56,72,116,.24)');
  outer.addColorStop(1, 'rgba(38,52,90,.40)');
  g.fillStyle = outer;
  g.fill();

  g.beginPath();
  g.moveTo(0, top(0));
  for (let i = 0; i <= 64; i += 1) g.lineTo((i / 64) * w, top(i));
  for (let i = 64; i >= 0; i -= 1) g.lineTo((i / 64) * w, top(i) + tearLipThickness(i));
  g.closePath();

  const grd = g.createLinearGradient(0, pad - 5, 0, pad + 9);
  grd.addColorStop(0, 'rgba(255,255,255,.92)');
  grd.addColorStop(0.45, sw.lip);
  grd.addColorStop(1, 'rgba(146,160,190,.92)');
  g.fillStyle = grd;
  g.fill();

  // 截面上的纸纤维与铝箔亮点
  const rnd = mulberry32(6161);
  for (let i = 0; i < 140; i += 1) {
    const idx = Math.floor(rnd() * 64);
    const x = (idx / 64) * w + rnd() * 7;
    const y = top(idx) + rnd() * tearLipThickness(idx);
    g.fillStyle = rnd() > 0.5 ? `rgba(255,255,255,${0.45 + rnd() * 0.45})` : `rgba(132,148,180,${0.22 + rnd() * 0.28})`;
    g.fillRect(x, y, 0.8 + rnd() * 1.5, 0.6);
  }

  // 上沿细亮线，让撕裂口立起来
  g.beginPath();
  for (let i = 0; i <= 64; i += 1) {
    const x = (i / 64) * w;
    const y = top(i);
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.strokeStyle = 'rgba(255,255,255,.80)';
  g.lineWidth = 1;
  g.stroke();

  // 白口下沿的暗边：厚度感
  g.beginPath();
  for (let i = 0; i <= 64; i += 1) {
    const x = (i / 64) * w;
    const y = top(i) + tearLipThickness(i);
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.strokeStyle = 'rgba(24,34,80,.28)';
  g.lineWidth = 0.8;
  g.stroke();
  return c;
}

/**
 * 撕口内腔后壁（P0-2）：旧版是一整块 rgba(22,24,52,.88) 的近黑，
 * 100% 放大读作「破洞」。这里按参考帧做成「被照亮的纸腔」：
 *   顶部（袋底）最亮 #F7FAFF → 撕口线附近 #D2DCF2，侧壁做 18% 内阴影，
 *   再叠 8 条纸叠层的横向分界，撕口带内能测到 ≥3 个明暗层次。
 * 纹理坐标与卡包同源（460×702，y 向下），运行时贴在内腔平面上。
 */
export function bakeCavity(factory: Factory): any {
  const w = PACK_W;
  const h = PACK_H;
  const made = layer(factory, w, h, 1);
  if (!made) return null;
  const { c, g } = made;
  // 可见区域只到撕口线（y≈110），梯度主要铺在前 160u
  const grd = g.createLinearGradient(0, 0, 0, 240);
  grd.addColorStop(0, '#f9fbff');
  grd.addColorStop(0.34, '#eaf0fc');
  grd.addColorStop(0.62, '#dde5f7');
  grd.addColorStop(1, '#c9d4ef');
  g.fillStyle = grd;
  g.fillRect(0, 0, w, h);

  // 侧壁内阴影：越靠左右越暗，读出袋子的宽度
  const side = g.createLinearGradient(0, 0, w, 0);
  side.addColorStop(0, 'rgba(38,52,96,.30)');
  side.addColorStop(0.07, 'rgba(38,52,96,.10)');
  side.addColorStop(0.5, 'rgba(38,52,96,0)');
  side.addColorStop(0.93, 'rgba(38,52,96,.12)');
  side.addColorStop(1, 'rgba(38,52,96,.32)');
  g.fillStyle = side;
  g.fillRect(0, 0, w, h);

  // 纸叠层：内腔里的横向分界（只在前 160u，越深越弱）
  const rnd = mulberry32(9091);
  for (let i = 0; i < 9; i += 1) {
    const y = 8 + i * 17 + rnd() * 5;
    const a = 0.1 * (1 - y / 200);
    if (a <= 0.01) continue;
    g.fillStyle = `rgba(96,112,158,${a.toFixed(3)})`;
    g.fillRect(14 + rnd() * 20, y, w - 28 - rnd() * 30, 1.4);
    g.fillStyle = `rgba(255,255,255,${(a * 1.3).toFixed(3)})`;
    g.fillRect(14 + rnd() * 20, y + 1.6, w - 28 - rnd() * 30, 1.1);
  }

  // 纸纤维噪点
  for (let i = 0; i < 900; i += 1) {
    const v = rnd();
    g.fillStyle = v > 0.5 ? 'rgba(255,255,255,.16)' : 'rgba(120,136,178,.10)';
    g.fillRect(rnd() * w, rnd() * 220, 1.2, 1);
  }
  return c;
}

/** 撕口内侧的暗部：给口腔一点深度 */
export function bakeShade(factory: Factory): any {
  const made = layer(factory, 8, 64, 1);
  if (!made) return null;
  const { c, g } = made;
  const grd = g.createLinearGradient(0, 0, 0, 64);
  grd.addColorStop(0, 'rgba(4,8,34,.52)');
  grd.addColorStop(0.4, 'rgba(4,8,34,.18)');
  grd.addColorStop(1, 'rgba(4,8,34,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 8, 64);
  return c;
}

/** 覆膜扫光条：一条柔亮带，运行时按时间平移旋转（不逐帧做渐变） */
export function bakeSheen(factory: Factory, scheme: PackScheme): any {
  const sw = SCHEMES[scheme] || SCHEMES.spotUv;
  const w = 240;
  const h = 820;
  const made = layer(factory, w, h, 1);
  if (!made) return null;
  const { c, g } = made;
  const grd = g.createLinearGradient(0, 0, w, 0);
  grd.addColorStop(0, 'rgba(255,255,255,0)');
  grd.addColorStop(0.36, `rgba(226,240,255,${0.10 + sw.gloss * 0.16})`);
  grd.addColorStop(0.5, `rgba(255,255,255,${0.16 + sw.gloss * 0.22})`);
  grd.addColorStop(0.64, `rgba(226,240,255,${0.10 + sw.gloss * 0.16})`);
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, w, h);
  const fade = g.createLinearGradient(0, 0, 0, h);
  fade.addColorStop(0, 'rgba(0,0,0,1)');
  fade.addColorStop(0.14, 'rgba(0,0,0,0)');
  fade.addColorStop(0.86, 'rgba(0,0,0,0)');
  fade.addColorStop(1, 'rgba(0,0,0,1)');
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = fade;
  g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'source-over';
  return c;
}

export function bakePackSprites(
  factory: Factory,
  scheme: PackScheme,
  scale: number,
  label: string,
): PackSprites | null {
  const pack = bakePack(factory, scheme, scale, label);
  if (!pack) return null;
  return {
    pack,
    seal: bakeSeal(factory, scheme, scale),
    lip: bakeLip(factory, scheme, scale),
    shade: bakeShade(factory),
    sheen: bakeSheen(factory, scheme),
  };
}
