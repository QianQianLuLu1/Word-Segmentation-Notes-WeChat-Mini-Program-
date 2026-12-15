export type Mastery = 0 | 1 | 2 | 3;

/** 单词级学习进度；mastery 语义见 services/study.ts 的 MASTERY 与 maybePromoteMastery */
export interface WordProgress {
  id: string;
  /** 抽到次数 */
  count: number;
  /** 首次获得时间戳 */
  firstAt: number;
  /** 最近一次复习时间戳 */
  lastAt: number;
  mastery: Mastery;
  /** 连续答对次数 */
  streak: number;
  /** 累计答错次数 */
  wrong: number;
  /** SRS 下次到期时间戳 */
  nextDueAt: number;
  /** 最近一次答对时间戳（用于 4 小时间隔判定） */
  lastCorrectAt: number;
  /** 进阶：是否至少有过一次拼写正确 */
  spellingCorrect: boolean;
  /** 听写最近 5 次窗口，1=正确 0=错误 */
  dictation: number[];
  /** 听写 SRS 档位 0-4（5 档） */
  dictationStep: number;
  /** 听写下次到期时间戳 */
  dictationDueAt: number;
  /** 进阶拼写最近 5 次窗口，1=正确 0=错误 */
  spelling: number[];
  /** 精通造句最近 5 次窗口 */
  sentence: number[];
  /** 精通辨析最近 5 次窗口 */
  confusable: number[];
  /** 跟读自评最近 5 次（仅展示，不参与精通判定） */
  follow: number[];
}

export function createProgress(id: string, now: number): WordProgress {
  return {
    id,
    count: 1,
    firstAt: now,
    lastAt: now,
    mastery: 0,
    streak: 0,
    wrong: 0,
    nextDueAt: now,
    lastCorrectAt: 0,
    spellingCorrect: false,
    dictation: [],
    dictationStep: 0,
    dictationDueAt: now,
    spelling: [],
    sentence: [],
    confusable: [],
    follow: [],
  };
}

/** 兼容旧数据：补齐听写/拼写/造句/辨析/跟读字段 */
export function normalizeProgress(p: WordProgress): WordProgress {
  if (!Array.isArray(p.dictation)) p.dictation = [];
  if (typeof p.dictationStep !== 'number') p.dictationStep = 0;
  if (typeof p.dictationDueAt !== 'number') p.dictationDueAt = p.nextDueAt || 0;
  if (!Array.isArray(p.spelling)) p.spelling = [];
  if (!Array.isArray(p.sentence)) p.sentence = [];
  if (!Array.isArray(p.confusable)) p.confusable = [];
  if (!Array.isArray(p.follow)) p.follow = [];
  return p;
}
