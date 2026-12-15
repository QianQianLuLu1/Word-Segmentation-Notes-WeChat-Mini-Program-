/**
 * 卡包实体渲染：真正的圆角长方体。
 *
 *   - 前脸：贴 packMaterial 烘焙的印刷面，按撕口线拆成上（封口条）/ 下（包体）两片；
 *   - 倒角：前 / 后各一圈斜切环，法线是「轮廓外法线 + ±z」的混合，单独受光；
 *   - 侧壁：沿轮廓一圈，按法线分组着色，投出体积感；
 *   - 内腔：撕开后露出的暗部，压在前脸后面；
 *   - 撕口：上半片绕封口线做 3D 翻转 + 位移，撕裂截面的纸口用薄条几何表现。
 *
 * 所有屏幕坐标都是「设计坐标」，投影在 camera.ts。
 */
import type { Mat4 } from './math3d';
import { mat4, mat4Multiply, mat4FromEuler, mat4Point, mat4Dir } from './math3d';
import type { CameraView } from './camera';
import { project, depthOf } from './camera';
import type { LightRig, Palette } from './light';
import { shadeFace, createShade, paletteColor } from './light';
import type { PackShape, Poly } from './geometry';
import { buildPackShape, clipHalfPlaneX, offsetPoly } from './geometry';
import type { ShadeOut } from './light';
import { drawPlanarTexture, traceLocalPoly } from './texture';

export interface PackRender {
  shape: PackShape;
  segs: number;
  t: number;
  bevel: number;
  rings: Float32Array;
  ringOk: boolean[];
  wallN: Float32Array;
  bevFn: Float32Array;
  bevBn: Float32Array;
  mFront: Mat4;
  mFlap: Mat4;
  mBase: Mat4;
  tmpA: Mat4;
  tmpB: Mat4;
  lipX: Float32Array;
  lipY: Float32Array;
  innerPoly: Poly;
  edgePal: Palette;
  shade: ShadeOut;
  nrm: { x: number; y: number; z: number };
  pt: { x: number; y: number; z: number };
  pr: { x: number; y: number; z: number };
}

const RING_FRONT = 0;
const RING_BEVEL_F = 1;
const RING_WALL_F = 2;
const RING_WALL_B = 3;
const RING_BEVEL_B = 4;
const RING_INNER = 5;
const RINGS = 6;
/** 撕口纸口厚度（设计像素） */
const LIP = 2.8;
const TEETH = 32;

export function createPackRender(segments: number, bevel: number, thickness: number, edgePal: Palette): PackRender {
  const shape = buildPackShape(segments, bevel);
  const n = shape.outline.length / 2;
  const wallN = new Float32Array(n * 3);
  const bevFn = new Float32Array(n * 3);
  const bevBn = new Float32Array(n * 3);
  for (let i = 0; i < n; i += 1) {
    const j = (i + 1) % n;
    const ax = shape.outline[i * 2];
    const ay = shape.outline[i * 2 + 1];
    const bx = shape.outline[j * 2];
    const by = shape.outline[j * 2 + 1];
    // 轮廓为 CCW（y 向上），外法线 = (-ey, ex)
    const nx = -(by - ay);
    const ny = bx - ax;
    const l = Math.sqrt(nx * nx + ny * ny) || 1;
    wallN[i * 3] = nx / l;
    wallN[i * 3 + 1] = ny / l;
    wallN[i * 3 + 2] = 0;

    let fx = (nx / l) * 0.72;
    let fy = (ny / l) * 0.72;
    let fz = 0.7;
    let fl = Math.sqrt(fx * fx + fy * fy + fz * fz) || 1;
    bevFn[i * 3] = fx / fl;
    bevFn[i * 3 + 1] = fy / fl;
    bevFn[i * 3 + 2] = fz / fl;
    fz = -0.7;
    fl = Math.sqrt(fx * fx + fy * fy + fz * fz) || 1;
    bevBn[i * 3] = fx / fl;
    bevBn[i * 3 + 1] = fy / fl;
    bevBn[i * 3 + 2] = fz / fl;
  }

  const lipX = new Float32Array(TEETH + 1);
  const lipY = new Float32Array(TEETH + 1);
  for (let i = 0; i <= TEETH; i += 1) {
    const u = i / TEETH;
    lipX[i] = -shape.w / 2 + u * shape.w;
    lipY[i] = shape.tearY + shape.jag[Math.round(u * 64)];
  }

  return {
    shape,
    segs: n,
    t: thickness,
    bevel,
    rings: new Float32Array(RINGS * n * 2),
    ringOk: [true, true, true, true, true, true],
    wallN,
    bevFn,
    bevBn,
    mFront: mat4(),
    mFlap: mat4(),
    mBase: mat4(),
    tmpA: mat4(),
    tmpB: mat4(),
    lipX,
    lipY,
    innerPoly: offsetPoly(shape.inset, 12),
    edgePal,
    shade: createShade(),
    nrm: { x: 0, y: 0, z: 0 },
    pt: { x: 0, y: 0, z: 0 },
    pr: { x: 0, y: 0, z: 0 },
  };
}

function projectRing(rd: PackRender, k: number, m: Mat4, view: CameraView, poly: Poly, z: number): boolean {
  const n = poly.length / 2;
  const base = k * rd.segs * 2;
  for (let i = 0; i < n; i += 1) {
    mat4Point(m, poly[i * 2], poly[i * 2 + 1], z, rd.pt);
    if (!project(view, rd.pt.x, rd.pt.y, rd.pt.z, rd.pr)) {
      rd.ringOk[k] = false;
      return false;
    }
    rd.rings[base + i * 2] = rd.pr.x;
    rd.rings[base + i * 2 + 1] = rd.pr.y;
  }
  rd.ringOk[k] = true;
  return true;
}

function ringPath(ctx: any, rd: PackRender, k: number, i0: number, i1: number, reverse: boolean): void {
  const base = k * rd.segs * 2;
  const cnt = i1 - i0 + 1;
  for (let c = 0; c < cnt; c += 1) {
    const i = reverse ? i1 - c : i0 + c;
    const x = rd.rings[base + i * 2];
    const y = rd.rings[base + i * 2 + 1];
    if (c === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
}

function tintPoly(ctx: any, poly: Poly, m: Mat4, view: CameraView, color: string, alpha: number): void {
  if (!traceLocalPoly(ctx, poly, m, view)) return;
  ctx.save();
  try {
    ctx.globalCompositeOperation = 'multiply';
  } catch (e) {
    ctx.globalCompositeOperation = 'source-over';
  }
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

export interface PackDrawOpts {
  tex: any;
  /** 撕开进度 0-1（从右往左） */
  tearP: number;
  /** 封口条翻转进度 0-1 */
  peelP: number;
  alpha: number;
  maxN: number;
  groups: number;
  /** 是否画内腔与撕裂截面（T3 关闭） */
  cavity: boolean;
  tiltY: number;
  tiltX: number;
  dx: number;
  dy: number;
  dz: number;
  /** 统一缩放（片尾 3D 定格卡包用；主演出保持 1） */
  scale?: number;
}

/** 画卡包，返回包心的相机深度（供深度排序） */
export function drawPack3D(ctx: any, view: CameraView, li: LightRig, rd: PackRender, opts: PackDrawOpts): number {
  const sc = opts.scale === undefined ? 1 : opts.scale;
  mat4FromEuler(rd.mBase, opts.dx, opts.dy, opts.dz, 0, opts.tiltY, opts.tiltX, sc, sc, sc);
  const m = rd.mBase;
  const hz = rd.t / 2;
  const shape = rd.shape;
  const alpha = opts.alpha;
  if (alpha <= 0.004) return 0;

  mat4FromEuler(rd.mFront, 0, 0, hz, 0, 0, 0, 1, 1, 1);
  mat4Multiply(rd.mFront, m, rd.mFront);

  projectRing(rd, RING_FRONT, m, view, shape.outline, hz);
  projectRing(rd, RING_BEVEL_F, m, view, shape.inset, hz - rd.bevel * 0.35);
  projectRing(rd, RING_WALL_F, m, view, shape.outline, hz - rd.bevel);
  projectRing(rd, RING_WALL_B, m, view, shape.outline, -hz + rd.bevel);
  projectRing(rd, RING_BEVEL_B, m, view, shape.inset, -hz + rd.bevel * 0.35);
  projectRing(rd, RING_INNER, m, view, shape.inset, hz - rd.bevel - 6);

  // 1) 内腔：撕开后露出的暗部
  if (opts.cavity && opts.tearP > 0.01 && rd.ringOk[RING_INNER]) {
    ctx.save();
    ctx.beginPath();
    ringPath(ctx, rd, RING_INNER, 0, rd.segs - 1, false);
    ctx.closePath();
    ctx.globalAlpha = alpha * Math.min(1, opts.tearP * 3);
    ctx.fillStyle = 'rgba(22,24,52,0.88)';
    ctx.fill();
    ctx.restore();
  }

  // 2) 侧壁与前后倒角：按法线分组，一组一次填充
  const groups = Math.max(2, Math.min(12, opts.groups));
  const step = Math.ceil(rd.segs / groups);
  drawBand(ctx, rd, view, li, m, RING_WALL_F, RING_WALL_B, rd.wallN, step, groups, alpha);
  drawBand(ctx, rd, view, li, m, RING_BEVEL_F, RING_WALL_F, rd.bevFn, step, groups, alpha);
  drawBand(ctx, rd, view, li, m, RING_WALL_B, RING_BEVEL_B, rd.bevBn, step, groups, alpha);

  // 前脸：下半片（包体）
  // 注意 y 轴方向：局部坐标 y 向上，纹理像素 y 向下，所以平面下沿对应纹理顶边
  const cutX = -shape.w / 2 + shape.w * (1 - opts.tearP);
  const ax = -shape.w / 2;
  const ay = shape.h / 2;
  const bx = shape.w / 2;
  const by = -shape.h / 2;
  const tw = opts.tex ? opts.tex.width : 0;
  const th = opts.tex ? opts.tex.height : 0;

  if (opts.tex) {
    drawPlanarTexture(ctx, opts.tex, ax, ay, bx, by, 0, 0, tw, th, shape.lower, rd.mFront, view, opts.maxN, alpha);
  } else {
    ctx.save();
    traceLocalPoly(ctx, shape.lower, rd.mFront, view);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#2b3ae0';
    ctx.fill();
    ctx.restore();
  }

  // 前脸受光：正面法线 (0,0,1) 的 Lambert，随包体倾角变化。
  // 只在最后对整张轮廓乘算一次，避免上/下两片各叠一层（面积翻倍且接缝会重）。
  mat4Dir(m, 0, 0, 1, rd.nrm);
  shadeFace(li, view, rd.nrm.x, rd.nrm.y, rd.nrm.z, m[3], m[7], m[10] + hz, rd.shade);

  // 4) 上半片未撕开的部分：仍贴着包体前脸
  let flapDepth = 0;
  if (opts.tex && opts.tearP > 0.001) {
    const left = clipHalfPlaneX(shape.upper, cutX, false);
    if (left.length >= 6) {
      drawPlanarTexture(ctx, opts.tex, ax, ay, bx, by, 0, 0, tw, th, left, rd.mFront, view, opts.maxN, alpha);
    }
  } else if (opts.tex) {
    drawPlanarTexture(ctx, opts.tex, ax, ay, bx, by, 0, 0, tw, th, shape.upper, rd.mFront, view, opts.maxN, alpha);
  }

  // 5) 撕开的上半片：绕封口线做 3D 翻转 + 位移
  if (opts.tex && opts.tearP > 0.001) {
    const flap = clipHalfPlaneX(shape.upper, cutX, true);
    if (flap.length >= 6) {
      const angle = -opts.peelP * 1.62;
      const pivY = shape.tearY;
      // 绕 (0, tearY, hz) 旋转，再抬起
      mat4FromEuler(rd.tmpA, 0, pivY, hz, 0, 0, angle, 1, 1, 1);
      mat4FromEuler(rd.tmpB, opts.tearP * 30, -pivY - opts.peelP * 54, opts.peelP * 40, 0, 0, 0, 1, 1, 1);
      mat4Multiply(rd.mFlap, rd.tmpA, rd.tmpB);
      mat4Multiply(rd.mFlap, m, rd.mFlap);

      drawPlanarTexture(
        ctx,
        opts.tex,
        ax,
        ay,
        bx,
        by,
        0,
        0,
        tw,
        th,
        flap,
        rd.mFlap,
        view,
        opts.maxN,
        alpha * (1 - opts.peelP * 0.2),
      );
      tintPoly(ctx, flap, rd.mFlap, view, paletteColor(rd.edgePal, rd.shade.lum * 1.04, rd.shade.tint), alpha * 0.32);

      // 撕裂截面的纸口（只画被撕开的这一段，用 flap 的裁剪兜住）
      if (opts.cavity) {
        ctx.save();
        if (traceLocalPoly(ctx, flap, rd.mFlap, view)) {
          ctx.clip();
          drawLip(ctx, rd, view, hz, alpha);
        }
        ctx.restore();
      }
      flapDepth = depthOf(view, rd.mFlap[3], rd.mFlap[7], rd.mFlap[10]);
    }
  }

  if (opts.tearP <= 0.001) {
    tintPoly(ctx, shape.outline, rd.mFront, view, paletteColor(rd.edgePal, rd.shade.lum, rd.shade.tint), alpha * 0.3);
  } else {
    tintPoly(ctx, shape.lower, rd.mFront, view, paletteColor(rd.edgePal, rd.shade.lum, rd.shade.tint), alpha * 0.3);
  }
  void flapDepth;
  return depthOf(view, m[3], m[7], m[10]);
}

/** 撕口截面的薄条：沿锯齿线、z 从 hz 到 hz-LIP，用两张三线表拼成带 */
function drawLip(ctx: any, rd: PackRender, view: CameraView, hz: number, alpha: number): void {
  const n = rd.lipX.length;
  ctx.globalAlpha = alpha;
  ctx.fillStyle = '#eef2fb';
  ctx.beginPath();
  let ok = true;
  for (let i = 0; i < n && ok; i += 1) {
    mat4Point(rd.mFlap, rd.lipX[i], rd.lipY[i], hz, rd.pt);
    if (!project(view, rd.pt.x, rd.pt.y, rd.pt.z, rd.pr)) {
      ok = false;
      break;
    }
    if (i === 0) ctx.moveTo(rd.pr.x, rd.pr.y);
    else ctx.lineTo(rd.pr.x, rd.pr.y);
  }
  for (let i = n - 1; i >= 0 && ok; i -= 1) {
    mat4Point(rd.mFlap, rd.lipX[i], rd.lipY[i], hz - LIP, rd.pt);
    if (!project(view, rd.pt.x, rd.pt.y, rd.pt.z, rd.pr)) {
      ok = false;
      break;
    }
    ctx.lineTo(rd.pr.x, rd.pr.y);
  }
  if (!ok) {
    ctx.globalAlpha = 1;
    return;
  }
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;
}

/** 一组侧壁 / 倒角：同法线族一次填充 */
function drawBand(
  ctx: any,
  rd: PackRender,
  view: CameraView,
  li: LightRig,
  m: Mat4,
  ringA: number,
  ringB: number,
  normals: Float32Array,
  step: number,
  groups: number,
  alpha: number,
): void {
  if (!rd.ringOk[ringA] || !rd.ringOk[ringB]) return;
  const n = rd.segs;
  for (let g = 0; g < groups; g += 1) {
    const i0 = g * step;
    if (i0 >= n) break;
    const i1 = Math.min(n - 1, i0 + step - 1);
    const cnt = i1 - i0 + 1;
    let sx = 0;
    let sy = 0;
    let sz = 0;
    for (let i = i0; i <= i1; i += 1) {
      sx += normals[i * 3];
      sy += normals[i * 3 + 1];
      sz += normals[i * 3 + 2];
    }
    mat4Dir(m, sx / cnt, sy / cnt, sz / cnt, rd.nrm);
    const nl = Math.sqrt(rd.nrm.x * rd.nrm.x + rd.nrm.y * rd.nrm.y + rd.nrm.z * rd.nrm.z) || 1;
    const mid = (i0 + i1) >> 1;
    const p3 = rd.pt;
    mat4Point(m, rd.shape.outline[mid * 2], rd.shape.outline[mid * 2 + 1], 0, p3);
    shadeFace(li, view, rd.nrm.x / nl, rd.nrm.y / nl, rd.nrm.z / nl, p3.x, p3.y, p3.z, rd.shade);

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ringPath(ctx, rd, ringA, i0, i1, false);
    ringPath(ctx, rd, ringB, i1, i0, true);
    ctx.closePath();
    ctx.fillStyle = paletteColor(rd.edgePal, rd.shade.lum, rd.shade.tint);
    ctx.fill();
    ctx.restore();
  }
}
