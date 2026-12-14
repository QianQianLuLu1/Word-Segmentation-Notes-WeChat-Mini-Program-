/** 演出编舞常量（方案 6.2）。纯数值 + 纯函数，可 Node 测试。
 *  为保持本模块可被 node 直接加载，这里不 import 其它模块（helper 内联）。 */

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
function outCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}
function outBack(t: number): number {
  const c = 1.2;
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
}

/** 单抽：t=0 为用户提交开包 */
export const SINGLE = {
  burst: 420,
  riseStart: 180,
  riseEnd: 660,
  flipStart: 660,
  flipEnd: 1020,
  landEnd: 1180,
  holdEnd: 1620,
  total: 1730,
};

/** 五连：一次出 5 张（A11） */
export const FIVE = {
  burst: 420,
  dealStart: 570,
  dealRise: 320,
  stagger: 70,
  staggerFast: 50,
  flip: 300,
  flipFast: 200,
  hold: 380,
  holdFast: 180,
  summary: 280,
  count: 5,
};

export function fiveFlipStart(index: number, fast: boolean): number {
  const step = fast ? FIVE.flipFast + FIVE.holdFast : FIVE.flip + FIVE.hold;
  return 890 + index * step;
}

export function fiveTotal(fast: boolean): number {
  const step = fast ? FIVE.flipFast + FIVE.holdFast : FIVE.flip + FIVE.hold;
  return 890 + FIVE.count * step + FIVE.summary;
}

export function fiveDealProgress(t: number, index: number, fast: boolean): number {
  const stagger = fast ? FIVE.staggerFast : FIVE.stagger;
  const start = FIVE.dealStart + index * stagger;
  return clamp01((t - start) / FIVE.dealRise);
}

export interface SingleState {
  gap: number;
  lidX: number;
  lidY: number;
  lidRot: number;
  lidAlpha: number;
  packAlpha: number;
  cardRise: number;
  cardFlip: number;
  cardSquash: number;
  glow: number;
  sheen: number;
}

/**
 * 单抽的连续状态。x/y 为相对卡包宽高的比例，由场景换算成像素。
 */
export function singleStateAt(t: number): SingleState {
  const lid = clamp01(t / SINGLE.burst);
  const rise = clamp01((t - SINGLE.riseStart) / (SINGLE.riseEnd - SINGLE.riseStart));
  const flip = clamp01((t - SINGLE.flipStart) / (SINGLE.flipEnd - SINGLE.flipStart));
  const glow = clamp01((t - SINGLE.flipEnd) / 240);
  const sheen = clamp01((t - SINGLE.landEnd) / 600);
  const land = clamp01((t - SINGLE.landEnd + 160) / 160);
  return {
    gap: clamp01(t / 160),
    lidX: outCubic(lid) * 0.9,
    lidY: -outCubic(lid) * 0.7,
    lidRot: lid * 0.7,
    lidAlpha: 1 - lid * 0.92,
    packAlpha: 1 - clamp01((t - 120) / 300) * 0.85,
    cardRise: outBack(rise),
    cardFlip: flip,
    cardSquash: 1 - Math.sin(land * Math.PI) * 0.035,
    glow,
    sheen,
  };
}
