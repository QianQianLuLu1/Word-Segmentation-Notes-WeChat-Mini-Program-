/**
 * 地面接触阴影：把片状物体的四个角沿光照方向投到地面 y = groundY，
 * 得到一个真实的四边形阴影（随高度、倾角、位置变化）。
 *
 * 三段结构（P0-1 整改）：
 *   1. 接触核：包底正下方 0–10px，ΔL≥42 的深色；
 *   2. 外扩层：按 grow 逐层放大、alpha 逐层衰减，形成 60px 左右的柔和衰减；
 *   3. 颜色：mix(背景, 包体蓝, .35)，去掉旧版的褐灰（`#2a1f3d`）。
 *
 * 画在 1/K 分辨率的小缓冲里再放大回屏：放大插值本身就是柔边，
 * 比在主画布上画多层同心多边形便宜，也不会出现硬直边。
 */
import type { Mat4 } from './math3d';
import { mat4Point } from './math3d';
import type { CameraView } from './camera';
import { project } from './camera';
import type { LightRig } from './light';

const qx = new Float32Array(4);
const qy = new Float32Array(4);
const pt = { x: 0, y: 0, z: 0 };
const pj = { x: 0, y: 0, z: 0 };

let cxs = 0;
let cys = 0;
let growS = 1;
let fadeS = 1;
/** 接触核的独立收缩比（比外扩层更小更实） */
let coreS = 0.99;

/** 阴影颜色：背景（#f8f0ea）× 包体蓝（#2b3ae0），35% —— 冷紫灰，不带褐 */
const SHADOW_RGB = '176,176,230';

/** 屏幕包围盒累加器（跨多个物体的阴影） */
export interface BBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * 把物体投影成地面四边形，结果写进模块级暂存（qx/qy/中心/缩放系数）。
 * 返回 false 表示不可见（在相机背后）。
 *
 * groundY 取「物体静止时的底缘」而不是远处地面：这样静止时影子紧贴包底，
 * 物体抬升后才按高度沿光照反方向偏移、变大变淡 —— 位置随高度变化。
 */
export function projectShadowQuad(
  view: CameraView,
  li: LightRig,
  m: Mat4,
  w: number,
  h: number,
  groundY: number,
  bandY?: number,
  bandH?: number,
): boolean {
  const hx = w / 2;
  // 默认只投「下半段」：物体在高处时把整片轮廓投到地面会拉出一条长影子，
  // 读作地面上的托板（P0-1 的反向问题）。取底部 bandH 高的一段，
  // 影子就变成贴着物体下方的接触带，高度只影响它的偏移与大小。
  const bh = bandH === undefined ? h * 0.2 : bandH;
  const yc = bandY === undefined ? -h / 2 + bh / 2 : bandY;
  const y0 = yc - bh / 2;
  const y1 = yc + bh / 2;
  const cs = [-hx, y0, hx, y0, hx, y1, -hx, y1];
  for (let i = 0; i < 4; i += 1) {
    mat4Point(m, cs[i * 2], cs[i * 2 + 1], 0, pt);
    // 沿光照方向投到地面：p' = p + L * t，t = (groundY - p.y) / L.y
    const t = (groundY - pt.y) / (li.sy || 1);
    if (!project(view, pt.x + li.sx * t, groundY, pt.z + li.sz * t, pj)) return false;
    qx[i] = pj.x;
    qy[i] = pj.y;
  }

  // 底缘离地越高：影子越大越淡（用底缘而不是中心，静止时才是贴地的接触影）
  const bottom = m[7] + y0;
  const lift = Math.max(0, bottom - groundY);
  growS = 1 + lift / 2200;
  fadeS = 1 / (1 + lift / 1100);
  coreS = 0.995 - Math.min(0.02, lift / 24000);
  cxs = (qx[0] + qx[1] + qx[2] + qx[3]) / 4;
  cys = (qy[0] + qy[1] + qy[2] + qy[3]) / 4;
  return true;
}

/** 当前暂存阴影的中心（屏幕坐标），供调用方做 8px 内微调 */
export function shadowCenterX(): number {
  return cxs;
}

/** 把当前暂存的阴影四边形填进 ctx（坐标仍是屏幕坐标，调用方可先自行缩放） */
export function fillShadowQuad(ctx: any, baseAlpha: number, layers: number, blob?: any): void {
  if (baseAlpha <= 0.004 || layers <= 0) return;
  ctx.fillStyle = `rgb(${SHADOW_RGB})`;

  // 外扩层：由外向内画，越靠内叠得越实，形成连续衰减而不是一条硬带
  const L = 2 + layers;
  for (let l = L; l >= 1; l -= 1) {
    const s = growS * (1 + l * 0.055);
    const a = (baseAlpha * fadeS * 0.9) / (1 + l * 0.85);
    ctx.globalAlpha = a > 0.55 ? 0.55 : a;
    traceScaled(ctx, s);
    ctx.fill();
  }

  // 接触核：几乎不放大、alpha 最高，负责 0–10px 的贴地暗带
  const coreA = baseAlpha * fadeS * 1.35;
  ctx.globalAlpha = coreA > 0.72 ? 0.72 : coreA;
  traceScaled(ctx, coreS);
  ctx.fill();

  // 柔边：低机位（俯角 8°）下地面四边形在屏幕纵向会被压到 3–5px，
  // 光靠它做不出 60px 的衰减。这里用同一投影结果的中心与宽度，
  // 叠一张预烘径向核做纵向衰减 —— 位置/宽度仍由几何算出，只是柔边换成核。
  if (blob) {
    const wpx = Math.abs(qx[2] - qx[0]) || Math.abs(qx[1] - qx[0]);
    const hpx = Math.max(30, wpx * 0.22);
    const ba = baseAlpha * fadeS * 1.15;
    ctx.globalAlpha = ba > 0.8 ? 0.8 : ba;
    ctx.drawImage(blob, cxs - wpx * 0.56, cys - hpx * 0.42, wpx * 1.12, hpx);
  }
  ctx.globalAlpha = 1;
}

function traceScaled(ctx: any, s: number): void {
  ctx.beginPath();
  for (let i = 0; i < 4; i += 1) {
    const x = cxs + (qx[i] - cxs) * s;
    const y = cys + (qy[i] - cys) * s;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

/** 把当前暂存阴影的屏幕包围盒并进 bb（留出扩散层数的余量） */
export function addShadowBounds(bb: BBox, layers: number, pad: number): void {
  const s = growS * (1 + Math.max(0, 2 + layers) * 0.055);
  for (let i = 0; i < 4; i += 1) {
    const x = cxs + (qx[i] - cxs) * s;
    const y = cys + (qy[i] - cys) * s;
    if (x - pad < bb.x0) bb.x0 = x - pad;
    if (x + pad > bb.x1) bb.x1 = x + pad;
    if (y - pad < bb.y0) bb.y0 = y - pad;
    if (y + pad > bb.y1) bb.y1 = y + pad;
  }
}
