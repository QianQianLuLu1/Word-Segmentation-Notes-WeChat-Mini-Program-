/**
 * 三点布光 + Lambert / Blinn-Phong 逐面着色。
 *
 * 主光（暖白，左上偏前）、补光（冷蓝，右前偏下）、轮廓光（从后方偏上打边缘）。
 * 对每个面用它的世界法线算 Lambert 漫反射，再用半向量算 Blinn-Phong 高光；
 * 轮廓光额外乘 (1 - N·V)^2，只在边缘起亮。
 *
 * 为避免每帧生成海量颜色字符串（小程序 GC 抖动的主因之一），
 * 颜色输出走「预烘色板」：每种材质在建场景时烘 3 组色相 × 16 级亮度 = 48 个字符串，
 * 渲染时只做一次数组下标查找。
 */
import type { CameraView } from './camera';

export interface LightRig {
  /** 主光：方向是「从表面指向光源」的单位向量 */
  kx: number;
  ky: number;
  kz: number;
  kr: number;
  kg: number;
  kb: number;
  ki: number;
  /** 补光 */
  fx: number;
  fy: number;
  fz: number;
  fr: number;
  fg: number;
  fb: number;
  fi: number;
  /** 轮廓光 */
  rx: number;
  ry: number;
  rz: number;
  rr: number;
  rg: number;
  rb: number;
  ri: number;
  ambR: number;
  ambG: number;
  ambB: number;
  power: number;
  specK: number;
  /** 地面投影专用光向（比主光更垂直：阴影贴脚、面积小、更像真实接触阴影） */
  sx: number;
  sy: number;
  sz: number;
}

export function createLights(): LightRig {
  return {
    // 主光：左上偏前，与参考帧反推的 azimuth −35° / elev 40° 一致。
    // 强度 1.05 / 环境 0.22 / 高光指数 60 取自参考报告的 P0-5 调参表：
    // 之前 key 0.92 + amb 0.34 的比例太平，前脸横跨只有 ΔL12。
    kx: -0.44,
    ky: 0.78,
    kz: 0.5,
    kr: 1.07,
    kg: 1.0,
    kb: 0.93,
    ki: 1.05,
    // 补光：冷蓝，右前偏下，压低到 0.24 让明暗比拉开
    fx: 0.66,
    fy: 0.12,
    fz: 0.42,
    fr: 0.78,
    fg: 0.86,
    fb: 1.0,
    fi: 0.24,
    // 轮廓光：后方偏上，只在边缘起亮
    rx: 0.36,
    ry: 0.52,
    rz: -0.78,
    rr: 1.0,
    rg: 0.95,
    rb: 1.0,
    ri: 0.38,
    ambR: 0.23,
    ambG: 0.22,
    ambB: 0.25,
    power: 60,
    specK: 0.75,
    // 地面投影光向：光源在左上偏后 → 影子落到右下。
    // 旧值 sx=+0.15 把影子投到了左边，和左上主光直接矛盾（P0-1）。
    sx: -0.06,
    sy: 0.94,
    sz: -0.035,
  };
}

export interface ShadeOut {
  r: number;
  g: number;
  b: number;
  spec: number;
  lum: number;
  /** 0 = 暖（主光主导）、1 = 中性、2 = 冷（补光主导） */
  tint: number;
}

export function createShade(): ShadeOut {
  return { r: 1, g: 1, b: 1, spec: 0, lum: 1, tint: 1 };
}

/** 面法线必须是世界空间单位向量；cx/cy/cz 是面中心（用来取视线方向） */
export function shadeFace(
  li: LightRig,
  view: CameraView,
  nx: number,
  ny: number,
  nz: number,
  cx: number,
  cy: number,
  cz: number,
  out: ShadeOut,
): ShadeOut {
  // 视线：表面 → 相机
  let vx = view.ex - cx;
  let vy = view.ey - cy;
  let vz = view.ez - cz;
  const vl = Math.sqrt(vx * vx + vy * vy + vz * vz) || 1;
  vx /= vl;
  vy /= vl;
  vz /= vl;

  const dk = nx * li.kx + ny * li.ky + nz * li.kz;
  const df = nx * li.fx + ny * li.fy + nz * li.fz;
  const dr = nx * li.rx + ny * li.ry + nz * li.rz;
  const nv = nx * vx + ny * vy + nz * vz;

  const kd = dk > 0 ? dk * li.ki : 0;
  const fd = df > 0 ? df * li.fi : 0;
  const rimW = nv < 0 ? 1 : 1 - nv;
  const rd = dr > 0 ? dr * li.ri * rimW * rimW * 0.9 : 0;

  let r = li.ambR + kd * li.kr + fd * li.fr + rd * li.rr;
  let g = li.ambG + kd * li.kg + fd * li.fg + rd * li.rg;
  let b = li.ambB + kd * li.kb + fd * li.fb + rd * li.rb;
  if (r > 1.9) r = 1.9;
  if (g > 1.9) g = 1.9;
  if (b > 1.9) b = 1.9;

  // Blinn-Phong：半向量 = normalize(L + V)
  let spec = 0;
  if (li.specK > 0) {
    spec = blinn(nx, ny, nz, vx, vy, vz, li.kx, li.ky, li.kz, li.ki, li.power);
    if (li.fi > 0.15) spec += blinn(nx, ny, nz, vx, vy, vz, li.fx, li.fy, li.fz, li.fi, li.power) * 0.6;
    spec *= li.specK;
    if (spec > 1) spec = 1;
  }

  out.r = r;
  out.g = g;
  out.b = b;
  out.spec = spec;
  out.lum = 0.3 * r + 0.59 * g + 0.11 * b;
  out.tint = r > b * 1.1 ? 0 : b > r * 1.1 ? 2 : 1;
  return out;
}

function blinn(
  nx: number,
  ny: number,
  nz: number,
  vx: number,
  vy: number,
  vz: number,
  lx: number,
  ly: number,
  lz: number,
  inten: number,
  power: number,
): number {
  let hx = lx + vx;
  let hy = ly + vy;
  let hz = lz + vz;
  const hl = Math.sqrt(hx * hx + hy * hy + hz * hz) || 1;
  hx /= hl;
  hy /= hl;
  hz /= hl;
  const d = nx * hx + ny * hy + nz * hz;
  if (d <= 0 || inten <= 0) return 0;
  return inten * Math.pow(d, power);
}

/**
 * 视角相关高光（各向异性箔面用）：
 * 把主光的镜面反射向量投到「面内切线基 (u = 面右, v = 面上)」上，
 * 得到高光相对面中心的偏移与强度。调用方拿这个偏移去平移预烘的扫光条，
 * 于是高光会随相机/卡牌转动而滑动，而不是焊死在贴图上。
 */
export interface SheenOut {
  /** 面内右向偏移（-1..1，相对半宽） */
  u: number;
  /** 面内上向偏移（-1..1，相对半高） */
  v: number;
  /** 强度 0..1 */
  a: number;
}

export function createSheenOut(): SheenOut {
  return { u: 0, v: 0, a: 0 };
}

export function sheenAt(
  li: LightRig,
  view: CameraView,
  nx: number,
  ny: number,
  nz: number,
  cx: number,
  cy: number,
  cz: number,
  ux: number,
  uy: number,
  uz: number,
  vx0: number,
  vy0: number,
  vz0: number,
  out: SheenOut,
): SheenOut {
  let vx = view.ex - cx;
  let vy = view.ey - cy;
  let vz = view.ez - cz;
  const vl = Math.sqrt(vx * vx + vy * vy + vz * vz) || 1;
  vx /= vl;
  vy /= vl;
  vz /= vl;

  const nl = nx * li.kx + ny * li.ky + nz * li.kz;
  if (nl <= 0) {
    out.u = 0;
    out.v = 0;
    out.a = 0;
    return out;
  }
  // 反射向量 r = 2(N·L)N − L
  const rx = 2 * nl * nx - li.kx;
  const ry = 2 * nl * ny - li.ky;
  const rz = 2 * nl * nz - li.kz;
  out.u = rx * ux + ry * uy + rz * uz;
  out.v = rx * vx0 + ry * vy0 + rz * vz0;

  const rv = rx * vx + ry * vy + rz * vz;
  out.a = rv > 0 ? Math.pow(rv, 22) : 0;
  return out;
}

/* ------------------------------------------------------------------ *
 * 预烘色板
 * ------------------------------------------------------------------ */

const TINTS = [
  [1.07, 1.0, 0.93],
  [1.0, 1.0, 1.0],
  [0.93, 0.98, 1.09],
];

const STEPS = 16;
const MAX_K = 1.62;

export interface Palette {
  /** 长度 48：tint * STEPS + step */
  luts: string[];
}

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

export function buildPalette(r: number, g: number, b: number): Palette {
  const luts: string[] = new Array(TINTS.length * STEPS);
  for (let t = 0; t < TINTS.length; t += 1) {
    const tint = TINTS[t];
    for (let i = 0; i < STEPS; i += 1) {
      const k = (i / (STEPS - 1)) * MAX_K;
      luts[t * STEPS + i] = `rgb(${clamp255(r * k * tint[0])},${clamp255(g * k * tint[1])},${clamp255(b * k * tint[2])})`;
    }
  }
  return { luts };
}

export function paletteColor(pal: Palette, lum: number, tint: number): string {
  let s = Math.round((lum / MAX_K) * (STEPS - 1));
  if (s < 0) s = 0;
  else if (s > STEPS - 1) s = STEPS - 1;
  const base = tint === 0 ? 0 : tint === 2 ? 2 : 1;
  return pal.luts[base * STEPS + s];
}

/** 贴着纹理面用的「乘算色」：以白色为基，得到中性光照色 */
const WHITE_PAL = buildPalette(255, 255, 255);

export function textureTint(lum: number, tint: number): string {
  return paletteColor(WHITE_PAL, lum, tint);
}

/** 贴图面「压暗」用的 alpha（光照不足时叠一层暗，避免乘算在某些机型上不可用） */
export function textureShadeAlpha(lum: number): number {
  const a = 1 - lum / 1.12;
  return a < 0 ? 0 : a > 0.62 ? 0.62 : a;
}
