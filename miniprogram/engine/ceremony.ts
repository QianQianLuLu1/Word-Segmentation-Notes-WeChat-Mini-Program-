/**
 * 拆卡演出的几何、时间轴、镜头曲线与画质预算。
 *
 * 设计稿坐标系固定为 1080×1920（与 docs/visual-prototype 完全一致），
 * 运行时按画布宽度等比缩放，因此原型里量到的比例可以直接搬过来：
 *   - 卡包 460×702 → 0.655（参考视频实测中位 0.654）
 *   - 卡牌 292×335 → 0.872（参考 0.875）
 *
 * 本文件只含常量与纯函数，不 import canvas / wx，可被 Node 直接加载测试。
 */

export type Tier = 'L0' | 'L1' | 'L2';
export type SceneMode = 'single' | 'five';

/** 对外报告用的三级降级命名：T1 = 高画质，T2 = 中，T3 = 低。 */
export const TIER_LABEL: Record<Tier, string> = { L0: 'T1', L1: 'T2', L2: 'T3' };

export const DESIGN = { w: 1080, h: 1920 };

export const LAYOUT = {
  /** 舞台中轴 */
  cx: 540,
  /** 卡包中心 y */
  packY: 1035,
  packW: 460,
  packH: 702,
  /** 卡牌设计尺寸 */
  cardW: 292,
  cardH: 335,
  /** 扇形位中心 y */
  fanY: 1050,
  /** 主角卡定格中心 y */
  heroY: 1055,
  /** 卡包精灵（含出血）与撕口 */
  spriteW: 520,
  spriteH: 794,
  tearY: 78,
  /** 爆开点 */
  openY: 762,
  /** 扇形水平间距 / 主角放大倍数 */
  fanGap: 160,
  heroScale: 1.95,
};

export const PACK_RATIO = LAYOUT.packW / LAYOUT.packH;
export const CARD_RATIO = LAYOUT.cardW / LAYOUT.cardH;

export interface Span {
  a: number;
  b: number;
}

/** 一条演出的时间轴（单位 ms，相对用户提交开包） */
export interface Cue {
  packIn: Span;
  tear: Span;
  peel: Span;
  burst: number;
  apex: Span;
  fan: Span;
  tighten: Span;
  flip0: number;
  flipStagger: number;
  flipDur: number;
  hero: Span;
  freeze: number;
  end: Span;
  dur: number;
}

const FIVE_CUE: Cue = {
  packIn: { a: 0, b: 620 },
  tear: { a: 1000, b: 1400 },
  peel: { a: 1340, b: 1740 },
  burst: 1720,
  apex: { a: 1800, b: 2620 },
  fan: { a: 2620, b: 3720 },
  tighten: { a: 4550, b: 5020 },
  flip0: 5020,
  flipStagger: 200,
  flipDur: 660,
  hero: { a: 6500, b: 7050 },
  freeze: 7050,
  end: { a: 10860, b: 12400 },
  dur: 12400,
};

/** 单抽没有「五张扇形铺开」，把 S3 压短，其余阶段与五连同构。 */
const SINGLE_CUE: Cue = {
  packIn: { a: 0, b: 620 },
  tear: { a: 900, b: 1250 },
  peel: { a: 1200, b: 1540 },
  burst: 1520,
  apex: { a: 1580, b: 2150 },
  fan: { a: 2150, b: 2420 },
  tighten: { a: 2420, b: 2680 },
  flip0: 2680,
  flipStagger: 0,
  flipDur: 620,
  hero: { a: 3500, b: 4000 },
  freeze: 4000,
  end: { a: 5000, b: 6000 },
  dur: 6000,
};

/** 快速模式：整条时间轴等比压缩，翻转不低于 280ms 以保证看得清。 */
const FAST_SCALE = 0.56;

function scaleSpan(s: Span, k: number): Span {
  return { a: s.a * k, b: s.b * k };
}

function scaleCue(cue: Cue, k: number): Cue {
  return {
    packIn: scaleSpan(cue.packIn, k),
    tear: scaleSpan(cue.tear, k),
    peel: scaleSpan(cue.peel, k),
    burst: cue.burst * k,
    apex: scaleSpan(cue.apex, k),
    fan: scaleSpan(cue.fan, k),
    tighten: scaleSpan(cue.tighten, k),
    flip0: cue.flip0 * k,
    flipStagger: cue.flipStagger * k,
    flipDur: Math.max(280, cue.flipDur * k),
    hero: scaleSpan(cue.hero, k),
    freeze: cue.freeze * k,
    end: scaleSpan(cue.end, k),
    dur: cue.dur * k,
  };
}

export function cueFor(mode: SceneMode, fast: boolean): Cue {
  const base = mode === 'five' ? FIVE_CUE : SINGLE_CUE;
  return fast ? scaleCue(base, FAST_SCALE) : base;
}

export const FIVE = { count: 5, cue: FIVE_CUE };
export const SINGLE = { count: 1, cue: SINGLE_CUE };

export function fiveTotal(fast: boolean): number {
  return cueFor('five', fast).dur;
}

export function singleTotal(fast: boolean): number {
  return cueFor('single', fast).dur;
}

/** 视觉槽位：五连的视觉中心是 slot 2，单抽就是 0。 */
export function heroSlotOf(count: number): number {
  return count >= 5 ? 2 : 0;
}

/** 扇形铺开 / 翻转顺序 [0, 4, 1, 3, 2]：主角最后翻、最后压轴。 */
export function flipSeqOf(count: number): number[] {
  const hero = heroSlotOf(count);
  const seq: number[] = [];
  const half = Math.floor(count / 2);
  for (let d = 0; d < half; d += 1) {
    seq.push(d);
    seq.push(count - 1 - d);
  }
  seq.push(hero);
  return seq;
}

export function flipOrderOf(slot: number, count: number): number {
  const idx = flipSeqOf(count).indexOf(slot);
  return idx < 0 ? 0 : idx;
}

/** 单张卡的翻转起始时间（含错峰） */
export function fiveFlipStart(slot: number, fast: boolean): number {
  const cue = cueFor('five', fast);
  return cue.flip0 + flipOrderOf(slot, FIVE.count) * cue.flipStagger;
}

export function flipStartAt(slot: number, count: number, cue: Cue): number {
  return cue.flip0 + flipOrderOf(slot, count) * cue.flipStagger;
}

/** 绘制顺序：两侧先、主角最后 */
export function paintOrderOf(count: number): number[] {
  return flipSeqOf(count);
}

export interface FanSlot {
  x: number;
  y: number;
  rot: number;
}

export function fanSlot(i: number, count: number, tSec: number): FanSlot {
  const half = (count - 1) / 2;
  const dx = (i - half) * LAYOUT.fanGap;
  const dy = Math.abs(i - half) * 18;
  const rot = (i - half) * 0.088;
  const float = Math.sin(tSec * 1.6 + i * 1.1) * 5;
  return { x: LAYOUT.cx + dx, y: LAYOUT.fanY + dy + float, rot };
}

export interface CardPose {
  x: number;
  y: number;
  rot: number;
  scale: number;
  alpha: number;
}

function lerp(a: number, b: number, p: number): number {
  return a + (b - a) * p;
}

export function easeInOutCubic(t: number): number {
  const p = t < 0 ? 0 : t > 1 ? 1 : t;
  return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
}

function easeOutCubic(t: number): number {
  const p = t < 0 ? 0 : t > 1 ? 1 : t;
  return 1 - Math.pow(1 - p, 3);
}

export function progressIn(span: Span, t: number): number {
  const p = (t - span.a) / (span.b - span.a || 1);
  return p < 0 ? 0 : p > 1 ? 1 : p;
}

/**
 * 第 i 个视觉槽位在 t 时刻的位置。t 为毫秒。
 * 返回 null 表示这张卡还没从包里出来。
 */
export function cardStateAt(i: number, count: number, t: number, cue: Cue): CardPose | null {
  const half = (count - 1) / 2;
  const launch = cue.apex.a + i * 55;
  if (t < launch) return null;

  const tSec = t / 1000;
  const fan = fanSlot(i, count, tSec);
  const apex = {
    x: LAYOUT.cx + (i - half) * 178,
    y: 505 - Math.abs(i - half) * 26,
    rot: (i - half) * 0.24,
    scale: 0.84,
  };
  const start = { x: LAYOUT.cx + (i - half) * 24, y: 782, rot: (i - half) * 0.05, scale: 0.28 };

  let x: number;
  let y: number;
  let rot: number;
  let scale: number;
  let alpha = 1;

  if (t < cue.apex.b) {
    const p = easeOutCubic((t - launch) / (cue.apex.b - launch || 1));
    x = lerp(start.x, apex.x, p);
    y = lerp(start.y, apex.y, p);
    rot = lerp(start.rot, apex.rot, p);
    scale = lerp(start.scale, apex.scale, p);
  } else if (t < cue.fan.b) {
    const p = easeInOutCubic(progressIn(cue.fan, t));
    x = lerp(apex.x, fan.x, p);
    y = lerp(apex.y, fan.y, p);
    rot = lerp(apex.rot, fan.rot, p);
    scale = lerp(apex.scale, 1, p);
  } else {
    x = fan.x;
    y = fan.y;
    rot = fan.rot;
    scale = 1;
  }

  if (t > cue.tighten.a) {
    const p = easeInOutCubic(progressIn(cue.tighten, t));
    const tx = LAYOUT.cx + (i - half) * 146;
    const ty = LAYOUT.fanY + Math.abs(i - half) * 10 + 20;
    x = lerp(x, tx, p);
    y = lerp(y, ty, p);
    rot = lerp(rot, (i - half) * 0.05, p);
  }

  const hero = heroSlotOf(count);
  if (t > cue.hero.a) {
    const p = easeInOutCubic(progressIn(cue.hero, t));
    if (i === hero) {
      scale = lerp(scale, LAYOUT.heroScale, p);
      x = lerp(x, LAYOUT.cx, p);
      y = lerp(y, LAYOUT.heroY, p);
      rot = lerp(rot, 0, p);
    } else {
      const dir = i < hero ? -1 : 1;
      const rank = Math.abs(i - hero);
      x = lerp(x, LAYOUT.cx + dir * (420 + rank * 60), p);
      y = lerp(y, LAYOUT.fanY + 120 + rank * 40, p);
      rot = lerp(rot, dir * 0.22, p);
      scale = lerp(scale, 0.86, p);
      alpha = lerp(1, 0.26, p);
    }
  }

  if (i === hero && t > cue.freeze) {
    const b = (t - cue.freeze) / 1000;
    scale *= 1 + 0.007 * Math.sin(b * 1.5);
    y += Math.sin(b * 1.15) * 5;
  }

  return { x, y, rot, scale, alpha };
}

export interface Camera {
  zoom: number;
  shakeX: number;
  shakeY: number;
  /** 背景层相对镜头运动的滞后系数，形成景深视差 */
  lag: number;
}

export function cameraAt(t: number, cue: Cue, tier: Tier): Camera {
  if (tier === 'L2') return { zoom: 1, shakeX: 0, shakeY: 0, lag: 1 };
  const ramp = easeInOutCubic(progressIn({ a: cue.apex.b, b: cue.freeze }, t));
  let zoom = 1 + 0.045 * ramp;
  if (t > cue.freeze) zoom = 1.045 + 0.01 * progressIn({ a: cue.freeze, b: cue.freeze + 1150 }, t);

  const burstAmp = t > cue.burst ? Math.exp(-(t - cue.burst) * 0.007) : 0;
  const freezeAmp = tier === 'L1' ? 0 : t > cue.freeze ? Math.exp(-(t - cue.freeze) * 0.006) : 0;
  const shakeX = Math.sin(t * 0.093) * 7 * burstAmp + Math.sin(t * 0.061) * 2.4 * freezeAmp;
  const shakeY = Math.cos(t * 0.071) * 6 * burstAmp + Math.cos(t * 0.083) * 2.0 * freezeAmp;
  return { zoom, shakeX, shakeY, lag: 0.62 };
}

export interface FxBudget {
  confetti: number;
  sparks: number;
  ribbons: number;
  dust: number;
  motes: number;
  /** 0 表示不用竖切片，改用 scaleX 翻转 */
  slices: number;
  camera: boolean;
  bloom: number;
}

export function budgetFor(tier: Tier): FxBudget {
  if (tier === 'L0') {
    return { confetti: 220, sparks: 46, ribbons: 10, dust: 34, motes: 26, slices: 26, camera: true, bloom: 1 };
  }
  if (tier === 'L1') {
    return { confetti: 120, sparks: 24, ribbons: 6, dust: 16, motes: 12, slices: 0, camera: true, bloom: 0.7 };
  }
  return { confetti: 60, sparks: 12, ribbons: 3, dust: 0, motes: 0, slices: 0, camera: false, bloom: 0.35 };
}

export interface StageDef {
  key: string;
  en: string;
  t0: number;
  t1: number;
}

/** 五个阶段（外加片尾），时间码由 cue 推导，保证与时间轴同步。 */
export function stagesFor(cue: Cue, count: number): StageDef[] {
  const s2 = cue.fan.a + 380;
  const s3 = cue.flip0 - 70;
  const s4 = cue.freeze;
  return [
    { key: '划口', en: 'SEAL TEAR', t0: 0, t1: cue.burst },
    { key: '碎裂', en: 'BURST', t0: cue.burst, t1: s2 },
    { key: '升起', en: 'RISE', t0: s2, t1: s3 },
    { key: '翻转', en: 'FLIP', t0: s3, t1: s4 },
    { key: '定格', en: 'FREEZE', t0: s4, t1: cue.end.a },
  ];
}

/** 供 UI 展示的节奏摘要 */
export function rhythmOf(cue: Cue): { tear: number; burst: number; spread: number } {
  return {
    tear: Math.round(cue.tear.b - cue.tear.a),
    burst: Math.round(cue.fan.a - cue.burst),
    spread: Math.round(cue.freeze - cue.flip0),
  };
}
