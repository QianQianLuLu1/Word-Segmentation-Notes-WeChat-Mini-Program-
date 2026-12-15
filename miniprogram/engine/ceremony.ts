/**
 * 拆卡演出的几何、时间轴、相机曲线与画质预算。
 *
 * 设计稿坐标系固定为 1080×1920；3D 世界坐标以设计稿中心为原点，
 * y 向上（worldY = 960 - designY），z 朝向相机。
 *   - 卡包 460×702×56 → 0.655 比例，厚度约 1/12.5 包高（参考视频实测中位 0.654）
 *   - 卡牌 292×335×5 → 0.872 比例
 *
 * 本文件只含常量与纯函数，不 import canvas / wx，可被 Node 直接加载测试。
 */
import type { CameraRig } from './three/camera';

const DEG = Math.PI / 180;

export type Tier = 'L0' | 'L1' | 'L2';
export type SceneMode = 'single' | 'five';

/** 对外报告用的三级降级命名：T1 = 高画质，T2 = 中，T3 = 低。 */
export const TIER_LABEL: Record<Tier, string> = { L0: 'T1', L1: 'T2', L2: 'T3' };

export const DESIGN = { w: 1080, h: 1920 };

export const LAYOUT = {
  /** 舞台中轴（设计坐标） */
  cx: 540,
  /** 卡包中心 y（设计坐标） */
  packY: 1035,
  packW: 460,
  packH: 702,
  /** 卡包厚度 / 卡牌厚度（世界像素） */
  packDepth: 56,
  cardDepth: 8,
  /** 卡牌设计尺寸 */
  cardW: 292,
  cardH: 335,
  /** 扇形位中心 y（设计坐标） */
  fanY: 1050,
  /** 主角卡定格中心 y（设计坐标） */
  heroY: 1105,
  /** 卡包精灵与撕口（沿用 2D 版的量测值） */
  spriteW: 520,
  spriteH: 794,
  tearY: 110,
  /** 爆开点（设计坐标） */
  openY: 762,
  /** 扇形水平间距（世界像素） */
  fanGap: 112,
  heroScale: 2.0,
  /** 地面世界高度（= 卡包静止时下缘再下 5px，接触阴影贴脚） */
  groundY: -356,
};

export const PACK_RATIO = LAYOUT.packW / LAYOUT.packH;
export const CARD_RATIO = LAYOUT.cardW / LAYOUT.cardH;

/** 设计坐标 y → 世界 y */
export function worldY(designY: number): number {
  return DESIGN.h * 0.5 - designY;
}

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

/** 第 i 张卡在世界空间的位姿（t 为毫秒；返回 null 表示还没从包里出来） */
export interface CardPose {
  x: number;
  y: number;
  z: number;
  roll: number;
  yaw: number;
  pitch: number;
  scale: number;
  alpha: number;
}

const poseScratch: CardPose = { x: 0, y: 0, z: 0, roll: 0, yaw: 0, pitch: 0, scale: 1, alpha: 1 };

/** 复用同一个对象，避免每帧每卡各建一个（调用方用完即弃） */
export function cardPoseAt(i: number, count: number, t: number, cue: Cue): CardPose | null {
  const half = (count - 1) / 2;
  const launch = cue.apex.a + i * 55;
  if (t < launch) return null;

  const tSec = t / 1000;
  // 出包口：卡包撕口线位置（世界坐标）
  const mouthY = worldY(LAYOUT.packY) + LAYOUT.packH / 2 - LAYOUT.tearY;
  const start = { x: (i - half) * 20, y: mouthY - 40, z: -40, scale: 0.3, roll: (i - half) * 0.05 };
  const apex = {
    x: (i - half) * 176,
    y: worldY(575) - Math.abs(i - half) * 26,
    z: -Math.abs(i - half) * 30,
    scale: 0.84,
    roll: (i - half) * 0.2,
  };
  // 扇形：沿一段圆弧铺开，中间那张最近（z 最大），两侧向后收
  const fan = {
    x: (i - half) * LAYOUT.fanGap,
    y: worldY(LAYOUT.fanY) + Math.abs(i - half) * 14 + Math.sin(tSec * 1.6 + i * 1.1) * 6,
    z: -Math.abs(i - half) * 62,
    scale: 1,
    roll: (i - half) * 0.085,
  };

  let x: number;
  let y: number;
  let z: number;
  let roll: number;
  let scale: number;
  let alpha = 1;

  if (t < cue.apex.b) {
    const p = easeOutCubic((t - launch) / (cue.apex.b - launch || 1));
    x = lerp(start.x, apex.x, p);
    y = lerp(start.y, apex.y, p);
    z = lerp(start.z, apex.z, p);
    roll = lerp(start.roll, apex.roll, p);
    scale = lerp(start.scale, apex.scale, p);
  } else if (t < cue.fan.b) {
    const p = easeInOutCubic(progressIn(cue.fan, t));
    x = lerp(apex.x, fan.x, p);
    y = lerp(apex.y, fan.y, p);
    z = lerp(apex.z, fan.z, p);
    roll = lerp(apex.roll, fan.roll, p);
    scale = lerp(apex.scale, fan.scale, p);
  } else {
    x = fan.x;
    y = fan.y;
    z = fan.z;
    roll = fan.roll;
    scale = fan.scale;
  }

  if (t > cue.tighten.a) {
    const p = easeInOutCubic(progressIn(cue.tighten, t));
    const tx = (i - half) * 140;
    const ty = worldY(LAYOUT.fanY) + Math.abs(i - half) * 10 - 20;
    x = lerp(x, tx, p);
    y = lerp(y, ty, p);
    z = lerp(z, -Math.abs(i - half) * 44, p);
    roll = lerp(roll, (i - half) * 0.05, p);
  }

  const hero = heroSlotOf(count);
  if (t > cue.hero.a) {
    const p = easeInOutCubic(progressIn(cue.hero, t));
    if (i === hero) {
      scale = lerp(scale, LAYOUT.heroScale, p);
      x = lerp(x, 0, p);
      y = lerp(y, worldY(LAYOUT.heroY), p);
      roll = lerp(roll, 0, p);
      z = lerp(z, 0, p);
    } else {
      const dir = i < hero ? -1 : 1;
      const rank = Math.abs(i - hero);
      x = lerp(x, dir * (352 + rank * 54), p);
      y = lerp(y, worldY(LAYOUT.fanY + 120 + rank * 40), p);
      z = lerp(z, -300 - rank * 60, p);
      roll = lerp(roll, dir * 0.22, p);
      scale = lerp(scale, 0.86, p);
      // 非主角卡不再淡到 0.26（会读成磨砂玻璃/半透明），改为 0.58 + 卡间投影
      alpha = lerp(1, 0.58, p);
    }
  }

  if (i === hero && t > cue.freeze) {
    const b = (t - cue.freeze) / 1000;
    scale *= 1 + 0.007 * Math.sin(b * 1.5);
    y += Math.sin(b * 1.15) * 6;
  }

  // 落位弹簧 + 次级运动：扇形铺开结束后来一次 4% 的过冲回正，
  // 同时叠一点 roll 的阻尼摆动 —— 卡片像被「放」在桌上而不是插值停住。
  // 只影响姿态，不碰时间轴与事件。
  if (t > cue.fan.b) {
    const dt = (t - cue.fan.b) / 1000;
    if (dt < 1.5) {
      const e = Math.exp(-dt * 4.2);
      scale *= 1 + 0.042 * e * Math.sin(dt * 17);
      roll += 0.05 * e * Math.sin(dt * 21 + 0.6);
      y += 5 * e * Math.sin(dt * 15 + 1.1);
    }
  }

  poseScratch.x = x;
  poseScratch.y = y;
  poseScratch.z = z;
  poseScratch.roll = roll;
  // 扇面里两侧的卡向内转，形成「手握一把牌」的弧
  poseScratch.yaw = -(i - half) * 0.165;
  poseScratch.pitch = -0.04 - Math.abs(i - half) * 0.012;
  poseScratch.scale = scale;
  poseScratch.alpha = alpha;
  return poseScratch;
}

/**
 * 翻转角：0 → 2π 的整圈 3D 自转（与 2D 基线「飞出来时正面朝上、翻转阶段转一整圈」一致）。
 * 中途 90° / 270° 会真正侧掠成一条边，180° 翻到背面 —— 这是靠几何画出来的，不是 scaleX 压扁。
 */
export function flipYawAt(fraw: number): number {
  return Math.PI * 2 * easeInOutCubic(fraw);
}

export interface FxBudget {
  confetti: number;
  sparks: number;
  ribbons: number;
  motes: number;
  /** 正面纹理网格上限（8 / 4 / 2） */
  mesh: number;
  /** 卡包侧壁法线分组数 */
  groups: number;
  /** 地面阴影层数（0 = 关） */
  shadow: number;
  /** 卡包内腔与撕裂截面（T3 关） */
  cavity: boolean;
  camera: boolean;
  bloom: number;
}

export function budgetFor(tier: Tier): FxBudget {
  if (tier === 'L0') {
    return { confetti: 220, sparks: 46, ribbons: 10, motes: 26, mesh: 6, groups: 5, shadow: 3, cavity: true, camera: true, bloom: 1 };
  }
  if (tier === 'L1') {
    return { confetti: 120, sparks: 24, ribbons: 6, motes: 12, mesh: 4, groups: 4, shadow: 2, cavity: true, camera: true, bloom: 0.7 };
  }
  return { confetti: 60, sparks: 12, ribbons: 3, motes: 0, mesh: 2, groups: 3, shadow: 0, cavity: false, camera: false, bloom: 0.35 };
}

/**
 * 相机机位：推近 + 轻微环绕 + 俯仰 + 落位震动。
 * T3 不关 3D，只关「镜头运动」（保持固定机位，运动在目标物体上）。
 */
export function cameraRigAt(t: number, cue: Cue, tier: Tier): CameraRig {
  const rig: CameraRig = {
    dist: 2380,
    yaw: 0,
    pitch: 8 * DEG,
    roll: 0,
    fovY: 38 * DEG,
    targetX: 0,
    targetY: worldY(1000),
    targetZ: 0,
    shakeX: 0,
    shakeY: 0,
  };
  if (tier === 'L2') return rig;

  const push = easeInOutCubic(progressIn({ a: cue.tear.a, b: cue.freeze }, t));
  // 推近：静位 2380 → 定格 2060（比旧版多推 70，增强「镜头进来」的空间感）
  rig.dist = 2380 - 320 * push;
  // 环绕：开场略偏右，落位时回正并轻微反向
  rig.yaw = (-3.4 + 6.2 * push + Math.sin(t * 0.00042) * 0.6) * DEG;
  rig.pitch = (8.4 + 2.6 * push) * DEG;

  if (t > cue.burst) {
    const amp = Math.exp(-(t - cue.burst) * 0.0065);
    rig.shakeX = Math.sin(t * 0.093) * 26 * amp;
    rig.shakeY = Math.cos(t * 0.071) * 22 * amp;
    rig.roll = Math.sin(t * 0.081) * 0.012 * amp;
  }
  // 轻微手持：低频 3px 漂移，静止帧也不「焊死」（不是抖动，是呼吸）
  rig.shakeX += Math.sin(t * 0.00115 + 1.2) * 3.4;
  rig.shakeY += Math.cos(t * 0.00147 + 0.4) * 2.6;
  rig.roll += Math.sin(t * 0.00093) * 0.0016;
  if (tier === 'L0' && t > cue.freeze) {
    const amp = Math.exp(-(t - cue.freeze) * 0.0055);
    rig.shakeX += Math.sin(t * 0.061) * 9 * amp;
    rig.shakeY += Math.cos(t * 0.083) * 8 * amp;
  }
  return rig;
}

/** 卡包倾角：出场时略微侧身，撕开时回正，爆开后翻倒 */
export function packTiltAt(t: number, cue: Cue): { yaw: number; pitch: number; dx: number; dy: number; dz: number } {
  const inP = progressIn(cue.packIn, t);
  const yaw = (-5.5 + 4.5 * inP) * DEG + Math.sin(t * 0.0007) * 1.2 * DEG;
  const pitch = (-1.6 + 1.0 * inP) * DEG;
  let dy = (1 - easeOutCubic(inP)) * -180;
  let dz = 0;
  let dx = 0;
  if (t > cue.burst) {
    const p = easeInOutCubic(progressIn({ a: cue.burst, b: cue.burst + 900 }, t));
    dy -= p * 120;
    dz -= p * 260;
  }
  return { yaw, pitch, dx, dy, dz };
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
