/**
 * 帧率自测：纯计算模块，页面只负责提供时间戳与 requestAnimationFrame。
 * 测量窗口默认 3 秒；页面不可见时必须停止调用 frame()。
 */
export interface FpsStats {
  frames: number;
  durationMs: number;
  /** 保留 1 位小数 */
  fps: number;
  avgFrameMs: number;
  worstFrameMs: number;
}

export function computeFps(frames: number, durationMs: number, worstFrameMs = 0): FpsStats {
  const count = Math.max(0, Math.floor(Number(frames) || 0));
  const duration = Math.max(0, Number(durationMs) || 0);
  const worst = Math.max(0, Number(worstFrameMs) || 0);
  const fps = duration > 0 ? Math.round((count * 10000) / duration) / 10 : 0;
  const avg = count > 0 && duration > 0 ? Math.round((duration / count) * 10) / 10 : 0;
  return { frames: count, durationMs: Math.round(duration), fps, avgFrameMs: avg, worstFrameMs: Math.round(worst) };
}

export class FpsMeter {
  durationMs: number;
  startedAt = 0;
  frames = 0;
  lastAt = 0;
  worstFrameMs = 0;
  running = false;

  constructor(durationMs = 3000) {
    this.durationMs = Math.max(1, durationMs);
  }

  start(now: number): void {
    this.startedAt = now;
    this.lastAt = now;
    this.frames = 0;
    this.worstFrameMs = 0;
    this.running = true;
  }

  elapsed(now: number): number {
    return this.running ? Math.max(0, now - this.startedAt) : 0;
  }

  /** 记录一帧；返回是否已达到测量窗口 */
  frame(now: number): boolean {
    if (!this.running) return true;
    if (this.lastAt > 0) {
      const delta = now - this.lastAt;
      if (delta > this.worstFrameMs) this.worstFrameMs = delta;
    }
    this.lastAt = now;
    this.frames += 1;
    return now - this.startedAt >= this.durationMs;
  }

  finish(now: number): FpsStats {
    const duration = Math.max(0, now - this.startedAt);
    this.running = false;
    return computeFps(this.frames, duration, this.worstFrameMs);
  }

  stop(): void {
    this.running = false;
  }
}
