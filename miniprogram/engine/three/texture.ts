/**
 * 纹理平面光栅化：把一个平面矩形纹理画到任意 3D 变换后的四边形上。
 *
 * Canvas 2D 只有仿射变换（6 参数），画不出真正的透视映射，
 * 所以这里把平面按「透视误差」自适应切成 nu × nv 个格子：
 * 每个格子用自己的 4 个投影角点做仿射 + 裁剪，格内误差随 1/n² 下降。
 * 正对相机时（误差≈0）只画 1 张图，边缘朝向相机时自动加密。
 *
 * 全程零分配：投影结果写进模块级 Float32Array 暂存。
 */
import type { Mat4 } from './math3d';
import { mat4Point } from './math3d';
import type { CameraView } from './camera';
import { project } from './camera';
import type { Poly } from './geometry';

const MAXN = 10;
const GW = MAXN + 1;
const gx = new Float32Array(GW * GW);
const gy = new Float32Array(GW * GW);
const gw = new Float32Array(GW * GW);

const polySX = new Float32Array(192);
const polySY = new Float32Array(192);

const pA = { x: 0, y: 0, z: 0 };
const pB = { x: 0, y: 0, z: 0 };
/** 世界坐标专用暂存：不能和 pA/pB 共用，否则 out 恰好是 pA 时会被下一次调用覆盖 */
const pW = { x: 0, y: 0, z: 0 };

function projectLocal(m: Mat4, lx: number, ly: number, view: CameraView, out: { x: number; y: number; z: number }): boolean {
  mat4Point(m, lx, ly, 0, pW);
  return project(view, pW.x, pW.y, pW.z, out);
}

/**
 * 把 tex 的 (tx0,ty0)-(tx1,ty1) 像素区域贴到局部平面 (ax0,ay0)-(ax1,ay1) 上，
 * 经过 m 变换后用透视相机投影；clip 为局部坐标的裁剪多边形（null 表示不裁）。
 * 返回实际绘制的格子数（供性能报告/测试观察）。
 */
export function drawPlanarTexture(
  ctx: any,
  tex: any,
  ax0: number,
  ay0: number,
  ax1: number,
  ay1: number,
  tx0: number,
  ty0: number,
  tx1: number,
  ty1: number,
  clip: Poly | null,
  m: Mat4,
  view: CameraView,
  maxN: number,
  alpha: number,
): number {
  if (!tex || !(tex.width > 0) || alpha <= 0.004) return 0;

  // 四角投影：任何一个角在相机背后就整体跳过（演出里不会出现，安全网）
  if (!projectLocal(m, ax0, ay0, view, pA) || !projectLocal(m, ax1, ay1, view, pB)) return 0;
  const x00 = pA.x;
  const y00 = pA.y;
  const x11 = pB.x;
  const y11 = pB.y;
  if (!projectLocal(m, ax1, ay0, view, pA) || !projectLocal(m, ax0, ay1, view, pB)) return 0;
  const x10 = pA.x;
  const y10 = pA.y;
  const x01 = pB.x;
  const y01 = pB.y;

  const wTop = Math.hypot(x10 - x00, y10 - y00);
  const wBot = Math.hypot(x11 - x01, y11 - y01);
  const hL = Math.hypot(x01 - x00, y01 - y00);
  const hR = Math.hypot(x11 - x10, y11 - y10);
  const cap = maxN < 1 ? 1 : maxN > MAXN ? MAXN : maxN;

  // 细分密度按「上/下边或左/右边在屏幕上的长度差」估算：
  // 仿射近似在一格内的误差 ≈ 长度差 / 格数，因此按 22px 一档切格即可把误差压到 1px 级；
  // 只按比例（ratio）切会在卡片接近侧视时把 64 格全开，纯属浪费（此时屏幕面积很小）。
  const dw = Math.abs(wTop - wBot);
  const dh = Math.abs(hL - hR);
  let nu = dw < 9 ? 1 : Math.ceil(dw / 36);
  let nv = dh < 9 ? 1 : Math.ceil(dh / 36);
  if (nu > cap) nu = cap;
  if (nv > cap) nv = cap;
  const area = Math.abs((x10 - x00) * (y01 - y00) - (x01 - x00) * (y10 - y00));
  if (area < 5200 || wTop < 4 || hL < 4) {
    // 屏幕面积很小的远景点：不再细分，省掉裁剪开销
    nu = 1;
    nv = 1;
  }

  // 屏幕面积上限（第 4 批）：细分的目的是把仿射误差压到 1px，
  // 但当整片在屏幕上只占几万像素时（典型：翻转到 90° 的封口条被压成一条窄边），
  // 每格不足 1px 的误差本来就看不出来。
  // 旧规则只看边长差，会给这种窄条切到 6×4=24 格、再拆成 48 个带裁剪的 drawImage，
  // 单帧 18.7ms 换 0 视觉收益（离屏实测）；这里按面积给格数封顶。
  const areaCells = Math.max(1, Math.min(cap * cap, Math.ceil(area / 22000)));
  while (nu * nv > areaCells) {
    if (nu >= nv && nu > 1) nu -= 1;
    else if (nv > 1) nv -= 1;
    else break;
  }

  // 局部网格 → 屏幕
  const du = 1 / nu;
  const dv = 1 / nv;
  const sx0 = ax0;
  const sy0 = ay0;
  const dx = ax1 - ax0;
  const dy = ay1 - ay0;
  for (let j = 0; j <= nv; j += 1) {
    for (let i = 0; i <= nu; i += 1) {
      if (!projectLocal(m, sx0 + dx * i * du, sy0 + dy * j * dv, view, pB)) return 0;
      const k = j * GW + i;
      gx[k] = pB.x;
      gy[k] = pB.y;
      gw[k] = pB.z;
    }
  }

  // 裁剪多边形（局部 → 屏幕）
  let clipN = 0;
  let bx0 = Math.min(x00, x10, x11, x01);
  let bx1 = Math.max(x00, x10, x11, x01);
  let by0 = Math.min(y00, y10, y11, y01);
  let by1 = Math.max(y00, y10, y11, y01);
  if (clip && clip.length >= 6) {
    clipN = Math.min(clip.length / 2, polySX.length);
    for (let i = 0; i < clipN; i += 1) {
      if (!projectLocal(m, clip[i * 2], clip[i * 2 + 1], view, pB)) return 0;
      polySX[i] = pB.x;
      polySY[i] = pB.y;
      if (pB.x < bx0) bx0 = pB.x;
      if (pB.x > bx1) bx1 = pB.x;
      if (pB.y < by0) by0 = pB.y;
      if (pB.y > by1) by1 = pB.y;
    }
  }

  const prevAlpha = ctx.globalAlpha;
  ctx.save();
  ctx.globalAlpha = prevAlpha * alpha;

  if (clipN >= 3) {
    ctx.beginPath();
    ctx.moveTo(polySX[0], polySY[0]);
    for (let i = 1; i < clipN; i += 1) ctx.lineTo(polySX[i], polySY[i]);
    ctx.closePath();
    ctx.clip();
  }

  let cells = 0;
  const tw = tex.width;
  const th = tex.height;
  const tu = (tx1 - tx0) / nu;
  const tv = (ty1 - ty0) / nv;
  // 只有一格时不需要逐格裁剪：四角就是真实投影角点，直接一次仿射铺满，
  // 靠外层 clip（若有）收边。省掉的是一次 40+ 点路径的 AA 裁剪。
  const single = nu === 1 && nv === 1;

  for (let j = 0; j < nv; j += 1) {
    for (let i = 0; i < nu; i += 1) {
      const k = j * GW + i;
      const k1 = k + 1;
      const k2 = k + GW;
      const k3 = k2 + 1;
      const ax = gx[k];
      const ay = gy[k];
      const bx = gx[k1];
      const by = gy[k1];
      const cx = gx[k3];
      const cy = gy[k3];
      const ddx = gx[k2];
      const ddy = gy[k2];

      // 屏幕包围盒剔除：格子完全在裁剪区外就不画（撕口后大片区域会被剔除）
      const cbx0 = Math.min(ax, bx, cx, ddx);
      const cbx1 = Math.max(ax, bx, cx, ddx);
      const cby0 = Math.min(ay, by, cy, ddy);
      const cby1 = Math.max(ay, by, cy, ddy);
      if (cbx1 < bx0 || cbx0 > bx1 || cby1 < by0 || cby0 > by1) continue;
      if (cbx1 - cbx0 < 0.5 || cby1 - cby0 < 0.5) continue;

      // 源矩形（纹理像素）
      const sx = tx0 + tu * i;
      const sy = ty0 + tv * j;

      // 格子接近平行四边形（第 4 角与平行四边形式子的偏差 < 0.8px）时只画 1 次：
      // 这种格子上 3 点仿射已经精确，拆三角形纯属浪费。
      // 偏差大的格子（强透视区）才拆成两个三角形，各自用 3 个角点解仿射，
      // 否则第 4 个角点会外推，相邻格在公共边上对不齐 —— 卡牌金边会出现 3–4px 台阶。
      const devX = ax + cx - bx - ddx;
      const devY = ay + cy - by - ddy;
      if (devX * devX + devY * devY <= 0.64) {
        drawQuad(ctx, tex, sx, sy, tu, tv, ax, ay, bx, by, ddx, ddy, !single);
      } else {
        drawTri(ctx, tex, sx, sy, tu, tv, 0, 0, 1, 0, 0, 1, ax, ay, bx, by, ddx, ddy);
        drawTri(ctx, tex, sx, sy, tu, tv, 1, 0, 1, 1, 0, 1, bx, by, cx, cy, ddx, ddy);
      }
      cells += 1;
    }
  }

  ctx.restore();
  if ((globalThis as any).__TEXLOG__) (globalThis as any).__TEXLOG__.push({ tex: tex.width + 'x' + tex.height, nu, nv, cells, area: Math.round(area), dev: Math.round(Math.hypot(x10 + x01 - x11 - x00, y10 + y01 - y11 - y00)), wTop: Math.round(wTop), wBot: Math.round(wBot), hL: Math.round(hL), hR: Math.round(hR) });
  return cells;
}

/**
 * 把纹理格的一个三角形贴到屏幕三角形上。
 * c/r 是三角形三个角在格子内的归一化位置（0 或 1），由此反解唯一仿射。
 */
const GROW_OUT = 0.6;
function grow(x: number, y: number, mx: number, my: number): number[] {
  const dx = x - mx;
  const dy = y - my;
  const l = Math.sqrt(dx * dx + dy * dy) || 1;
  return [x + (dx / l) * GROW_OUT, y + (dy / l) * GROW_OUT];
}

/** 近平行四边形格子：一次仿射 + 一次 drawImage（第 4 点偏差已被上层限制在 0.8px 内） */
function drawQuad(
  ctx: any,
  tex: any,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x3: number,
  y3: number,
  doClip: boolean,
): void {
  const a = (x1 - x0) / sw;
  const b = (y1 - y0) / sw;
  const c = (x3 - x0) / sh;
  const d = (y3 - y0) / sh;
  const e = x0 - a * sx - c * sy;
  const f = y0 - b * sx - d * sy;

  if (!doClip) {
    // 单格：不裁剪、不外扩源矩形，四角已是精确投影点，边缘由外层 clip / 卡缘补画
    ctx.save();
    ctx.transform(a, b, c, d, e, f);
    ctx.drawImage(tex, sx, sy, sw, sh, sx, sy, sw, sh);
    ctx.restore();
    return;
  }

  const x2 = x1 + x3 - x0;
  const y2 = y1 + y3 - y0;
  const mx = (x1 + x3) / 2;
  const my = (y1 + y3) / 2;
  const g0 = grow(x0, y0, mx, my);
  const g1 = grow(x1, y1, mx, my);
  const g2 = grow(x2, y2, mx, my);
  const g3 = grow(x3, y3, mx, my);

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(g0[0], g0[1]);
  ctx.lineTo(g1[0], g1[1]);
  ctx.lineTo(g2[0], g2[1]);
  ctx.lineTo(g3[0], g3[1]);
  ctx.closePath();
  ctx.clip();
  ctx.transform(a, b, c, d, e, f);
  const pad = 0.5;
  ctx.drawImage(tex, sx - pad, sy - pad, sw + pad * 2, sh + pad * 2, sx - pad, sy - pad, sw + pad * 2, sh + pad * 2);
  ctx.restore();
}

function drawTri(
  ctx: any,
  tex: any,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  c0: number,
  r0: number,
  c1: number,
  r1: number,
  c2: number,
  r2: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): void {
  const t0x = sx + c0 * sw;
  const t0y = sy + r0 * sh;
  const u1 = (c1 - c0) * sw;
  const v1 = (r1 - r0) * sh;
  const u2 = (c2 - c0) * sw;
  const v2 = (r2 - r0) * sh;
  const D = u1 * v2 - u2 * v1;
  if (Math.abs(D) < 1e-9) return;
  const dx1 = x1 - x0;
  const dy1 = y1 - y0;
  const dx2 = x2 - x0;
  const dy2 = y2 - y0;
  const a = (dx1 * v2 - dx2 * v1) / D;
  const c = (dx2 * u1 - dx1 * u2) / D;
  const b = (dy1 * v2 - dy2 * v1) / D;
  const d = (dy2 * u1 - dy1 * u2) / D;
  const e = x0 - a * t0x - c * t0y;
  const f = y0 - b * t0x - d * t0y;

  // 三角形向外撑 0.6px：相邻三角形的抗锯齿边重叠后不会在公共对角线上留亮缝
  const mx = (x0 + x1 + x2) / 3;
  const my = (y0 + y1 + y2) / 3;
  const g0 = grow(x0, y0, mx, my);
  const g1 = grow(x1, y1, mx, my);
  const g2 = grow(x2, y2, mx, my);

  const pad = 0.5;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(g0[0], g0[1]);
  ctx.lineTo(g1[0], g1[1]);
  ctx.lineTo(g2[0], g2[1]);
  ctx.closePath();
  ctx.clip();
  ctx.transform(a, b, c, d, e, f);
  // 源矩形外扩 0.5px：三角形内部填充不会露缝，边界由 clip 精确控制
  ctx.drawImage(tex, sx - pad, sy - pad, sw + pad * 2, sh + pad * 2, sx - pad, sy - pad, sw + pad * 2, sh + pad * 2);
  ctx.restore();
}

/** 把局部多边形投影成当前路径（不填充），供调用方做渐变 / 裁剪 */
export function traceLocalPoly(ctx: any, poly: Poly, m: Mat4, view: CameraView): boolean {
  const n = Math.min(poly.length / 2, polySX.length);
  if (n < 3) return false;
  for (let i = 0; i < n; i += 1) {
    if (!projectLocal(m, poly[i * 2], poly[i * 2 + 1], view, pB)) return false;
    polySX[i] = pB.x;
    polySY[i] = pB.y;
  }
  ctx.beginPath();
  ctx.moveTo(polySX[0], polySY[0]);
  for (let i = 1; i < n; i += 1) ctx.lineTo(polySX[i], polySY[i]);
  ctx.closePath();
  return true;
}

/** 把局部多边形投影后用纯色填充（厚度边、倒角环、阴影、割口都能用） */
export function fillLocalPoly(ctx: any, poly: Poly, m: Mat4, view: CameraView, color: string, alpha: number): boolean {
  if (!traceLocalPoly(ctx, poly, m, view)) return false;
  const prev = ctx.globalAlpha;
  ctx.globalAlpha = prev * alpha;
  ctx.fillStyle = color;
  ctx.fill();
  ctx.globalAlpha = prev;
  return true;
}

/** 3D 多边形（局部 xyz 三元组）投影后填充：卡牌厚度边、倒角环用它 */
export function fillPoly3D(
  ctx: any,
  pts: number[],
  count: number,
  m: Mat4,
  view: CameraView,
  color: string,
  alpha: number,
): boolean {
  if (count < 3) return false;
  const prev = ctx.globalAlpha;
  ctx.globalAlpha = prev * alpha;
  ctx.beginPath();
  for (let i = 0; i < count; i += 1) {
    mat4Point(m, pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2], pA);
    if (!project(view, pA.x, pA.y, pA.z, pB)) {
      ctx.globalAlpha = prev;
      return false;
    }
    if (i === 0) ctx.moveTo(pB.x, pB.y);
    else ctx.lineTo(pB.x, pB.y);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.globalAlpha = prev;
  return true;
}
