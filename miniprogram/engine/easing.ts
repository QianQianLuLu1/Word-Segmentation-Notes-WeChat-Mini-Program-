/** 缓动函数：数值取自 interaction-design skill 的 timing/easing 规范，改写为 JS */
export type Ease = (t: number) => number;

export const linear: Ease = (t) => t;

/** cubic-bezier(0.16, 1, 0.3, 1) 的近似 */
export const outCubic: Ease = (t) => 1 - Math.pow(1 - t, 3);

export const inOutCubic: Ease = (t) =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

/** cubic-bezier(0.34, 1.56, 0.64, 1)：过冲后回落 */
export const outBack: Ease = (t) => {
  const c = 1.2;
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
};

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a: number, b: number, p: number): number {
  return a + (b - a) * p;
}

/** 0 -> 1 -> 0 的钟形，用于压缩/亮度 */
export function bell(p: number): number {
  return Math.sin(clamp01(p) * Math.PI);
}

/** 区间归一化并夹紧：把 t 映射到 [a,b] 的 0-1 进度 */
export function inv(a: number, b: number, t: number): number {
  if (b === a) return t >= b ? 1 : 0;
  return clamp01((t - a) / (b - a));
}

/** 指数缓出，用于飘带生长 */
export function outExpo(t: number): number {
  const p = clamp01(t);
  return p >= 1 ? 1 : 1 - Math.pow(2, -10 * p);
}
