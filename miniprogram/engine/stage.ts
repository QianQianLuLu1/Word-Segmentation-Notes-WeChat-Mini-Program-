import { QualityGuard, pickInitialTier } from './quality';
import type { QualityTier } from './quality';
import type { Scene } from './events';

export interface StageInit {
  canvas: any;
  ctx: any;
  width: number;
  height: number;
  dpr: number;
  tier?: QualityTier;
}

function now(): number {
  try {
    return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
  } catch (e) {
    return Date.now();
  }
}

/** 官方限制：Canvas 2D 画布单边最大 1365px，超出会渲染异常甚至白屏。 */
const MAX_CANVAS_EDGE = 1365;

export class Stage {
  canvas: any;
  ctx: any;
  width: number;
  height: number;
  dpr: number;
  guard: QualityGuard;
  scene: Scene | null = null;
  running = false;
  rafId: any = 0;
  lastTs = 0;
  shakeT = 0;
  shakeStrength = 0;
  frameCost = 0;

  private constructor(init: StageInit) {
    this.canvas = init.canvas;
    this.ctx = init.ctx;
    this.width = init.width;
    this.height = init.height;
    this.dpr = this.fitDpr(Math.min(init.dpr || 1, 2));
    this.guard = new QualityGuard(init.tier || 'L1');
    this.guard.onChange = (tier) => {
      if (this.scene) this.scene.onQualityChange(tier);
    };
    this.applySize();
  }

  static create(init: StageInit): Stage {
    return new Stage(init);
  }

  static pickTier(info: { platform?: string; benchmarkLevel?: number }): QualityTier {
    return pickInitialTier(info);
  }

  /**
   * 按 Canvas 单边 1365px 上限反算有效 dpr。
   * 逻辑尺寸（this.width / this.height，1080×1920 设计坐标）保持不变，只降低后备缓冲区分辨率，
   * 绘制代码仍按逻辑坐标书写，视觉上等比缩放、布局与命中区域不变。
   * 例：平板横屏 1024 宽 × dpr 2 = 2048 超限，会被压到 1365/1024 ≈ 1.33。
   */
  private fitDpr(dpr: number): number {
    const w = Math.max(1, this.width);
    const h = Math.max(1, this.height);
    const fit = Math.min(MAX_CANVAS_EDGE / w, MAX_CANVAS_EDGE / h);
    return Math.max(0.5, Math.min(dpr, fit));
  }

  applySize(): void {
    const canvas = this.canvas;
    canvas.width = Math.round(this.width * this.dpr);
    canvas.height = Math.round(this.height * this.dpr);
    if (this.ctx.scale) this.ctx.scale(this.dpr, this.dpr);
  }

  attach(scene: Scene): void {
    this.scene = scene;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTs = 0;
    const canvas = this.canvas;
    const loop = (ts: number) => {
      if (!this.running) return;
      const dt = this.lastTs ? Math.min(50, ts - this.lastTs) : 16;
      this.lastTs = ts;
      const t0 = now();
      if (this.scene) {
        this.scene.update(dt);
        const ctx = this.ctx;
        ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        ctx.clearRect(0, 0, this.width, this.height);
        if (this.shakeT > 0) {
          this.shakeT = Math.max(0, this.shakeT - dt);
          const k = this.shakeStrength * (this.shakeT / 260);
          ctx.translate((Math.random() - 0.5) * k * 10, (Math.random() - 0.5) * k * 10);
        }
        this.scene.draw(ctx, this.guard.tier);
      }
      this.frameCost = now() - t0;
      this.guard.tick(this.frameCost);
      if (this.running) this.schedule(loop);
    };
    this.schedule(loop);
  }

  private schedule(loop: (ts: number) => void): void {
    if (this.canvas && typeof this.canvas.requestAnimationFrame === 'function') {
      this.rafId = this.canvas.requestAnimationFrame(loop);
    } else {
      this.rafId = setTimeout(() => loop(now()), 16);
    }
  }

  pause(): void {
    this.running = false;
    try {
      if (this.canvas && typeof this.canvas.cancelAnimationFrame === 'function') {
        this.canvas.cancelAnimationFrame(this.rafId);
      } else {
        clearTimeout(this.rafId);
      }
    } catch (e) {
      // ignore
    }
    this.rafId = 0;
    this.lastTs = 0;
  }

  resume(): void {
    if (!this.running) this.start();
  }

  shake(strength = 0.35): void {
    this.shakeT = 260;
    this.shakeStrength = strength;
  }

  destroy(): void {
    this.pause();
    if (this.scene) {
      this.scene.destroy();
      this.scene = null;
    }
  }

  get tier(): QualityTier {
    return this.guard.tier;
  }
}
