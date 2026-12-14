import assert from 'node:assert/strict';
import {
  PASS_LINE,
  SRS_INTERVALS,
  DAILY_LIMIT,
  UNLOCK,
  FOLLOW_READ,
  MODE_POLICY,
  unlockedModes,
  applyAnswer,
  evaluateMastery,
  isDailyLimitReached,
  srsInterval,
} from '../miniprogram/services/study.ts';
import { createProgress } from '../miniprogram/models/progress.ts';

let checks = 0;
function ok(name, fn) {
  fn();
  checks += 1;
  console.log(`  ok ${checks} - ${name}`);
}

const H = 3600 * 1000;
const T0 = 1700000000000;

console.log('study.test');

ok('锁定常量：通过线 60/75/85，SRS 3/5/7 档，每日 60/40/25', () => {
  assert.deepEqual(PASS_LINE, { basic: 0.6, pro: 0.75, master: 0.85 });
  assert.equal(SRS_INTERVALS.basic.length, 3);
  assert.equal(SRS_INTERVALS.pro.length, 5);
  assert.equal(SRS_INTERVALS.master.length, 7);
  assert.deepEqual(DAILY_LIMIT, { basic: 60, pro: 40, master: 25 });
  assert.deepEqual(UNLOCK, { proStreak: 2, proGapHours: 4, masterStreak: 3, masterNeedSpelling: true });
  assert.deepEqual(FOLLOW_READ, { basic: 'off', pro: 'self', master: 'score' });
});

ok('功能矩阵：入门无词性/例句，进阶有拼写提示，精通全开', () => {
  assert.equal(MODE_POLICY.basic.showPos, false);
  assert.equal(MODE_POLICY.basic.showExample, false);
  assert.equal(MODE_POLICY.pro.spelling, 'hint');
  assert.equal(MODE_POLICY.pro.dictation, false);
  assert.equal(MODE_POLICY.master.spelling, 'blank');
  assert.equal(MODE_POLICY.master.dictation, true);
  assert.equal(MODE_POLICY.master.confusable, true);
});

ok('解锁档位：mastery 0/1/2 → 1/2/3 档', () => {
  assert.deepEqual(unlockedModes(0), ['basic']);
  assert.deepEqual(unlockedModes(1), ['basic', 'pro']);
  assert.deepEqual(unlockedModes(2), ['basic', 'pro', 'master']);
});

ok('入门连对 2 次但间隔 1 小时：不解锁进阶', () => {
  let p = createProgress('cet4:ability', T0);
  p = applyAnswer(p, { correct: true, mode: 'basic', now: T0 });
  p = applyAnswer(p, { correct: true, mode: 'basic', now: T0 + 1 * H });
  assert.equal(p.streak, 2);
  assert.equal(p.mastery, 0);
});

ok('入门连对 2 次且间隔 ≥4 小时：解锁进阶', () => {
  let p = createProgress('cet4:ability', T0);
  p = applyAnswer(p, { correct: true, mode: 'basic', now: T0 });
  p = applyAnswer(p, { correct: true, mode: 'basic', now: T0 + 4 * H });
  assert.equal(p.mastery, 1);
});

ok('A2 改动：进阶连对 3 次含拼写不再直接升精通', () => {
  let p = createProgress('cet6:coherent', T0);
  p.mastery = 1;
  p = applyAnswer(p, { correct: true, mode: 'pro', now: T0, spellingCorrect: true });
  p = applyAnswer(p, { correct: true, mode: 'pro', now: T0 + H });
  p = applyAnswer(p, { correct: true, mode: 'pro', now: T0 + 2 * H });
  assert.equal(p.mastery, 1, '精通必须由听写/辨析/造句三项窗口共同决定');
  assert.equal(p.spellingCorrect, true);
});

ok('进阶连对 3 次但从未拼写正确：不解锁精通', () => {
  let p = createProgress('cet6:coherent', T0);
  p.mastery = 1;
  for (let i = 0; i < 3; i++) {
    p = applyAnswer(p, { correct: true, mode: 'pro', now: T0 + i * H });
  }
  assert.equal(p.mastery, 1);
  assert.equal(p.spellingCorrect, false);
});

ok('精通判定阈值：80% / 70% / 70%', () => {
  assert.equal(evaluateMastery({ dictation: 0.8, confusable: 0.7, sentence: 0.7 }), true);
  assert.equal(evaluateMastery({ dictation: 0.79, confusable: 1, sentence: 1 }), false);
  assert.equal(evaluateMastery({ dictation: 1, confusable: 0.69, sentence: 1 }), false);
  assert.equal(evaluateMastery({ dictation: 1, confusable: 1, sentence: 0.69 }), false);
});

ok('答错：连对清零、10 分钟后到期、累计错误 +1', () => {
  let p = createProgress('cet4:ability', T0);
  p = applyAnswer(p, { correct: true, mode: 'basic', now: T0 });
  p = applyAnswer(p, { correct: false, mode: 'basic', now: T0 + 1000 });
  assert.equal(p.streak, 0);
  assert.equal(p.wrong, 1);
  assert.equal(p.nextDueAt, T0 + 1000 + 10 * 60 * 1000);
});

ok('SRS：按连对次数取间隔，超出档位取最后一档', () => {
  assert.equal(srsInterval('basic', 1), 10);
  assert.equal(srsInterval('basic', 2), 1440);
  assert.equal(srsInterval('basic', 9), 4320);
  assert.equal(srsInterval('master', 99), 86400);
});

ok('每日上限判定', () => {
  assert.equal(isDailyLimitReached('basic', 59), false);
  assert.equal(isDailyLimitReached('basic', 60), true);
  assert.equal(isDailyLimitReached('pro', 40), true);
  assert.equal(isDailyLimitReached('master', 25), true);
});

console.log(`study.test PASS (${checks} checks)`);
