/**
 * 地面投影：把片状物体的四个角沿主光方向投到地面 y = groundY，
 * 得到一个真实的四边形阴影（随高度、倾角、位置变化），
 * 再由调用方把这些四边形画进 1/K 分辨率的小缓冲，放大回屏时边缘自然变柔。
 *
 * 与「精灵阴影」的区别：阴影形状由几何和光照方向算出，物体倾斜时阴影会跟着变形，
 * 物体升高时阴影会变大变淡，而不是简单缩放一张椭圆贴图。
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
 */
export function projectShadowQuad(
  view: CameraView,
  li: LightRig,
  m: Mat4,
  w: number,
  h: number,
  groundY: number,
): boolean {
  const hx = w / 2;
  const hy = h / 2;
  const cs = [-hx, -hy, hx, -hy, hx, hy, -hx, hy];
  for (let i = 0; i < 4; i += 1) {
    mat4Point(m, cs[i * 2], cs[i * 2 + 1], 0, pt);
    // 沿主光方向投到地面：p' = p + L * t，t = (groundY - p.y) / L.y
    const t = (groundY - pt.y) / (li.sy || 1);
    if (!project(view, pt.x + li.sx * t, groundY, pt.z + li.sz * t, pj)) return false;
    qx[i] = pj.x;
    qy[i] = pj.y;
  }

  // 高度越高：阴影越大越淡
  const heightAbove = Math.max(0, m[7] - groundY);
  growS = 1 + heightAbove / 2600;
  fadeS = 1 / (1 + heightAbove / 1500);
  cxs = (qx[0] + qx[1] + qx[2] + qx[3]) / 4;
  cys = (qy[0] + qy[1] + qy[2] + qy[3]) / 4;
  return true;
}

/** 把当前暂存的阴影四边形填进 ctx（坐标仍是屏幕坐标，调用方可先自行缩放） */
export function fillShadowQuad(ctx: any, baseAlpha: number, layers: number): void {
  if (baseAlpha <= 0.004 || layers <= 0) return;
  for (let l = layers - 1; l >= 0; l -= 1) {
    const s = growS * (1 + l * 0.13);
    const a = (baseAlpha * fadeS * 1.5) / (1 + l * 1.7);
    ctx.globalAlpha = a > 0.5 ? 0.5 : a;
    ctx.fillStyle = '#2a1f3d';
    ctx.beginPath();
    for (let i = 0; i < 4; i += 1) {
      const x = cxs + (qx[i] - cxs) * s;
      const y = cys + (qy[i] - cys) * s;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/** 把当前暂存阴影的屏幕包围盒并进 bb（留出扩散层数的余量） */
export function addShadowBounds(bb: BBox, layers: number, pad: number): void {
  const s = growS * (1 + Math.max(0, layers - 1) * 0.13);
  for (let i = 0; i < 4; i += 1) {
    const x = cxs + (qx[i] - cxs) * s;
    const y = cys + (qy[i] - cys) * s;
    if (x - pad < bb.x0) bb.x0 = x - pad;
    if (x + pad > bb.x1) bb.x1 = x + pad;
    if (y - pad < bb.y0) bb.y0 = y - pad;
    if (y + pad > bb.y1) bb.y1 = y + pad;
  }
}

/** 接触 AO：物体「脚下」的小暗斑，贴地时更明显 */
export function drawContactAO(
  ctx: any,
  view: CameraView,
  sprite: any,
  x: number,
  y: number,
  z: number,
  radiusW: number,
  alpha: number,
): void {
  if (!sprite || alpha <= 0.004) return;
  if (!project(view, x, y, z, pj)) return;
  const s = (radiusW * view.focal) / pj.z;
  if (s < 2) return;
  const prev = ctx.globalAlpha;
  ctx.globalAlpha = prev * alpha;
  ctx.drawImage(sprite, pj.x - s / 2, pj.y - s * 0.28, s, s * 0.56);
  ctx.globalAlpha = prev;
}
