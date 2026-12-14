/**
 * 划封口手势：轨迹采样 + 进度 + 提交判定（方案 6.3，参数与 pack-opener interaction 同名）。
 * 纯逻辑，可 Node 测试。
 */
export interface GesturePoint {
  x: number;
  y: number;
}

export interface GestureConfig {
  /** 水平位移阈值（px），超过才算手势开始 */
  activation: number;
  /** 需覆盖卡包宽度的比例才提交 */
  completeFraction: number;
  /** 轨迹采样间距（px） */
  trailStep: number;
  /** 轨迹最大点数 */
  trailMaxPoints: number;
  /** 允许划过的纵向带（相对卡包高度） */
  bandTop: number;
  bandBottom: number;
}

export const DEFAULT_GESTURE: GestureConfig = {
  activation: 8,
  completeFraction: 0.62,
  trailStep: 5,
  trailMaxPoints: 48,
  bandTop: 0.18,
  bandBottom: 0.42,
};

export class CutGesture {
  cfg: GestureConfig;
  trail: GesturePoint[] = [];
  started = false;
  progress = 0;
  private width = 1;
  private top = 0;
  private height = 1;

  constructor(cfg?: Partial<GestureConfig>) {
    this.cfg = { ...DEFAULT_GESTURE, ...(cfg || {}) };
  }

  /** 每次卡包布局变化后调用 */
  setPackRect(width: number, height: number, top: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.top = top;
  }

  reset(): void {
    this.trail = [];
    this.started = false;
    this.progress = 0;
  }

  touchStart(x: number, y: number): void {
    this.reset();
    this.trail.push({ x, y });
  }

  /** 返回 true 表示达到提交比例 */
  touchMove(x: number, y: number): boolean {
    const last = this.trail[this.trail.length - 1];
    if (!last) {
      this.trail.push({ x, y });
      return false;
    }
    const dx = x - last.x;
    const dy = y - last.y;
    if (Math.sqrt(dx * dx + dy * dy) < this.cfg.trailStep) return false;

    const inBand = y >= this.top + this.height * this.cfg.bandTop && y <= this.top + this.height * this.cfg.bandBottom;
    if (!this.started) {
      if (Math.abs(dx) < this.cfg.activation) return false;
      this.started = true;
    }
    if (inBand || this.started) {
      this.trail.push({ x, y });
      if (this.trail.length > this.cfg.trailMaxPoints) this.trail.shift();
    }

    let min = Infinity;
    let max = -Infinity;
    for (const p of this.trail) {
      if (p.x < min) min = p.x;
      if (p.x > max) max = p.x;
    }
    this.progress = Math.min(1, (max - min) / (this.width * this.cfg.completeFraction));
    return this.progress >= 1;
  }

  /** 松手时是否提交 */
  canCommit(): boolean {
    return this.started && this.progress >= 1;
  }
}
