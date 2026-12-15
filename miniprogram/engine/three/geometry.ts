/**
 * 几何构建：卡包轮廓（复用 packMaterial 的枕形 silhouette）、倒角、撕口拆分、卡牌薄板。
 *
 * 卡包局部坐标：原点在包心，x 向右，y 向上，z 朝前。
 * packMaterial 里轮廓是「左上角为原点、y 向下」，这里只做一次换轴，
 * 保证烘焙纹理与 3D 实体的外轮廓完全同源。
 */
import { PACK_W, PACK_H, packSilhouette, TEAR_JAG } from '../packMaterial';

export type Poly = number[];

function signedArea(pts: Poly): number {
  let a = 0;
  const n = pts.length / 2;
  for (let i = 0; i < n; i += 1) {
    const j = (i + 1) % n;
    a += pts[i * 2] * pts[j * 2 + 1] - pts[j * 2] * pts[i * 2 + 1];
  }
  return a * 0.5;
}

/** 顶点法线向内偏移：倒角环、内腔缩进都用它 */
export function offsetPoly(pts: Poly, dist: number): Poly {
  const n = pts.length / 2;
  const ccw = signedArea(pts) > 0;
  const out: Poly = new Array(n * 2);
  for (let i = 0; i < n; i += 1) {
    const px = pts[i * 2];
    const py = pts[i * 2 + 1];
    const ip = (i - 1 + n) % n;
    const inx = (i + 1) % n;
    let e1x = px - pts[ip * 2];
    let e1y = py - pts[ip * 2 + 1];
    let e2x = pts[inx * 2] - px;
    let e2y = pts[inx * 2 + 1] - py;
    const l1 = Math.sqrt(e1x * e1x + e1y * e1y) || 1;
    const l2 = Math.sqrt(e2x * e2x + e2y * e2y) || 1;
    e1x /= l1;
    e1y /= l1;
    e2x /= l2;
    e2y /= l2;
    let nx = e1y + e2y;
    let ny = -(e1x + e2x);
    // 上面的式子是「CCW 多边形的外法线」；轮廓是顺时针时要取反，
    // 否则内缩会变成外扩（卡包倒角会撑到轮廓外面）。
    if (!ccw) {
      nx = -nx;
      ny = -ny;
    }
    const nl = Math.sqrt(nx * nx + ny * ny) || 1;
    nx /= nl;
    ny /= nl;
    out[i * 2] = px - nx * dist;
    out[i * 2 + 1] = py - ny * dist;
  }
  return out;
}

/**
 * 右缘外扩：x' = x + k · (x + w/2) / w。
 * 左缘不动、右缘外扩 k —— 等价于「相机略偏左看」的透视，
 * 让 yaw=0 时右侧壁也有确定宽度（P0-3），且不会有自交。
 */
export function expandRightX(pts: Poly, w: number, k: number): Poly {
  const out: Poly = new Array(pts.length);
  for (let i = 0; i < pts.length; i += 2) {
    out[i] = pts[i] + (k * (pts[i] + w / 2)) / w;
    out[i + 1] = pts[i + 1];
  }
  return out;
}

/**
 * 以中心为原点等比缩放多边形（inx/iny 分别按米尺缩放）。
 * 卡包是圆角矩形，倒角环用「缩放」比 offsetPoly 的逐顶点斜接稳：
 * 圆角弧上相邻点夹角大，斜接法线会把某些顶点推到轮廓外或只内缩 2u。
 */
export function scalePoly(pts: Poly, kx: number, ky: number): Poly {
  const out: Poly = new Array(pts.length);
  for (let i = 0; i < pts.length; i += 2) {
    out[i] = pts[i] * kx;
    out[i + 1] = pts[i + 1] * ky;
  }
  return out;
}

export function polyBounds(pts: Poly): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < pts.length; i += 2) {
    if (pts[i] < x0) x0 = pts[i];
    if (pts[i] > x1) x1 = pts[i];
    if (pts[i + 1] < y0) y0 = pts[i + 1];
    if (pts[i + 1] > y1) y1 = pts[i + 1];
  }
  return { x0, y0, x1, y1 };
}

export interface PackShape {
  outline: Poly;
  /** 前/后脸（比 outline 内缩一个倒角宽度） */
  inset: Poly;
  w: number;
  h: number;
  tearY: number;
  jag: number[];
  /** 上半片（封口条）与下半片（包体）的 2D 轮廓 */
  upper: Poly;
  lower: Poly;
}

export function buildPackShape(segments: number, bevel: number): PackShape {
  const raw = packSilhouette(Math.max(12, segments));
  const outline: Poly = new Array(raw.length);
  for (let i = 0; i < raw.length; i += 2) {
    outline[i] = raw[i] - PACK_W / 2;
    outline[i + 1] = PACK_H / 2 - raw[i + 1];
  }
  // 倒角环：按宽高比例内缩（不用 offsetPoly，见 scalePoly 注释）
  const inset = scalePoly(outline, (PACK_W - 2 * bevel) / PACK_W, (PACK_H - 2 * bevel) / PACK_H);
  // 撕口线：参考帧实测距顶 110u（旧版 78u 太浅，撕口带读不出层次，P1-5）
  const tearY = PACK_H / 2 - 110;
  const shape: PackShape = {
    outline,
    inset,
    w: PACK_W,
    h: PACK_H,
    tearY,
    jag: TEAR_JAG,
    upper: [],
    lower: [],
  };
  const split = splitTorn(outline, tearY, TEAR_JAG, PACK_W);
  shape.lower = split.lower;
  shape.upper = split.upper;
  return shape;
}

/**
 * 把闭合轮廓按 y = cutY 拆成两段（轮廓必须只穿过该水平线两次）。
 * 轮廓起点在左上角、顺时针（y 向上坐标系下即 CCW），
 * 因此「下半段」是右侧交点之后绕到底部再到左侧交点的那一段。
 */
export function splitAtY(pts: Poly, cutY: number): { upper: Poly; lower: Poly; i0: number; i1: number } {
  const n = pts.length / 2;
  let i0 = -1;
  let i1 = -1;
  for (let i = 0; i < n; i += 1) {
    const j = (i + 1) % n;
    const y0 = pts[i * 2 + 1];
    const y1 = pts[j * 2 + 1];
    if ((y0 - cutY) * (y1 - cutY) < 0) {
      if (i0 < 0) i0 = i;
      else if (i1 < 0) i1 = i;
    }
  }
  if (i0 < 0 || i1 < 0) return { upper: pts.slice(), lower: pts.slice(), i0: 0, i1: 0 };

  const lower: Poly = [];
  const upper: Poly = [];
  let k = (i0 + 1) % n;
  while (true) {
    lower.push(pts[k * 2], pts[k * 2 + 1]);
    if (k === i1) break;
    k = (k + 1) % n;
  }
  k = (i1 + 1) % n;
  while (true) {
    upper.push(pts[k * 2], pts[k * 2 + 1]);
    if (k === i0) break;
    k = (k + 1) % n;
  }
  return { upper, lower, i0, i1 };
}

/**
 * 按撕口线（带锯齿）把正面拆成两片。
 * 两片共用同一条锯齿线，因此拼在一起没有缝；撕开后上半片绕封口线翻起。
 */
export function splitTorn(pts: Poly, cutY: number, jag: number[], width: number): { upper: Poly; lower: Poly } {
  const n = pts.length / 2;
  const split = splitAtY(pts, cutY);
  const i0 = split.i0;
  const i1 = split.i1;
  const teeth = 32;
  const jx: number[] = [];
  const jy: number[] = [];
  for (let i = 0; i <= teeth; i += 1) {
    const u = i / teeth;
    jx.push(-width / 2 + u * width);
    jy.push(cutY + jag[Math.round(u * 64)]);
  }

  const lower: Poly = [];
  for (let i = 0; i <= teeth; i += 1) lower.push(jx[i], jy[i]);
  // 右下 → 底边 → 左下
  let k = (i0 + 1) % n;
  while (true) {
    lower.push(pts[k * 2], pts[k * 2 + 1]);
    if (k === i1) break;
    k = (k + 1) % n;
  }

  const upper: Poly = [];
  // 左上 → 顶边 → 右上
  k = (i1 + 1) % n;
  while (true) {
    upper.push(pts[k * 2], pts[k * 2 + 1]);
    if (k === i0) break;
    k = (k + 1) % n;
  }
  // 锯齿线（右 → 左）
  for (let i = teeth; i >= 0; i -= 1) upper.push(jx[i], jy[i]);

  return { upper, lower };
}

/** 用一条竖线裁剪多边形（Sutherland–Hodgman 的单平面特例） */
export function clipHalfPlaneX(pts: Poly, cutX: number, keepGreater: boolean): Poly {
  const n = pts.length / 2;
  const out: Poly = [];
  const side = (x: number): number => (keepGreater ? x - cutX : cutX - x);
  for (let i = 0; i < n; i += 1) {
    const j = (i + 1) % n;
    const ax = pts[i * 2];
    const ay = pts[i * 2 + 1];
    const bx = pts[j * 2];
    const by = pts[j * 2 + 1];
    const da = side(ax);
    const db = side(bx);
    if (da >= 0) out.push(ax, ay);
    if ((da > 0 && db < 0) || (da < 0 && db > 0)) {
      const t = da / (da - db);
      out.push(ax + (bx - ax) * t, ay + (by - ay) * t);
    }
  }
  return out;
}

export interface SlabFace {
  v: number[];
  nx: number;
  ny: number;
  nz: number;
  kind: number;
}

export const FACE_FRONT = 0;
export const FACE_BACK = 1;
export const FACE_EDGE = 2;

/** 卡牌薄板：正面 / 背面 / 四条厚度边（外法线方向按右手定则朝外） */
export function buildCardSlab(w: number, h: number, t: number): SlabFace[] {
  const hx = w / 2;
  const hy = h / 2;
  const hz = t / 2;
  return [
    { v: [-hx, -hy, hz, hx, -hy, hz, hx, hy, hz, -hx, hy, hz], nx: 0, ny: 0, nz: 1, kind: FACE_FRONT },
    { v: [hx, -hy, -hz, -hx, -hy, -hz, -hx, hy, -hz, hx, hy, -hz], nx: 0, ny: 0, nz: -1, kind: FACE_BACK },
    { v: [-hx, hy, hz, hx, hy, hz, hx, hy, -hz, -hx, hy, -hz], nx: 0, ny: 1, nz: 0, kind: FACE_EDGE },
    { v: [-hx, -hy, -hz, hx, -hy, -hz, hx, -hy, hz, -hx, -hy, hz], nx: 0, ny: -1, nz: 0, kind: FACE_EDGE },
    { v: [-hx, -hy, -hz, -hx, -hy, hz, -hx, hy, hz, -hx, hy, -hz], nx: -1, ny: 0, nz: 0, kind: FACE_EDGE },
    { v: [hx, -hy, hz, hx, -hy, -hz, hx, hy, -hz, hx, hy, hz], nx: 1, ny: 0, nz: 0, kind: FACE_EDGE },
  ];
}
