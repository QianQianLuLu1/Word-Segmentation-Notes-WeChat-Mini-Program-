/**
 * 三档学习模式：纯 TS、无运行时依赖，可在 Node 中直接测试。
 * 对应方案 10.1 / 10.2 / A1 / A2 / A7 / A10（已锁定）。
 */
import type { WordProgress, Mastery } from '../models/progress';

export type StudyMode = 'basic' | 'pro' | 'master';

/** A1：单次通过线 60% / 75% / 85% */
export const PASS_LINE: Record<StudyMode, number> = {
  basic: 0.6,
  pro: 0.75,
  master: 0.85,
};

/** A1：SRS 间隔（分钟），3 / 5 / 7 档 */
export const SRS_INTERVALS: Record<StudyMode, number[]> = {
  basic: [10, 1440, 4320],
  pro: [10, 1440, 4320, 10080, 21600],
  master: [10, 1440, 4320, 10080, 21600, 43200, 86400],
};

/** A7：每日上限 */
export const DAILY_LIMIT: Record<StudyMode, number> = {
  basic: 60,
  pro: 40,
  master: 25,
};

/** A2：解锁门槛 */
export const UNLOCK = {
  /** 入门连续答对 2 次 */
  proStreak: 2,
  /** 两次答对间隔 >= 4 小时 */
  proGapHours: 4,
  /** 进阶连续答对 3 次 */
  masterStreak: 3,
  /** 且至少一次拼写正确 */
  masterNeedSpelling: true,
};

/** A10：跟读为自评，不做机器评分 */
export const FOLLOW_READ: Record<StudyMode, 'off' | 'self' | 'score'> = {
  basic: 'off',
  pro: 'self',
  master: 'score',
};

/** A1：功能矩阵（页面据此渲染，占位页据此说明缺什么） */
export interface ModePolicy {
  label: string;
  showPhonetic: boolean;
  showPos: boolean;
  showExample: boolean;
  wordAudio: boolean;
  followRead: 'off' | 'self' | 'score';
  spelling: 'off' | 'hint' | 'blank';
  dictation: boolean;
  sentence: boolean;
  confusable: boolean;
}

export const MODE_POLICY: Record<StudyMode, ModePolicy> = {
  basic: {
    label: '入门',
    showPhonetic: true,
    showPos: false,
    showExample: false,
    wordAudio: false,
    followRead: 'off',
    spelling: 'off',
    dictation: false,
    sentence: false,
    confusable: false,
  },
  pro: {
    label: '进阶',
    showPhonetic: true,
    showPos: true,
    showExample: true,
    wordAudio: true,
    followRead: 'self',
    spelling: 'hint',
    dictation: false,
    sentence: false,
    confusable: false,
  },
  master: {
    label: '精通',
    showPhonetic: true,
    showPos: true,
    showExample: true,
    wordAudio: true,
    followRead: 'score',
    spelling: 'blank',
    dictation: true,
    sentence: true,
    confusable: true,
  },
};

const HOUR = 3600 * 1000;

export function unlockedModes(mastery: Mastery): StudyMode[] {
  if (mastery >= 2) return ['basic', 'pro', 'master'];
  if (mastery >= 1) return ['basic', 'pro'];
  return ['basic'];
}

export function srsInterval(mode: StudyMode, streak: number): number {
  const list = SRS_INTERVALS[mode];
  const idx = Math.min(Math.max(streak - 1, 0), list.length - 1);
  return list[idx];
}

export interface AnswerInput {
  correct: boolean;
  mode: StudyMode;
  now: number;
  /** 进阶/精通：本次拼写是否正确 */
  spellingCorrect?: boolean;
}

/**
 * 单次作答 → 新进度。
 * 只提升 mastery，不回退；回退由 UI 的“重练”显式写入。
 */
export function applyAnswer(p: WordProgress, input: AnswerInput): WordProgress {
  const next: WordProgress = { ...p, lastAt: input.now };
  if (!input.correct) {
    next.streak = 0;
    next.wrong = p.wrong + 1;
    next.nextDueAt = input.now + 10 * 60 * 1000;
    return next;
  }

  next.streak = p.streak + 1;
  next.lastCorrectAt = input.now;
  next.nextDueAt = input.now + srsInterval(input.mode, next.streak) * 60 * 1000;
  if (input.spellingCorrect) next.spellingCorrect = true;

  // 入门：连续 2 次答对，且两次间隔 >= 4 小时
  if (input.mode === 'basic' && next.streak >= UNLOCK.proStreak) {
    const gapOk = p.lastCorrectAt > 0 && input.now - p.lastCorrectAt >= UNLOCK.proGapHours * HOUR;
    if (gapOk && next.mastery < 1) next.mastery = 1 as Mastery;
  }

  // A2：精通不再由“进阶连对 + 拼写”直接提升，
  // 必须听写/辨析/造句三项窗口同时达标，见 maybePromoteMastery()。

  return next;
}

export interface MasterScores {
  dictation: number;
  confusable: number;
  sentence: number;
}

/** 精通判定：听写 ≥80% 且 辨析 ≥70% 且 造句 ≥70%（近 5 次滑动窗口由调用方汇总） */
export function evaluateMastery(scores: MasterScores): boolean {
  return scores.dictation >= 0.8 && scores.confusable >= 0.7 && scores.sentence >= 0.7;
}

export function isDailyLimitReached(mode: StudyMode, todayCount: number): boolean {
  return todayCount >= DAILY_LIMIT[mode];
}

export function passLine(mode: StudyMode): number {
  return PASS_LINE[mode];
}

/** 听写：近 5 次窗口，≥80% 视为听写达标（A2 的听写分量） */
export const DICTATION = { window: 5, passRate: 0.8, minAttempts: 5 };
/** 听写 SRS 5 档：复用进阶的 5 档间隔（10 分钟 / 1 / 3 / 7 / 15 天） */
export const DICTATION_SRS_STEPS = SRS_INTERVALS.pro;

export interface DictationStat {
  attempts: number;
  correct: number;
  rate: number;
  passed: boolean;
  step: number;
  dueAt: number;
}

export function dictationStat(p: WordProgress): DictationStat {
  const list = (p.dictation || []).slice(-DICTATION.window);
  const correct = list.filter((v) => v === 1).length;
  const rate = list.length ? correct / list.length : 0;
  return {
    attempts: list.length,
    correct,
    rate,
    passed: list.length >= DICTATION.minAttempts && rate >= DICTATION.passRate,
    step: typeof p.dictationStep === 'number' ? p.dictationStep : 0,
    dueAt: typeof p.dictationDueAt === 'number' ? p.dictationDueAt : 0,
  };
}

/** 记录一次听写：写窗口、推进/回退档位、计算下次到期 */
export function recordDictation(p: WordProgress, correct: boolean, now: number): WordProgress {
  const next: WordProgress = { ...p, dictation: (p.dictation || []).slice() };
  next.dictation.push(correct ? 1 : 0);
  if (next.dictation.length > DICTATION.window) next.dictation = next.dictation.slice(-DICTATION.window);
  const step = typeof p.dictationStep === 'number' ? p.dictationStep : 0;
  next.dictationStep = correct
    ? Math.min(step + 1, DICTATION_SRS_STEPS.length - 1)
    : Math.max(0, step - 1);
  next.dictationDueAt = now + DICTATION_SRS_STEPS[next.dictationStep] * 60 * 1000;
  next.lastAt = now;
  return next;
}

export interface DictationMastery {
  dictationPassed: boolean;
  promoted: boolean;
  blockedBy: string[];
}

/**
 * A2 精通判定入口：听写 ≥80%、辨析 ≥70%、造句 ≥70%，各自近 5 次窗口。
 * 三项同时达标才提升 mastery=2；提升后即使后续回落也不清除。
 */
export function evaluateDictationMastery(p: WordProgress, alreadyMastered = false): DictationMastery {
  const mp = masteryProgress(p);
  return {
    dictationPassed: mp.dictation.passed,
    promoted: alreadyMastered || mp.allPassed,
    blockedBy: mp.reasons.map((r) => r.key),
  };
}

/* ------------------------------------------------------------------ *
 * 进阶拼写 / 精通造句 / 易混词辨析：类型、窗口与精通链路
 * A2：听写 ≥80%、辨析 ≥70%、造句 ≥70%，各自近 5 次滑动窗口
 * ------------------------------------------------------------------ */

export type PracticeKind = 'spelling' | 'sentence' | 'confusable';
export type MasteryKey = 'dictation' | 'confusable' | 'sentence';

export const MASTERY = {
  window: 5,
  dictation: 0.8,
  confusable: 0.7,
  sentence: 0.7,
};

export interface WindowStat {
  attempts: number;
  correct: number;
  rate: number;
  passed: boolean;
  needRate: number;
  /** 还差几次才能构成 5 次窗口 */
  needAttempts: number;
}

export function windowStat(list: number[] | undefined, passRate: number): WindowStat {
  const arr = (list || []).slice(-MASTERY.window);
  const attempts = arr.length;
  const correct = arr.filter((v) => v === 1).length;
  const rate = attempts ? correct / attempts : 0;
  return {
    attempts,
    correct,
    rate,
    passed: attempts >= MASTERY.window && rate >= passRate,
    needRate: passRate,
    needAttempts: Math.max(0, MASTERY.window - attempts),
  };
}

/** 记录一次拼写/造句/辨析：写 5 次窗口、更新最近学习时间 */
export function recordPractice(
  p: WordProgress,
  kind: PracticeKind,
  correct: boolean,
  now: number,
): WordProgress {
  const next: WordProgress = { ...p, lastAt: now };
  const list = (p[kind] || []).slice();
  list.push(correct ? 1 : 0);
  next[kind] = list.slice(-MASTERY.window);
  if (kind === 'spelling' && correct) next.spellingCorrect = true;
  return next;
}

/** 跟读自评：仅记录，不参与 A2 */
export function recordFollow(p: WordProgress, likeIt: boolean): WordProgress {
  const next: WordProgress = { ...p };
  const list = (p.follow || []).slice();
  list.push(likeIt ? 1 : 0);
  next.follow = list.slice(-MASTERY.window);
  return next;
}

export interface MasteryReason {
  key: MasteryKey | 'mastered';
  label: string;
  text: string;
}

export interface MasteryProgress {
  dictation: WindowStat & { step: number };
  confusable: WindowStat;
  sentence: WindowStat;
  allPassed: boolean;
  reasons: MasteryReason[];
  /** 是否已经达到过精通（达到后不清除） */
  mastered: boolean;
}

function pct(n: number): string {
  return Math.round(n * 100) + '%';
}

export function masteryProgress(p: WordProgress): MasteryProgress {
  const d = dictationStat(p);
  const dictation: WindowStat & { step: number } = {
    attempts: d.attempts,
    correct: d.correct,
    rate: d.rate,
    passed: d.passed,
    needRate: MASTERY.dictation,
    needAttempts: Math.max(0, MASTERY.window - d.attempts),
    step: d.step,
  };
  const confusable = windowStat(p.confusable, MASTERY.confusable);
  const sentence = windowStat(p.sentence, MASTERY.sentence);
  const reasons: MasteryReason[] = [];
  if (!dictation.passed) {
    reasons.push({
      key: 'dictation',
      label: '听写',
      text:
        `听写 ${dictation.correct}/${dictation.attempts}，需 ${pct(MASTERY.dictation)}` +
        (dictation.needAttempts ? `，还差 ${dictation.needAttempts} 次` : ''),
    });
  }
  if (!confusable.passed) {
    reasons.push({
      key: 'confusable',
      label: '辨析',
      text:
        `辨析 ${confusable.correct}/${confusable.attempts}，需 ${pct(MASTERY.confusable)}` +
        (confusable.needAttempts ? `，还差 ${confusable.needAttempts} 次` : ''),
    });
  }
  if (!sentence.passed) {
    reasons.push({
      key: 'sentence',
      label: '造句',
      text:
        `造句 ${sentence.correct}/${sentence.attempts}，需 ${pct(MASTERY.sentence)}` +
        (sentence.needAttempts ? `，还差 ${sentence.needAttempts} 次` : ''),
    });
  }
  return {
    dictation,
    confusable,
    sentence,
    allPassed: reasons.length === 0,
    reasons,
    mastered: p.mastery >= 2,
  };
}

/** 三项同时达标 → mastery=2；只升不降，降级不清 mastery */
export function maybePromoteMastery(p: WordProgress): WordProgress {
  if (p.mastery >= 2) return p;
  if (!masteryProgress(p).allPassed) return p;
  return { ...p, mastery: 2 as Mastery };
}

/** 拼写判定：忽略大小写与首尾/连续空格 */
export function judgeSpelling(input: string, word: string): boolean {
  const norm = (s: string) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!norm(input)) return false;
  return norm(input) === norm(word);
}

/** 首字母提示：ability → a _ _ _ _ _ _ */
export function spellingHint(word: string): string {
  if (!word) return '';
  return word.charAt(0) + ' ' + new Array(Math.max(word.length - 1, 0)).fill('_').join(' ');
}

/** A7 软上限：到达上限后提示但允许继续（待产品确认） */
export const SOFT_LIMIT = {
  allowContinue: true,
  note: '已达今日上限，可继续练习（A7 未定义超限行为，按软上限处理，待产品确认）',
};
