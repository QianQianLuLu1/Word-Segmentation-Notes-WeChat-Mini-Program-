import { createCeremonyScene } from './ceremony';
import type { Scene, SceneOptions } from '../events';

/**
 * 五连抽：原型里的完整五阶段演出（撕口 → 爆开 → 升起 → 翻转 → 定格）。
 * 时间轴、镜头、粒子与降级都在 scenes/ceremony.ts 里，这里只固定模式。
 */
export function createFiveScene(opts: SceneOptions): Scene {
  return createCeremonyScene(opts, 'five');
}
