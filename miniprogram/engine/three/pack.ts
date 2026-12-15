/**
 * 卡包实体渲染：真正的圆角长方体。
 *
 *   - 前脸：贴 packMaterial 烘焙的印刷面，按撕口线拆成上（封口条）/ 下（包体）两片；
 *   - 倒角：前 / 后各一圈斜切环，法线是「轮廓外法线 + ±z」的混合，单独受光；
 *   - 侧壁：沿轮廓一圈，按法线分组着色，投出体积感；
 *   - 内腔：撕开后露出的纸腔 —— 后壁贴纹理（上暗下亮）、纸叠层、齿根 AO；
 *   - 撕口：上半片绕封口线做 3D 翻转 + 位移，撕裂截面的纸口用三层薄条表现。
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
import { buildPackShape, clipHalfPlaneX, scalePoly, expandRightX } from './geometry';
import type { ShadeOut } from './light';
import { drawPlanarTexture, traceLocalPoly } from './texture';

export interface PackRender {
  shape: PackShape;
  /** 右缘外扩后的轮廓（侧壁用：yaw=0 时也保证右壁可见） */
  outlineR: Poly;
  insetR: Poly;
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
  mCav: Mat4;
  tmpA: Mat4;
  tmpB: Mat4;
  lipX: Float32Array;
  lipY: Float32Array;
  innerPoly: Poly;
  edgePal: Palette;
  sidePal: Palette;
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

/**
 * 右缘外扩量（world 单位）。
 * 只靠真实 yaw（静止时 −3°）侧壁只有 2px，56 单位的厚度读不出来（P0-3）。
 * 参考片用「右缘内收 2.1%W」的透视作弊，这里做等价处理：
 * 后壁轮廓右缘外扩 9u、左缘不动 —— 等效于相机略偏左看，右壁稳定可见。
 */
const SIDE_CHEAT = 18;
/** 撕口纸口厚度（设计像素） */
const LIP = 2.2;
const TEETH = 32;

export function createPackRender(
  segments: number,
  bevel: number,
  thickness: number,
  edgePal: Palette,
  sidePal?: Palette,
): PackRender {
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

    // 前倒角法线：外法线 0.72 + z 0.7；后倒角：外法线 0.72 − z 0.7
    const bx0 = (nx / l) * 0.72;
    const by0 = (ny / l) * 0.72;
    let fl = Math.sqrt(bx0 * bx0 + by0 * by0 + 0.49) || 1;
    bevFn[i * 3] = bx0 / fl;
    bevFn[i * 3 + 1] = by0 / fl;
    bevFn[i * 3 + 2] = 0.7 / fl;
    bevBn[i * 3] = bx0 / fl;
    bevBn[i * 3 + 1] = by0 / fl;
    bevBn[i * 3 + 2] = -0.7 / fl;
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
    outlineR: expandRightX(shape.outline, shape.w, SIDE_CHEAT),
    insetR: expandRightX(shape.inset, shape.w, SIDE_CHEAT),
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
    mCav: mat4(),
    tmpA: mat4(),
    tmpB: mat4(),
    lipX,
    lipY,
    innerPoly: scalePoly(shape.inset, (shape.w - 24) / shape.w, (shape.h - 24) / shape.h),
    edgePal,
    sidePal: sidePal || edgePal,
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

/** 局部平面点 → 屏幕（写进调用方给的暂存对象），内腔裁剪矩形用 */
function projectLocalPt(
  rd: PackRender,
  m: Mat4,
  lx: number,
  ly: number,
  view: CameraView,
  out: { x: number; y: number; z: number },
): boolean {
  mat4Point(m, lx, ly, 0, rd.pt);
  return project(view, rd.pt.x, rd.pt.y, rd.pt.z, out);
}

function ringPath(ctx: any, rd: PackRender, k: number, i0: number, i1: number, reverse: boolean): void {  const base = k * rd.segs * 2;
  const cnt = i1 - i0 + 1;
  for (let c = 0; c < cnt; c += 1) {
    const i = reverse ? i1 - c : i0 + c;
    const x = rd.rings[base + i * 2];
    const y = rd.rings[base + i * 2 + 1];
    if (c === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
}

/** 两条环之间的一段带（i0..i1），逐段取法线着色，同色段合并成一次 fill */
function drawBand(
  ctx: any,
  rd: PackRender,
  li: LightRig,
  view: CameraView,
  m: Mat4,
  inner: number,
  outer: number,
  normals: Float32Array,
  step: number,
  groups: number,
  alpha: number,
  lumK: number,
  pal: Palette,
): void {
  if (!rd.ringOk[inner] || !rd.ringOk[outer]) return;
  const n = rd.segs;
  const baseI = inner * n * 2;
  const baseO = outer * n * 2;
  const seg = Math.max(1, Math.ceil(n / groups));
  ctx.globalAlpha = alpha;
  for (let g = 0; g < n; g += seg) {
    const gEnd = Math.min(n, g + seg);
    // 取该段中点法线做一次 Lambert
    let nx = 0;
    let ny = 0;
    let nz = 0;
    for (let i = g; i < gEnd; i += 1) {
      nx += normals[i * 3];
      ny += normals[i * 3 + 1];
      nz += normals[i * 3 + 2];
    }
    const nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    nx /= nl;
    ny /= nl;
    nz /= nl;
    mat4Dir(m, nx, ny, nz, rd.nrm);
    // 视向量在面上的变化很小，用包心代替段中心（省一次投影）
    shadeFace(li, view, rd.nrm.x, rd.nrm.y, rd.nrm.z, m[3], m[7], m[10], rd.shade);
    const col = paletteColor(pal, rd.shade.lum * lumK, rd.shade.tint);
    ctx.fillStyle = col;
    ctx.beginPath();
    for (let i = g; i < gEnd; i += 1) {
      const j = (i + 1) % n;
      ctx.moveTo(rd.rings[baseI + i * 2], rd.rings[baseI + i * 2 + 1]);
      ctx.lineTo(rd.rings[baseI + j * 2], rd.rings[baseI + j * 2 + 1]);
      ctx.lineTo(rd.rings[baseO + j * 2], rd.rings[baseO + j * 2 + 1]);
      ctx.lineTo(rd.rings[baseO + i * 2], rd.rings[baseO + i * 2 + 1]);
      ctx.closePath();
    }
    ctx.fill();
  }
  ctx.globalAlpha = 1;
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
  /** 内腔后壁纹理（上暗下亮 + 纸叠层） */
  cavityTex?: any;
  /** 视角相关高光扫光条 */
  sheenTex?: any;
  /** 高光强度 0..1（由 sheenAt 算） */
  sheenA?: number;
  /** 高光面内横向偏移 −1..1 */
  sheenU?: number;
}

/** 画卡包，返回包心的相机深度（供深度排序） */
export function drawPack3D(ctx: any, view: CameraView, li: LightRig, rd: PackRender, opts: PackDrawOpts): number {
  const sc = opts.scale === undefined ? 1 : opts.scale;
  mat4FromEuler(rd.mBase, opts.dx, opts.dy, opts.dz, 0, opts.tiltY, opts.tiltX, sc, sc, sc);
  const m = rd.mBase;
  const hz = rd.t / 2;
  const b = rd.bevel;
  const shape = rd.shape;
  const alpha = opts.alpha;
  if (alpha <= 0.004) return 0;

  mat4FromEuler(rd.mFront, 0, 0, hz, 0, 0, 0, 1, 1, 1);
  mat4Multiply(rd.mFront, m, rd.mFront);

  // 环的 z：前脸 hz → 前倒角底 hz-b → 后倒角底 −hz+b → 后脸 −hz
  projectRing(rd, RING_FRONT, m, view, shape.outline, hz);
  projectRing(rd, RING_BEVEL_F, m, view, shape.inset, hz - b);
  projectRing(rd, RING_WALL_F, m, view, shape.outline, hz - b);
  projectRing(rd, RING_WALL_B, m, view, rd.outlineR, -hz + b);
  projectRing(rd, RING_BEVEL_B, m, view, rd.insetR, -hz);
  // 内腔后壁：z 压到接近后脸，撕开后才有「袋子里的深度」
  const cavZ = -hz + 8;
  projectRing(rd, RING_INNER, m, view, rd.innerPoly, cavZ);

  const groups = Math.max(2, Math.min(12, opts.groups));

  // 1) 内腔：后壁（纹理）→ 纸叠层 → 齿根 AO。全部压在前脸后面。
  if (opts.cavity && opts.tearP > 0.01) {
    const cav = Math.min(1, opts.tearP * 3);
    const ax = -shape.w / 2;
    const ay = shape.h / 2;
    const bx = shape.w / 2;
    const by = -shape.h / 2;
    mat4FromEuler(rd.mCav, 0, 0, cavZ, 0, 0, 0, 1, 1, 1);
    mat4Multiply(rd.mCav, m, rd.mCav);
    // 包体不透明（alpha≈1）时，前脸下半片会把撕口以下的整个内腔盖死 ——
    // 那块贴图是纯浪费（实测占内腔 78% 的像素、单帧 ~2.1ms）。
    // 只把内腔裁到撕口线以上：可见像素一个不少，被盖住的部分不再光栅。
    // alpha<1（爆开后的淡出段）时前脸半透明，内腔会透出来，必须整张画。
    const cavClip = alpha >= 0.999 && opts.tearP > 0.02;
    if (cavClip) {
      ctx.save();
      ctx.beginPath();
      const cx0 = -shape.w / 2 - 4;
      const cx1 = shape.w / 2 + 4;
      const cyTop = shape.tearY - 10;
      const cyBot = shape.h / 2 + 4;
      if (
        projectLocalPt(rd, rd.mFront, cx0, cyTop, view, rd.pr) &&
        projectLocalPt(rd, rd.mFront, cx1, cyTop, view, rd.pt)
      ) {
        ctx.moveTo(rd.pr.x, rd.pr.y);
        ctx.lineTo(rd.pt.x, rd.pt.y);
        if (projectLocalPt(rd, rd.mFront, cx1, cyBot, view, rd.pr)) ctx.lineTo(rd.pr.x, rd.pr.y);
        if (projectLocalPt(rd, rd.mFront, cx0, cyBot, view, rd.pt)) ctx.lineTo(rd.pt.x, rd.pt.y);
        ctx.closePath();
        ctx.clip();
      }
    }
    if (opts.cavityTex) {
      const tw = opts.cavityTex.width;
      const th = opts.cavityTex.height;
      drawPlanarTexture(
        ctx,
        opts.cavityTex,
        ax,
        ay,
        bx,
        by,
        0,
        0,
        tw,
        th,
        rd.innerPoly,
        rd.mCav,
        view,
        Math.min(6, opts.maxN),
        alpha * cav,
      );
    } else if (rd.ringOk[RING_INNER]) {
      ctx.save();
      ctx.beginPath();
      ringPath(ctx, rd, RING_INNER, 0, rd.segs - 1, false);
      ctx.closePath();
      ctx.globalAlpha = alpha * cav;
      ctx.fillStyle = '#dbe3f6';
      ctx.fill();
      ctx.restore();
    }
    // 纸叠层：内腔里 3 条平行于撕口的浅色层，越深越暗 —— 读作「袋子里的纸」
    // 裁到撕口线以上时这三条整条都在被盖住的区域里，直接跳过
    if (!cavClip) drawPaperLayers(ctx, rd, view, m, cavZ, hz, alpha * cav);
    if (cavClip) ctx.restore();
  }

  // 2) 后倒角（最远）先画；侧壁与前倒角放到前脸之后 ——
  //    透视下前面比后面投影宽 ~2.7%，先画的侧壁会被前脸完全盖住（实测只剩 4px）。
  drawBand(ctx, rd, li, view, m, RING_BEVEL_B, RING_WALL_B, rd.bevBn, 1, groups, alpha, 0.34, rd.sidePal);

  // 前脸：下半片（包体）
  // 注意 y 轴方向：局部坐标 y 向上，纹理像素 y 向下，所以平面下沿对应纹理顶边
  const cutX = -shape.w / 2 + shape.w * (1 - opts.tearP);
  const ax = -shape.w / 2;
  const ay = shape.h / 2;
  const bx = shape.w / 2;
  const by = -shape.h / 2;
  const tw = opts.tex ? opts.tex.width : 0;
  const th = opts.tex ? opts.tex.height : 0;

  // 未撕开时正面一次画完（整张轮廓），撕开后拆成下/上两片 —— 省掉一次大贴图 +
  // 一次裁剪（静止帧占全片 40% 时长，这是最划算的一刀）
  const lowerPoly = opts.tearP <= 0.001 ? shape.outline : shape.lower;
  if (opts.tex) {
    drawPlanarTexture(ctx, opts.tex, ax, ay, bx, by, 0, 0, tw, th, lowerPoly, rd.mFront, view, opts.maxN, alpha);
  } else {
    ctx.save();
    traceLocalPoly(ctx, shape.lower, rd.mFront, view);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#2b3ae0';
    ctx.fill();
    ctx.restore();
  }

  // 前脸受光：正面法线 (0,0,1) 的 Lambert，随包体倾角变化。
  mat4Dir(m, 0, 0, 1, rd.nrm);
  shadeFace(li, view, rd.nrm.x, rd.nrm.y, rd.nrm.z, m[3], m[7], m[10] + hz, rd.shade);

  // 撕口下缘的投影线：封口条把光挡住，在包体上压一条深蓝线（P0-2 ③）
  // 只在封口条真的翻起后才画：撕开但未翻起时这条线会读成「锯齿贴纸」。
  if (opts.tearP > 0.004 && opts.peelP > 0.08) {
    drawTearShadowLine(ctx, rd, view, m, hz, alpha * Math.min(1, opts.peelP * 2.2));
  }

  // 4) 上半片未撕开的部分：仍贴着包体前脸
  let flapDepth = 0;
  if (opts.tex && opts.tearP > 0.001) {
    const left = clipHalfPlaneX(shape.upper, cutX, false);
    if (left.length >= 6) {
      drawPlanarTexture(ctx, opts.tex, ax, ay, bx, by, 0, 0, tw, th, left, rd.mFront, view, opts.maxN, alpha);
    }
  }

  // 5) 撕开的上半片：绕封口线做 3D 翻转 + 位移
  if (opts.tex && opts.tearP > 0.001) {
    const flap = clipHalfPlaneX(shape.upper, cutX, true);
    if (flap.length >= 6) {
      const angle = -opts.peelP * 1.62;
      const pivY = shape.tearY;
      // 绕 (0, tearY, hz) 旋转，再抬起；横向位移只跟 peelP 走，
      // 跟着 tearP 走会让「撕开但未翻起」也错开 23u，读成一排菱形色块（P0-2）
      mat4FromEuler(rd.tmpA, 0, pivY, hz, 0, 0, angle, 1, 1, 1);
      mat4FromEuler(rd.tmpB, opts.peelP * 26, -pivY - opts.peelP * 54, opts.peelP * 40, 0, 0, 0, 1, 1, 1);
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

      // 撕裂截面：三层纸口（白 → 米 → 冷灰），只画被撕开的这一段
      if (opts.cavity && opts.peelP > 0.06) {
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

  // 6) 侧壁与前倒角：画在前脸之后，保证右缘 11–13px 的厚度稳定可见（P0-3）
  drawBand(ctx, rd, li, view, m, RING_WALL_B, RING_WALL_F, rd.wallN, 1, groups, alpha, 0.85, rd.sidePal);
  drawBand(ctx, rd, li, view, m, RING_WALL_F, RING_BEVEL_F, rd.bevFn, 1, groups, alpha, 1.22, rd.edgePal);

  // 7) 视角相关高光：预烘扫光条，按主光反射位置平移（不逐帧建渐变）
  if (opts.sheenTex && (opts.sheenA || 0) > 0.02) {
    const a = Math.min(1, opts.sheenA || 0);
    const su = opts.sheenU || 0;
    const sw = shape.w * 0.62;
    const x0 = su * shape.w * 0.42 - sw / 2;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    drawPlanarTexture(
      ctx,
      opts.sheenTex,
      x0,
      ay,
      x0 + sw,
      by,
      0,
      0,
      opts.sheenTex.width,
      opts.sheenTex.height,
      shape.lower,
      rd.mFront,
      view,
      Math.min(4, opts.maxN),
      alpha * a * 0.85,
    );
    ctx.restore();
  }

  // 7) 边缘：外沿亮线 + 内沿折痕暗线（参考的「亮线 + 暗折线」双段边，P1-6）
  if (rd.ringOk[RING_FRONT]) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ringPath(ctx, rd, RING_FRONT, 0, rd.segs - 1, false);
    ctx.closePath();
    ctx.strokeStyle = 'rgba(232,238,255,.42)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    if (rd.ringOk[RING_BEVEL_F]) {
      ctx.beginPath();
      ringPath(ctx, rd, RING_BEVEL_F, 0, rd.segs - 1, false);
      ctx.closePath();
      ctx.strokeStyle = 'rgba(12,18,64,.30)';
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
    ctx.restore();
  }

  void flapDepth;
  return depthOf(view, m[3], m[7], m[10]);
}

/**
 * 内腔的纸叠层：沿撕口线往下（袋内）做 4 条越来越暗的横带。
 * 这些带在 2D 屏幕上会随包的 tilt 一起变形，所以必须走 3D 顶点而不是屏幕矩形。
 */
function drawPaperLayers(
  ctx: any,
  rd: PackRender,
  view: CameraView,
  m: Mat4,
  cavZ: number,
  hz: number,
  alpha: number,
): void {
  const shape = rd.shape;
  const n = rd.lipX.length;
  const cols = ['#f7faff', '#e8eefb', '#d6dff2'];
  for (let k = 0; k < 3; k += 1) {
    const z = cavZ + 1.5 + k * 2.2;
    const d0 = 1.2 + k * 3.6;
    const d1 = d0 + 2.6;
    ctx.beginPath();
    let ok = true;
    for (let i = 0; i < n && ok; i += 1) {
      mat4Point(m, rd.lipX[i], rd.lipY[i] + d0, z, rd.pt);
      if (!project(view, rd.pt.x, rd.pt.y, rd.pt.z, rd.pr)) ok = false;
      else if (i === 0) ctx.moveTo(rd.pr.x, rd.pr.y);
      else ctx.lineTo(rd.pr.x, rd.pr.y);
    }
    for (let i = n - 1; i >= 0 && ok; i -= 1) {
      mat4Point(m, rd.lipX[i], rd.lipY[i] + d1, z, rd.pt);
      if (!project(view, rd.pt.x, rd.pt.y, rd.pt.z, rd.pr)) ok = false;
      else ctx.lineTo(rd.pr.x, rd.pr.y);
    }
    if (!ok) continue;
    ctx.closePath();
    ctx.globalAlpha = alpha * (0.9 - k * 0.18);
    ctx.fillStyle = cols[k];
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  void hz;
  void shape;
}

/** 齿根 AO：锯齿线以上 2.6u 的一条深色带，只在齿根，不铺满内腔 */
function drawToothRoots(ctx: any, rd: PackRender, view: CameraView, m: Mat4, hz: number, alpha: number): void {
  const n = rd.lipX.length;
  const z = hz - rd.bevel - 1;
  ctx.beginPath();
  let ok = true;
  for (let i = 0; i < n && ok; i += 1) {
    mat4Point(m, rd.lipX[i], rd.lipY[i] + 0.2, z, rd.pt);
    if (!project(view, rd.pt.x, rd.pt.y, rd.pt.z, rd.pr)) ok = false;
    else if (i === 0) ctx.moveTo(rd.pr.x, rd.pr.y);
    else ctx.lineTo(rd.pr.x, rd.pr.y);
  }
  for (let i = n - 1; i >= 0 && ok; i -= 1) {
    mat4Point(m, rd.lipX[i], rd.lipY[i] + 2.6, z, rd.pt);
    if (!project(view, rd.pt.x, rd.pt.y, rd.pt.z, rd.pr)) ok = false;
    else ctx.lineTo(rd.pr.x, rd.pr.y);
  }
  if (!ok) return;
  ctx.closePath();
  ctx.globalAlpha = alpha * 0.72;
  ctx.fillStyle = '#0b0c1a';
  ctx.fill();
  ctx.globalAlpha = 1;
}

/** 撕口下缘的投影线：封口条挡住主光，在包体上压一条深蓝带（7u） */
function drawTearShadowLine(ctx: any, rd: PackRender, view: CameraView, m: Mat4, hz: number, alpha: number): void {
  const n = rd.lipX.length;
  ctx.beginPath();
  let ok = true;
  for (let i = 0; i < n && ok; i += 1) {
    mat4Point(m, rd.lipX[i], rd.lipY[i] - 0.4, hz + 0.3, rd.pt);
    if (!project(view, rd.pt.x, rd.pt.y, rd.pt.z, rd.pr)) ok = false;
    else if (i === 0) ctx.moveTo(rd.pr.x, rd.pr.y);
    else ctx.lineTo(rd.pr.x, rd.pr.y);
  }
  for (let i = n - 1; i >= 0 && ok; i -= 1) {
    mat4Point(m, rd.lipX[i], rd.lipY[i] - 4.2, hz + 0.3, rd.pt);
    if (!project(view, rd.pt.x, rd.pt.y, rd.pt.z, rd.pr)) ok = false;
    else ctx.lineTo(rd.pr.x, rd.pr.y);
  }
  if (!ok) return;
  ctx.closePath();
  ctx.globalAlpha = alpha * 0.42;
  ctx.fillStyle = '#1b2a8c';
  ctx.fill();
  ctx.globalAlpha = 1;
}

/** 撕口截面的薄条：沿锯齿线、z 从 hz 到 hz-LIP，三层纸叠 */
function drawLip(ctx: any, rd: PackRender, view: CameraView, hz: number, alpha: number): void {
  const n = rd.lipX.length;
  const layers: Array<[number, number, string, number]> = [
    [-0.2, 1.0, '#ffffff', 0.95],
    [1.0, 1.8, '#eef2fb', 0.9],
    [1.8, LIP + 1.0, '#c8d2e8', 0.85],
  ];
  for (let k = 0; k < layers.length; k += 1) {
    const [z0, z1, col, a] = layers[k];
    ctx.globalAlpha = alpha * a;
    ctx.fillStyle = col;
    ctx.beginPath();
    let ok = true;
    for (let i = 0; i < n && ok; i += 1) {
      mat4Point(rd.mFlap, rd.lipX[i], rd.lipY[i], hz - z0, rd.pt);
      if (!project(view, rd.pt.x, rd.pt.y, rd.pt.z, rd.pr)) ok = false;
      else if (i === 0) ctx.moveTo(rd.pr.x, rd.pr.y);
      else ctx.lineTo(rd.pr.x, rd.pr.y);
    }
    for (let i = n - 1; i >= 0 && ok; i -= 1) {
      mat4Point(rd.mFlap, rd.lipX[i], rd.lipY[i], hz - z1, rd.pt);
      if (!project(view, rd.pt.x, rd.pt.y, rd.pt.z, rd.pr)) ok = false;
      else ctx.lineTo(rd.pr.x, rd.pr.y);
    }
    if (!ok) continue;
    ctx.closePath();
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}
