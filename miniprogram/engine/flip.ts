/** 伪 3D 翻转：scaleX 挤压 + 明暗 + 中点换面（方案 6.4 L1）
 *  自包含，无 import，便于 node 直接测试。 */

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export type FaceSide = 'back' | 'front';

export interface FlipState {
  scaleX: number;
  /** 0.62 - 1.0 的亮度系数 */
  shade: number;
  side: FaceSide;
  /** 侧边暗线强度 0-1 */
  stripe: number;
  /** 翻转进度 0-1 */
  p: number;
}

export function flipState(p: number): FlipState {
  const t = clamp01(p);
  const cos = Math.abs(Math.cos(t * Math.PI));
  const scaleX = Math.max(0.04, cos);
  return {
    scaleX,
    shade: 1 - 0.38 * (1 - cos),
    side: t < 0.5 ? 'back' : 'front',
    stripe: scaleX < 0.25 ? (1 - scaleX / 0.25) * 0.6 : 0,
    p: t,
  };
}

/** L0 竖条透视条数；L2 不缩放只交叉淡入 */
export function stripeCount(tier: 'L0' | 'L1' | 'L2'): number {
  if (tier === 'L0') return 24;
  return 0;
}
