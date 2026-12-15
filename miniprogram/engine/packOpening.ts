/**
 * 对外门面：playPackOpening({ cards, mode }) —— 对应 pack-opener 的 createPackOpener。
 * target 由 HTMLElement 换成 { canvas, ctx }，其余命令语义与 pack-opener 保持一致。
 */
import { Stage } from './stage';
import { createSingleScene } from './scenes/single';
import { createFiveScene } from './scenes/five';
import type { DrawMode, Scene, StageEvent } from './events';
import type { WordCard } from '../models/word';
import type { QualityTier } from './quality';

export interface PlayPackOpeningOptions {
  canvas: any;
  ctx: any;
  width: number;
  height: number;
  dpr: number;
  cards: WordCard[];
  mode: DrawMode;
  fast?: boolean;
  tier?: QualityTier;
  onEvent?: (e: StageEvent) => void;
  onQualityChange?: (tier: QualityTier) => void;
}

export interface PackOpeningController {
  autoSlice(): void;
  skipToEnd(): void;
  advance(): void;
  setSpeed(multiplier: number): void;
  setEnabled(value: boolean): void;
  touchStart(x: number, y: number): void;
  touchMove(x: number, y: number): void;
  touchEnd(): void;
  pause(): void;
  resume(): void;
  reset(): void;
  destroy(): void;
  readonly finished: boolean;
  readonly tier: QualityTier;
}

export async function playPackOpening(opts: PlayPackOpeningOptions): Promise<PackOpeningController> {
  const emit = opts.onEvent || (() => {});
  const stage = Stage.create({
    canvas: opts.canvas,
    ctx: opts.ctx,
    width: opts.width,
    height: opts.height,
    dpr: opts.dpr,
    tier: opts.tier,
  });

  // 离屏材质工厂：真机用 wx.createOffscreenCanvas；不可用时返回 null，
  // 3D 管线会用几何纯色面兜底（不再有 2D 矢量精灵兜底）。
  const createCanvas = (w: number, h: number): any => {
    try {
      const api = typeof wx !== 'undefined' ? (wx as any) : null;
      if (api && typeof api.createOffscreenCanvas === 'function') {
        return api.createOffscreenCanvas({ type: '2d', width: w, height: h });
      }
    } catch (e) {
      return null;
    }
    return null;
  };

  const sceneOpts = {
    ctx: opts.ctx,
    width: opts.width,
    height: opts.height,
    dpr: opts.dpr,
    cards: opts.cards,
    mode: opts.mode,
    fast: !!opts.fast,
    onEvent: emit,
    createCanvas,
  };
  let scene: Scene = opts.mode === 'five' ? createFiveScene(sceneOpts) : createSingleScene(sceneOpts);
  stage.attach(scene);
  stage.start();
  emit({ type: 'ready' });
  let enabled = true;

  const rebuild = (): void => {
    stage.pause();
    scene.destroy();
    scene = opts.mode === 'five' ? createFiveScene(sceneOpts) : createSingleScene(sceneOpts);
    stage.attach(scene);
    stage.start();
  };

  return {
    autoSlice() {
      scene.autoSlice();
    },
    skipToEnd() {
      scene.skipToEnd();
    },
    advance() {
      scene.advance();
    },
    setSpeed(n: number) {
      scene.setSpeed(n);
    },
    setEnabled(value: boolean) {
      enabled = value;
      if (!value) stage.pause();
      else stage.resume();
    },
    touchStart(x: number, y: number) {
      if (enabled) scene.touchStart(x, y);
    },
    touchMove(x: number, y: number) {
      if (enabled) scene.touchMove(x, y);
    },
    touchEnd() {
      if (enabled) scene.touchEnd();
    },
    pause() {
      stage.pause();
    },
    resume() {
      stage.resume();
    },
    reset() {
      rebuild();
    },
    destroy() {
      stage.destroy();
    },
    get finished() {
      return scene.finished;
    },
    get tier() {
      return stage.tier;
    },
  };
}
