/**
 * 结果页的 3D 卡面：复用卡牌渲染器（three/card.ts）画一张静态帧，
 * 只画卡面与厚度，不放文字 —— 文字/按钮仍是页面里的 2D 视图（P1-9）。
 *
 * 帧里保留第 3 批的三件事：
 *   1. 三段卡缘（前缘亮线 / 侧壁 / 后缘暗线），让卡片读作有厚度的板；
 *   2. 视角相关高光（预烘扫光条按主光反射位置平移）；
 *   3. 卡下方的接触投影（不是纯投影贴图，位置由光照方向算出）。
 */
import { mat4FromEuler } from './three/math3d';
import { createView, updateView, defaultRig } from './three/camera';
import { createLights, buildPalette } from './three/light';
import { createCardRender, drawCardSlab } from './three/card';
import { RARITY_PALETTE } from './art';

export interface HeroFaceOpts {
  width: number;
  height: number;
  dpr: number;
  rarity: string;
  /** 卡面宽高（设计单位，与 LAYOUT.cardW/H 一致） */
  cardW: number;
  cardH: number;
  createCanvas: (w: number, h: number) => any;
}

/** 稀有度 → 卡面主色（与 RARITY_PALETTE 同源，取中间调） */
function faceColors(rarity: string): { a: string; b: string; ink: string } {
  const p = (RARITY_PALETTE as any)[rarity] || (RARITY_PALETTE as any).N;
  if (!p) return { a: '#fdf7ea', b: '#efe0c6', ink: '#7a5a18' };
  return { a: p.head[0], b: p.head[2], ink: p.ink };
}

/** 画一张卡面纹理（只含底材 / 箔面 / 纸纹，不含文字） */
function bakeFace(opts: HeroFaceOpts): any {
  const w = 300;
  const h = 344;
  const c = opts.createCanvas(w, h);
  if (!c) return null;
  const g = c.getContext('2d');
  const col = faceColors(opts.rarity);
  const grd = g.createLinearGradient(0, 0, w * 0.9, h);
  grd.addColorStop(0, col.a);
  grd.addColorStop(0.52, '#ffffff');
  grd.addColorStop(1, col.b);
  g.fillStyle = grd;
  g.fillRect(0, 0, w, h);

  // 纸纹：细横纹 + 噪点
  g.globalAlpha = 0.06;
  for (let y = 0; y < h; y += 3) {
    g.fillStyle = y % 6 === 0 ? '#8a7a58' : '#ffffff';
    g.fillRect(0, y, w, 1);
  }
  g.globalAlpha = 1;
  let seed = 7;
  const rnd = (): number => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  for (let i = 0; i < 1400; i += 1) {
    g.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,.20)' : 'rgba(120,104,72,.10)';
    g.fillRect(rnd() * w, rnd() * h, 1.1, 1.1);
  }

  // 箔面扫光（静态一条，随视角的那条由运行时叠）
  const foil = g.createLinearGradient(0, 0, w, h);
  foil.addColorStop(0.1, 'rgba(255,255,255,0)');
  foil.addColorStop(0.42, 'rgba(255,255,255,.50)');
  foil.addColorStop(0.52, 'rgba(255,248,214,.28)');
  foil.addColorStop(0.66, 'rgba(255,255,255,0)');
  g.globalCompositeOperation = 'overlay';
  g.fillStyle = foil;
  g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'source-over';

  // 内框（金线），让卡面有层次
  g.strokeStyle = 'rgba(186,142,52,.55)';
  g.lineWidth = 2.2;
  const rr = 22;
  g.beginPath();
  g.moveTo(rr + 8, 10);
  g.lineTo(w - rr - 8, 10);
  g.quadraticCurveTo(w - 10, 10, w - 10, rr + 8);
  g.lineTo(w - 10, h - rr - 8);
  g.quadraticCurveTo(w - 10, h - 10, w - rr - 8, h - 10);
  g.lineTo(rr + 8, h - 10);
  g.quadraticCurveTo(10, h - 10, 10, h - rr - 8);
  g.lineTo(10, rr + 8);
  g.quadraticCurveTo(10, 10, rr + 8, 10);
  g.closePath();
  g.stroke();
  void col.ink;
  return c;
}

/**
 * 在结果页的 canvas 上画一帧 3D 卡面。
 * 返回 false 表示环境不支持（没有 2d canvas / 离屏画布创建失败）。
 * 调用方必须「隐藏平面卡面」（.is-3d-off），不能保留 CSS 渐变卡 —— 否则会把 2D 画面带回来。
 */
export function paintHeroFace(ctx: any, opts: HeroFaceOpts): boolean {
  if (!ctx || !opts || opts.width <= 0 || opts.height <= 0) return false;
  const dpr = opts.dpr || 1;
  const W = Math.round(opts.width * dpr);
  const H = Math.round(opts.height * dpr);
  const face = bakeFace(opts);
  if (!face) return false;

  const lights = createLights();
  const rig = defaultRig();
  rig.fovY = 38 * (Math.PI / 180);
  rig.yaw = -10 * (Math.PI / 180);
  rig.pitch = 4 * (Math.PI / 180);
  rig.roll = 0;
  // 让卡高占到画布的 84%（焦距只跟画布高有关，所以与分辨率无关）
  rig.dist = opts.cardH / (0.84 * 2 * Math.tan(rig.fovY * 0.5));
  rig.targetX = 0;
  rig.targetY = 0;
  rig.targetZ = 0;
  const view = createView();
  updateView(view, rig, W, H);

  const cr = createCardRender(opts.cardW, opts.cardH, 8);
  const edgePal = buildPalette(245, 247, 255);
  // 卡姿态：轻微 yaw（露出右壁）+ 一点 roll（露出上/下壁）
  const m = mat4FromEuler(new Float64Array(16) as any, 0, 0, 0, 0, -0.12, 0.035, 1, 1, 1);
  ctx.clearRect(0, 0, W, H);
  drawCardSlab(ctx, view, lights, cr, m, {
    faceTex: face,
    backTex: null,
    edgePal,
    maxN: 4,
    alpha: 1,
    edges: true,
    cast: 1,
    sheenTex: null,
  });
  return true;
}
