/**
 * 卡牌薄板渲染：正面 / 背面贴整张卡面纹理，四条厚度边按法线单独着色。
 *
 * 厚度做法（P0-4）：真实 8u 厚度在 roll=0 时投影出来不到 1px，所以几何上分 4 圈：
 *   R0 前脸轮廓 → R1 外扩 c、z=−b（前倒角，亮）→ R2 外扩 c、z=−t+b（侧壁，中）
 *   → R3 前脸轮廓、z=−t（后倒角，暗）。
 * 外扩量 c 等于「相机略偏轴」的透视作弊，保证任何姿态下都能看到 ≥4px 的卡缘；
 * 三段法线分别是「外法线 + z / 外法线 / 外法线 − z」，于是自然出现亮—中—暗三段。
 *
 * 背面不是「翻过来的镜像图」：卡牌绕 y 转 180° 后，背面在局部 +x 方向变到世界 -x，
 * 所以背面平面的 x 轴要反向传进去，贴图才会正着读。
 */
import type { Mat4 } from './math3d';
import { mat4, mat4Multiply, mat4Point, mat4Dir } from './math3d';
import type { CameraView } from './camera';
import { project, depthOf } from './camera';
import type { LightRig, Palette, ShadeOut, SheenOut } from './light';
import { shadeFace, createShade, createSheenOut, sheenAt, paletteColor, textureTint } from './light';
import { drawPlanarTexture } from './texture';
import type { SlabFace } from './geometry';
import { buildCardSlab, FACE_FRONT, FACE_BACK } from './geometry';

/** 卡面圆角半径（局部单位，与 art.ts 烘焙卡面时的圆角一致） */
export const ROUND_R = 22;
/** 侧壁外扩量（世界单位）：让 yaw/roll=0 时也看得到卡缘 */
const SIDE_CHEAT = 1.6;
/** 前后倒角的 z 深度 */
const EDGE_BEVEL = 1.6;
/** 卡缘环的采样点数（4 边各 7 点 + 角） */
const RING_N = 40;

export interface CardRender {
  faces: SlabFace[];
  w: number;
  h: number;
  t: number;
  /** 圆角轮廓（局部 x/y，逆时针） */
  ring: Float32Array;
  /** 4 圈投影缓存：R0 前脸 / R1 前倒角外沿 / R2 后倒角外沿 / R3 后脸 */
  rings: Float32Array;
  ringOk: boolean[];
  mFront: Mat4;
  mBack: Mat4;
  mWall: Mat4;
  shade: ShadeOut;
  sheen: SheenOut;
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
    ring: roundedRectRing(w, h, ROUND_R, RING_N),
    rings: new Float32Array(RING_N * 2 * 4),
    ringOk: [true, true, true, true],
    mFront: mat4(),
    mBack: mat4(),
    mWall: mat4(),
    shade: createShade(),
    sheen: createSheenOut(),
    nrm: { x: 0, y: 0, z: 0 },
    ctr: { x: 0, y: 0, z: 0 },
    proj: { x: 0, y: 0, z: 0 },
    quad: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

/** 圆角矩形轮廓：按周长均匀取点（逆时针，y 向上） */
function roundedRectRing(w: number, h: number, r: number, n: number): Float32Array {
  const out = new Float32Array(n * 2);
  const hx = w / 2;
  const hy = h / 2;
  const cx = hx - r;
  const cy = hy - r;
  const straightX = 2 * cx;
  const straightY = 2 * cy;
  const arc = (Math.PI * r) / 2;
  const per = 2 * straightX + 2 * straightY + 4 * arc;
  const corners: Array<[number, number, number]> = [
    [cx, cy, 0],
    [-cx, cy, Math.PI / 2],
    [-cx, -cy, Math.PI],
    [cx, -cy, Math.PI * 1.5],
  ];
  let idx = 0;
  let i = 0;
  while (i < n) {
    const d = (i / n) * per;
    // 顺序：右直边 → 右上角 → 上直边 → 左上角 → 左直边 → 左下角 → 下直边 → 右下角
    let rest = d;
    if (rest < straightY) {
      out[idx] = hx;
      out[idx + 1] = -cy + rest;
      idx += 2;
      i += 1;
      continue;
    }
    rest -= straightY;
    if (rest < arc) {
      const a = (rest / arc) * (Math.PI / 2);
      out[idx] = cx + Math.cos(a) * r;
      out[idx + 1] = cy + Math.sin(a) * r;
      idx += 2;
      i += 1;
      continue;
    }
    rest -= arc;
    if (rest < straightX) {
      out[idx] = cx - rest;
      out[idx + 1] = hy;
      idx += 2;
      i += 1;
      continue;
    }
    rest -= straightX;
    if (rest < arc) {
      const a = Math.PI / 2 + (rest / arc) * (Math.PI / 2);
      out[idx] = -cx + Math.cos(a) * r;
      out[idx + 1] = cy + Math.sin(a) * r;
      idx += 2;
      i += 1;
      continue;
    }
    rest -= arc;
    if (rest < straightY) {
      out[idx] = -hx;
      out[idx + 1] = cy - rest;
      idx += 2;
      i += 1;
      continue;
    }
    rest -= straightY;
    if (rest < arc) {
      const a = Math.PI + (rest / arc) * (Math.PI / 2);
      out[idx] = -cx + Math.cos(a) * r;
      out[idx + 1] = -cy + Math.sin(a) * r;
      idx += 2;
      i += 1;
      continue;
    }
    rest -= arc;
    if (rest < straightX) {
      out[idx] = -cx + rest;
      out[idx + 1] = -hy;
      idx += 2;
      i += 1;
      continue;
    }
    rest -= straightX;
    const a2 = Math.PI * 1.5 + Math.min(1, rest / arc) * (Math.PI / 2);
    out[idx] = cx + Math.cos(a2) * r;
    out[idx + 1] = cy + Math.sin(a2) * r;
    idx += 2;
    i += 1;
  }
  return out;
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
  /** 是否画卡缘三段侧壁（T3 关） */
  edges?: boolean;
  /** 卡与卡之间的投影强度（0 = 关） */
  cast?: number;
  /** 视角相关高光贴图 */
  sheenTex?: any;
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
  const alpha = opts.alpha;
  if (alpha <= 0.004) return 0;

  let centerDepth = depthOf(view, m[3], m[7], m[10]);
  if (centerDepth < view.near) return 0;

  const tint = paletteColor(opts.edgePal, 0.42, 1);

  // 1) 卡间投影：把卡片轮廓沿光向偏移、压在后面的卡上（先画，才在后卡之上）
  const cast = opts.cast === undefined ? 1 : opts.cast;
  if (cast > 0 && opts.edges !== false) {
    ctx.save();
    // 用 source-over 的深色而不是 multiply：CPU 光栅下 multiply 要逐像素混，
    // 5 张卡各铺一遍 ~380k px 会吃掉 ~15ms。视觉上低 alpha 深色足够。
    for (let l = 0; l >= 0; l -= 1) {
      const off = 12 + l * 7;
      ctx.globalAlpha = alpha * cast * (l === 0 ? 0.26 : 0.16);
      ctx.fillStyle = 'rgb(56,60,104)';
      ctx.beginPath();
      let ok = true;
      for (let i = 0; i < RING_N; i += 1) {
        mat4Point(m, cr.ring[i * 2] + off * 0.9, cr.ring[i * 2 + 1] - off, -hz - 0.2, SP);
        if (!project(view, SP.x, SP.y, SP.z, SS)) {
          ok = false;
          break;
        }
        if (i === 0) ctx.moveTo(SS.x, SS.y);
        else ctx.lineTo(SS.x, SS.y);
      }
      if (ok) {
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // 2) 三段卡缘：后倒角 → 侧壁 → 前倒角
  if (opts.edges !== false) {
    const levels = [
      [0, 0, hz],
      [SIDE_CHEAT, EDGE_BEVEL, hz - EDGE_BEVEL],
      [SIDE_CHEAT, EDGE_BEVEL, -hz + EDGE_BEVEL],
      [0, 0, -hz],
    ];
    for (let k = 0; k < 4; k += 1) {
      const [ex, ez, z] = levels[k];
      const base = k * RING_N * 2;
      let ok = true;
      for (let i = 0; i < RING_N; i += 1) {
        const nx = cr.ring[i * 2];
        const ny = cr.ring[i * 2 + 1];
        // 只在 x 方向外扩（卡缘主要在左右侧可见），y 方向按同比例补偿
        const sx = nx === 0 ? 0 : Math.sign(nx);
        const sy = ny === 0 ? 0 : Math.sign(ny);
        mat4Point(m, nx + sx * ex, ny + sy * ex * 0.6, z + ez, SP);
        if (!project(view, SP.x, SP.y, SP.z, SS)) {
          ok = false;
          break;
        }
        cr.rings[base + i * 2] = SS.x;
        cr.rings[base + i * 2 + 1] = SS.y;
      }
      cr.ringOk[k] = ok;
    }
    // 侧壁一次 fill（只画左右两侧：上下两侧外扩只有 1u，看不见），
    // 再用两条描边做「前缘亮线 + 后缘暗线」，三段明暗不变、fill 次数从 3×N 降到 2。
    const baseW1 = 1 * RING_N * 2;
    const baseW2 = 2 * RING_N * 2;
    for (let side = 0; side < 2; side += 1) {
      const sgn = side === 0 ? 1 : -1;
      mat4Dir(m, sgn, 0, 0, cr.nrm);
      shadeFace(li, view, cr.nrm.x, cr.nrm.y, cr.nrm.z, m[3], m[7], m[10] + hz, cr.shade);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = paletteColor(opts.edgePal, cr.shade.lum * 0.78, cr.shade.tint);
      ctx.beginPath();
      for (let i = 0; i < RING_N; i += 1) {
        const nx = cr.ring[i * 2];
        if (nx * sgn <= 0.5) continue;
        const j = (i + 1) % RING_N;
        ctx.moveTo(cr.rings[baseW1 + i * 2], cr.rings[baseW1 + i * 2 + 1]);
        ctx.lineTo(cr.rings[baseW1 + j * 2], cr.rings[baseW1 + j * 2 + 1]);
        ctx.lineTo(cr.rings[baseW2 + j * 2], cr.rings[baseW2 + j * 2 + 1]);
        ctx.lineTo(cr.rings[baseW2 + i * 2], cr.rings[baseW2 + i * 2 + 1]);
        ctx.closePath();
      }
      ctx.fill();
    }
    // 前缘亮线 / 后缘暗线：三段里的「亮」与「暗」
    if (cr.ringOk[0] && cr.ringOk[1]) {
      ctx.globalAlpha = alpha * 0.55;
      ctx.strokeStyle = 'rgba(255,255,255,.75)';
      ctx.lineWidth = 1.4;
      strokeRing(ctx, cr, 2);
    }
    ctx.globalAlpha = 1;
  }

  // 正面 / 背面矩阵：把 z 偏移吃进矩阵，纹理平面仍按 z=0 处理
  mat4Multiply(cr.mFront, m, mat4FromT(0, 0, hz));
  mat4Multiply(cr.mBack, m, mat4FromT(0, 0, -hz));

  // 3) 面：先背面后正面（背面只有在翻转时可见）
  drawSlabFace(ctx, view, li, cr, m, cr.faces[FACE_BACK], cr.mBack, opts, alpha, true);
  drawSlabFace(ctx, view, li, cr, m, cr.faces[FACE_FRONT], cr.mFront, opts, alpha, false);

  // 4) 卡缘内侧的窄 AO：直接描边（不建 clip —— 非矩形 clip 会退化成整屏蒙版层）
  if (opts.edges !== false) {
    ctx.save();
    if (traceRoundedQuad(ctx, cr.mFront, cr.w / 2, cr.h / 2, ROUND_R, view)) {
      ctx.globalAlpha = alpha * 0.4;
      ctx.strokeStyle = 'rgba(46,50,84,.16)';
      ctx.lineWidth = 5;
      ctx.stroke();
    }
    ctx.restore();
  }
  void tint;

  return centerDepth;
}

/** 沿某一圈投影点描一条闭合折线（描边用） */
function strokeRing(ctx: any, cr: CardRender, k: number): void {
  const base = k * RING_N * 2;
  ctx.beginPath();
  ctx.moveTo(cr.rings[base], cr.rings[base + 1]);
  for (let i = 1; i < RING_N; i += 1) ctx.lineTo(cr.rings[base + i * 2], cr.rings[base + i * 2 + 1]);
  if (cr.ringOk[0]) {
    // 前缘用闭合环，后缘也闭合（卡片轮廓是闭合的）
    ctx.closePath();
  }
  ctx.stroke();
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
  // 光照叠加必须裁在卡片的圆角轮廓内，否则会在透明圆角处补出白方块
  if (lum < 1.02) {
    ctx.save();
    // 直接填圆角路径，不建 clip：非矩形 clip 在软件光栅里会退化成整屏蒙版
    if (traceRoundedQuad(ctx, fm, hx, hy, ROUND_R, view)) {
      try {
        ctx.globalCompositeOperation = 'multiply';
      } catch (e) {
        ctx.globalCompositeOperation = 'source-over';
      }
      ctx.globalAlpha = alpha;
      ctx.fillStyle = textureTint(lum, tint);
      ctx.fill();
    }
    ctx.restore();
  }

  // 视角相关高光：预烘柔光按主光反射位置平移（P1-2 各向异性箔面）
  if (!isBack && opts.sheenTex && opts.edges !== false) {
    const ux = m[0];
    const uy = m[1];
    const uz = m[2];
    const vx0 = m[4];
    const vy0 = m[5];
    const vz0 = m[6];
    const zAxisX = m[8];
    const zAxisY = m[9];
    const zAxisZ = m[10];
    // 面法线为 +z 轴（已归一化）
    sheenAt(li, view, zAxisX, zAxisY, zAxisZ, cx, cy, cz, ux, uy, uz, vx0, vy0, vz0, cr.sheen);
    const a = cr.sheen.a * 0.5;
    if (a > 0.03) {
      const px = cr.sheen.u * hx * 0.72;
      const py = cr.sheen.v * hy * 0.72;
      const tw = hx * 0.95;
      const th = hy * 0.95;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      drawPlanarTexture(
        ctx,
        opts.sheenTex,
        px - tw,
        py + th,
        px + tw,
        py - th,
        0,
        0,
        opts.sheenTex.width,
        opts.sheenTex.height,
        null,
        fm,
        view,
        2,
        alpha * a,
      );
      ctx.restore();
    }
  }
}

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
