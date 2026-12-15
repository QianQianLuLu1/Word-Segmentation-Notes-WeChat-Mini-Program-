/** 画质分级与帧看门狗：纯逻辑，可 Node 测试 */
export type QualityTier = 'L0' | 'L1' | 'L2';

/** 与 docs/visual-prototype 的三级降级命名对齐：T1 = 高画质，T2 = 中，T3 = 低 */
export const TIER_NAME: Record<QualityTier, 'T1' | 'T2' | 'T3'> = {
  L0: 'T1',
  L1: 'T2',
  L2: 'T3',
};

export function tierName(tier: QualityTier): string {
  return TIER_NAME[tier];
}

const TIERS: QualityTier[] = ['L0', 'L1', 'L2'];

export interface DeviceHint {
  platform?: string;
  /**
   * 取自 getDeviceInfo().benchmarkLevel：官方标注自基础库 3.4.5 起停止维护，
   * 新机型可能返回 -1 或缺失。缺失时按 L1 起步，再由 QualityGuard 按帧耗时动态降级。
   * 换成异步的 wx.getDeviceBenchmarkInfo 会推迟首帧，暂不引入。
   */
  benchmarkLevel?: number;
}

export function pickInitialTier(info: DeviceHint): QualityTier {
  const platform = String(info.platform || '').toLowerCase();
  const level = Number(info.benchmarkLevel);
  if (platform === 'ios') return 'L1';
  if (!isFinite(level) || level < 0) return 'L1';
  if (level >= 30) return 'L0';
  if (level >= 15) return 'L1';
  return 'L2';
}

export class QualityGuard {
  tier: QualityTier;
  samples: number[] = [];
  window: number;
  onChange?: (tier: QualityTier) => void;

  constructor(initial: QualityTier, windowSize = 20) {
    this.tier = initial;
    this.window = windowSize;
  }

  /** 每帧传入本帧耗时（ms）；连续 window 帧均值超阈值则降一级 */
  tick(frameMs: number): QualityTier {
    this.samples.push(frameMs);
    if (this.samples.length > this.window) this.samples.shift();
    if (this.samples.length < this.window) return this.tier;
    let sum = 0;
    for (const s of this.samples) sum += s;
    const avg = sum / this.samples.length;
    const limit = this.tier === 'L0' ? 40 : this.tier === 'L1' ? 55 : Infinity;
    if (avg > limit) this.demote();
    return this.tier;
  }

  demote(): void {
    const i = TIERS.indexOf(this.tier);
    if (i < 0 || i >= TIERS.length - 1) return;
    this.tier = TIERS[i + 1];
    this.samples = [];
    if (this.onChange) this.onChange(this.tier);
  }

  reset(tier?: QualityTier): void {
    if (tier) this.tier = tier;
    this.samples = [];
  }
}
