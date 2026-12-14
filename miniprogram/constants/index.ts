/** 常量聚合出口：所有已锁定数值都从这里取，UI 不写字面量 */
export {
  RARITY_RATE,
  PITY,
  DUPLICATE,
  FIVE_DRAW_COUNT,
  RARITY_ORDER,
  createGachaState,
  highestRarity,
} from '../services/gacha';
export type { GachaState } from '../services/gacha';

export {
  PASS_LINE,
  SRS_INTERVALS,
  DAILY_LIMIT,
  UNLOCK,
  FOLLOW_READ,
  MODE_POLICY,
  unlockedModes,
  evaluateMastery,
  isDailyLimitReached,
} from '../services/study';
export type { StudyMode, ModePolicy } from '../services/study';

export const RARITY_COLOR = {
  N: '#94A3B8',
  R: '#3B82F6',
  SR: '#A855F7',
  SSR: '#F59E0B',
};

export const RARITY_LABEL = {
  N: 'N',
  R: 'R',
  SR: 'SR',
  SSR: 'SSR',
};

/** A9：发音只覆盖高频 1,200 词（脚手架未接音频） */
export const WORD_AUDIO_COVERAGE = 1200;

/** A10：跟读为纯自评，不做 ASR */
export const FOLLOW_READ_LABEL = '自评（录音回放 + 自己打分）';

/** 与方案 6.2 对齐的演出时长（毫秒），引擎与页面共用 */
export const TIMELINE_MS = {
  intro: 150,
  finish: 280,
  burst: 420,
  riseStart: 180,
  riseEnd: 660,
  flipEnd: 1020,
  landEnd: 1180,
  holdEnd: 1620,
  total: 1730,
};
