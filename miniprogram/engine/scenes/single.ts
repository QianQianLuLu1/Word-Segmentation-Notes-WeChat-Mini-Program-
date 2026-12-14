import { createCeremonyScene } from './ceremony';
import type { Scene, SceneOptions } from '../events';

/**
 * 单抽：同一套拆卡演出，去掉五张扇形铺开，主角卡直接升起并定格。
 * 时间轴在 ceremony.ts 的 SINGLE_CUE 里单独收短（6.0s）。
 */
export function createSingleScene(opts: SceneOptions): Scene {
  return createCeremonyScene(opts, 'single');
}
