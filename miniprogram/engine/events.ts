import type { WordCard } from '../models/word';
import type { QualityTier } from './quality';

export type StageEventType =
  | 'ready'
  | 'interactionStart'
  | 'tick'
  | 'committed'
  | 'retracted'
  | 'opened'
  | 'phase'
  | 'impact'
  | 'cardRevealed'
  | 'allRevealed'
  | 'revealed'
  | 'done'
  | 'error';

export interface StageEvent {
  type: StageEventType;
  name?: string;
  durationMs?: number;
  index?: number;
  progress?: number;
  skipped?: boolean;
  message?: string;
}

export type DrawMode = 'single' | 'five';

export interface SceneOptions {
  ctx: any;
  width: number;
  height: number;
  dpr: number;
  cards: WordCard[];
  mode: DrawMode;
  fast: boolean;
  onEvent: (e: StageEvent) => void;
  /** 离屏画布工厂（真机传 wx.createOffscreenCanvas；测试可传 mock） */
  createCanvas?: (w: number, h: number) => any;
}

export interface Scene {
  update(dt: number): void;
  draw(ctx: any, tier: QualityTier): void;
  touchStart(x: number, y: number): void;
  touchMove(x: number, y: number): void;
  touchEnd(): void;
  autoSlice(): void;
  skipToEnd(): void;
  advance(): void;
  setSpeed(v: number): void;
  reset(): void;
  destroy(): void;
  onQualityChange(tier: QualityTier): void;
  readonly finished: boolean;
}
