/**
 * 卡牌薄板渲染：正面 / 背面贴整张卡面纹理，四条厚度边按法线单独着色。
 *
 * 背面不是「翻过来的镜像图」：卡牌绕 y 转 180° 后，背面在局部 +x 方向变到世界 -x，
 * 所以背面平面的 x 轴要反向传进去，贴图才会正着读。
 */
import type { Mat4 } from './math3d';
import { mat4, mat4Multiply, mat4Point, mat4Dir } from './math3d';
import type { CameraView } from './camera';
import { project, depthOf } from './camera';
import type { LightRig, Palette, ShadeOut } from './light';
import { shadeFace, createShade, paletteColor, textureTint } from './light';
import { drawPlanarTexture, fillPoly3D } from './texture';
import type { SlabFace } from './geometry';
import { buildCardSlab, FACE_FRONT, FACE_BACK } from './geometry';

export interface CardRender {
  faces: SlabFace[];
  w: number;
  h: number;
  t: number;
  mFront: Mat4;
  mBack: Mat4;
  shade: ShadeOut;
  nrm: { x: number; y: number; z: number };
  ctr: { x: number; y: number; z: number };
  proj: { x: number; y: number; z: number };
  quad: number[];
}

export function createCardRender(w: number, h: number, t: number): CardRender {
  return {
    faces: buildCardSlab(w, h, t),
    w,
    h,
    t,
    mFront: mat4(),
    mBack: mat4(),
    shade: createShade(),
    nrm: { x: 0, y: 0, z: 0 },
    ctr: { x: 0, y: 0, z: 0 },
    proj: { x: 0, y: 0, z: 0 },
    quad: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

/** 投影用暂存：避免每帧新建对象 */
const SP = { x: 0, y: 0, z: 0 };
const SS = { x: 0, y: 0, z: 0 };

export interface CardDrawOpts {
  faceTex: any;
  backTex: any;
  edgePal: Palette;
  maxN: number;
  alpha: number;
}

/**
 * 画一张卡：m 为卡牌局部 → 世界的完整变换。
 * 返回卡牌中心的相机深度（供深度排序）。
 */
export function drawCardSlab(
  ctx: any,
  view: CameraView,
  li: LightRig,
  cr: CardRender,
  m: Mat4,
  opts: CardDrawOpts,
): number {
  const hz = cr.t / 2;
  // 正/背面矩阵：把 z 偏移吃进矩阵，纹理平面仍按 z=0 处理
  mat4Multiply(cr.mFront, m, mat4FromT(0, 0, hz));
  mat4Multiply(cr.mBack, m, mat4FromT(0, 0, -hz));

  const alpha = opts.alpha;
  if (alpha <= 0.004) return 0;

  let centerDepth = depthOf(view, m[3], m[7], m[11]);
  if (centerDepth < view.near) return 0;

  const ex = view.ex;
  const ey = view.ey;
  const ez = view.ez;

  // 先画厚度边（它们在正/背面之间，先画能让卡面压住接缝）
  for (let i = 2; i < 6; i += 1) {
    const f = cr.faces[i];
    mat4Dir(m, f.nx, f.ny, f.nz, cr.nrm);
    const cx = (f.v[0] + f.v[3] + f.v[6] + f.v[9]) / 4;
    const cy = (f.v[1] + f.v[4] + f.v[7] + f.v[10]) / 4;
    const cz = (f.v[2] + f.v[5] + f.v[8] + f.v[11]) / 4;
    mat4Point(m, cx, cy, cz, cr.ctr);
    const vx = ex - cr.ctr.x;
    const vy = ey - cr.ctr.y;
    const vz = ez - cr.ctr.z;
    if (cr.nrm.x * vx + cr.nrm.y * vy + cr.nrm.z * vz <= 0) continue;
    shadeFace(li, view, cr.nrm.x, cr.nrm.y, cr.nrm.z, cr.ctr.x, cr.ctr.y, cr.ctr.z, cr.shade);
    const col = paletteColor(opts.edgePal, cr.shade.lum, cr.shade.tint);
    fillPoly3D(ctx, f.v, 4, m, view, col, alpha);
  }

  // 正面 / 背面
  drawSlabFace(ctx, view, li, cr, m, cr.faces[FACE_FRONT], cr.mFront, opts, alpha, false);
  drawSlabFace(ctx, view, li, cr, m, cr.faces[FACE_BACK], cr.mBack, opts, alpha, true);

  return centerDepth;
}

function drawSlabFace(
  ctx: any,
  view: CameraView,
  li: LightRig,
  cr: CardRender,
  m: Mat4,
  f: SlabFace,
  fm: Mat4,
  opts: CardDrawOpts,
  alpha: number,
  isBack: boolean,
): void {
  mat4Dir(m, f.nx, f.ny, f.nz, cr.nrm);
  const cx = fm[3];
  const cy = fm[7];
  const cz = fm[10];
  const vx = view.ex - cx;
  const vy = view.ey - cy;
  const vz = view.ez - cz;
  if (cr.nrm.x * vx + cr.nrm.y * vy + cr.nrm.z * vz <= 0) return;

  shadeFace(li, view, cr.nrm.x, cr.nrm.y, cr.nrm.z, cx, cy, cz, cr.shade);

  const tex = isBack ? opts.backTex : opts.faceTex;
  const hx = cr.w / 2;
  const hy = cr.h / 2;
  // 背面：x 轴反向（180° 翻转后仍能正读）；y 轴同样要反向：
  // 局部 y 向上、纹理 y 向下，所以平面「上沿」对应纹理顶边。
  const ax0 = isBack ? hx : -hx;
  const ax1 = isBack ? -hx : hx;
  if (tex) {
    drawPlanarTexture(
      ctx,
      tex,
      ax0,
      hy,
      ax1,
      -hy,
      0,
      0,
      tex.width,
      tex.height,
      null,
      fm,
      view,
      opts.maxN,
      alpha,
    );
  }

  // 光照：不足处压暗（multiply 不可用时退化成正片叠暗色），高光处提亮
  const lum = cr.shade.lum;
  const tint = cr.shade.tint;
  const quad = cr.quad;
  quad[0] = ax0;
  quad[1] = -hy;
  quad[2] = ax0;
  quad[3] = hy;
  quad[4] = ax1;
  quad[5] = hy;
  quad[6] = ax1;
  quad[7] = -hy;

  // 光照叠加必须裁在卡片的圆角轮廓内，否则会在透明圆角处补出白方块
  if (lum < 1.02) {
    ctx.save();
    if (traceRoundedQuad(ctx, fm, hx, hy, ROUND_R, view)) {
      ctx.clip();
      try {
        ctx.globalCompositeOperation = 'multiply';
      } catch (e) {
        ctx.globalCompositeOperation = 'source-over';
      }
      ctx.globalAlpha = alpha;
      ctx.fillStyle = textureTint(lum, tint);
      ctx.fillRect(rrMinX, rrMinY, rrMaxX - rrMinX, rrMaxY - rrMinY);
    }
    ctx.restore();
  }
  if (cr.shade.spec > 0.32) {
    ctx.save();
    if (traceRoundedQuad(ctx, fm, hx, hy, ROUND_R, view)) {
      ctx.clip();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = alpha * (cr.shade.spec - 0.32) * 0.1;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(rrMinX, rrMinY, rrMaxX - rrMinX, rrMaxY - rrMinY);
    }
    ctx.restore();
  }
}

/** 卡面圆角半径（局部单位，与 art.ts 烘焙卡面时的 s() 圆角一致） */
const ROUND_R = 22;
const rrX = new Float32Array(40);
const rrY = new Float32Array(40);
let rrMinX = 0;
let rrMinY = 0;
let rrMaxX = 0;
let rrMaxY = 0;

/** 在卡面平面上描出圆角矩形路径（投影后），供光照叠加裁剪 */
function traceRoundedQuad(ctx: any, m: Mat4, hx: number, hy: number, r: number, view: CameraView): boolean {
  const cx = hx - r;
  const cy = hy - r;
  let n = 0;
  const centers = [
    [cx, cy, 0],
    [-cx, cy, Math.PI / 2],
    [-cx, -cy, Math.PI],
    [cx, -cy, Math.PI * 1.5],
  ];
  for (const [ox, oy, a0] of centers) {
    for (let i = 0; i <= 5; i += 1) {
      const a = a0 + (i / 5) * (Math.PI / 2);
      mat4Point(m, ox + Math.cos(a) * r, oy + Math.sin(a) * r, 0, SP);
      if (!project(view, SP.x, SP.y, SP.z, SS)) return false;
      rrX[n] = SS.x;
      rrY[n] = SS.y;
      n += 1;
    }
  }
  rrMinX = rrMaxX = rrX[0];
  rrMinY = rrMaxY = rrY[0];
  for (let i = 1; i < n; i += 1) {
    if (rrX[i] < rrMinX) rrMinX = rrX[i];
    if (rrX[i] > rrMaxX) rrMaxX = rrX[i];
    if (rrY[i] < rrMinY) rrMinY = rrY[i];
    if (rrY[i] > rrMaxY) rrMaxY = rrY[i];
  }
  ctx.beginPath();
  ctx.moveTo(rrX[0], rrY[0]);
  for (let i = 1; i < n; i += 1) ctx.lineTo(rrX[i], rrY[i]);
  ctx.closePath();
  return true;
}

function fillQuadPath(ctx: any, q: number[], m: Mat4, view: CameraView): boolean {
  ctx.beginPath();
  for (let i = 0; i < 4; i += 1) {
    mat4Point(m, q[i * 2], q[i * 2 + 1], 0, SP);
    if (!project(view, SP.x, SP.y, SP.z, SS)) return false;
    if (i === 0) ctx.moveTo(SS.x, SS.y);
    else ctx.lineTo(SS.x, SS.y);
  }
  ctx.closePath();
  return true;
}

/** 只含平移的矩阵（每次调用分配 1 个，调用点在初始化期缓存，不进每帧热路径） */
const T_TMP = new Float64Array(16);
function mat4FromT(x: number, y: number, z: number): Mat4 {
  T_TMP[0] = 1;
  T_TMP[1] = 0;
  T_TMP[2] = 0;
  T_TMP[3] = x;
  T_TMP[4] = 0;
  T_TMP[5] = 1;
  T_TMP[6] = 0;
  T_TMP[7] = y;
  T_TMP[8] = 0;
  T_TMP[9] = 0;
  T_TMP[10] = 1;
  T_TMP[11] = z;
  T_TMP[12] = 0;
  T_TMP[13] = 0;
  T_TMP[14] = 0;
  T_TMP[15] = 1;
  return T_TMP;
}
