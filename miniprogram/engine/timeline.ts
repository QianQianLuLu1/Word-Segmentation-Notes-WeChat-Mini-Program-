/**
 * 时间轴：阶段数组 + 毫秒推进 + 倍速 + 直接跳终态。
 * 纯逻辑，无 canvas 依赖，可在 Node 中直接测试。
 */
import type { Ease } from './easing';

export interface PhaseSpec {
  name: string;
  /** 相对演出起点的开始时间（ms） */
  start: number;
  /** 持续时长（ms）；0 表示瞬时事件 */
  dur: number;
  ease?: Ease;
  onEnter?: () => void;
  onUpdate?: (p: number) => void;
  onExit?: () => void;
}

export class Timeline {
  phases: PhaseSpec[] = [];
  t = 0;
  speed = 1;
  ended = false;
  entered: boolean[] = [];
  onPhase?: (name: string, durationMs: number) => void;
  onEnd?: () => void;

  add(spec: PhaseSpec): this {
    this.phases.push(spec);
    this.entered.push(false);
    return this;
  }

  setSpeed(v: number): void {
    this.speed = Math.max(0.25, Math.min(4, v));
  }

  get duration(): number {
    let max = 0;
    for (const p of this.phases) {
      max = Math.max(max, p.start + p.dur);
    }
    return max;
  }

  get finished(): boolean {
    return this.ended;
  }

  update(dtMs: number): void {
    if (this.ended) return;
    this.t += dtMs * this.speed;
    for (let i = 0; i < this.phases.length; i++) {
      const p = this.phases[i];
      if (this.t < p.start) continue;
      if (!this.entered[i]) {
        this.entered[i] = true;
        if (p.onEnter) p.onEnter();
        if (this.onPhase) this.onPhase(p.name, p.dur / this.speed);
      }
      const raw = p.dur <= 0 ? 1 : Math.min(1, (this.t - p.start) / p.dur);
      if (p.onUpdate) p.onUpdate(p.ease ? p.ease(raw) : raw);
    }
    if (this.t >= this.duration && !this.ended) {
      this.ended = true;
      if (this.onEnd) this.onEnd();
    }
  }

  /** 跳到终态：按 start 顺序补齐 onEnter + onUpdate(1) + onExit */
  skipToEnd(): void {
    if (this.ended) return;
    const order = this.phases
      .map((p, i) => ({ p, i }))
      .sort((a, b) => a.p.start - b.p.start || a.i - b.i);
    for (const item of order) {
      const p = item.p;
      if (!this.entered[item.i]) {
        this.entered[item.i] = true;
        if (p.onEnter) p.onEnter();
      }
      if (p.onUpdate) p.onUpdate(1);
      if (p.onExit) p.onExit();
    }
    this.t = this.duration;
    this.ended = true;
    if (this.onEnd) this.onEnd();
  }

  reset(): void {
    this.t = 0;
    this.ended = false;
    this.entered = this.phases.map(() => false);
  }
}
