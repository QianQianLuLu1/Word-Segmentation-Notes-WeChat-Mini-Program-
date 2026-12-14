import assert from 'node:assert/strict';
import {
  DICTATION,
  DICTATION_SRS_STEPS,
  dictationStat,
  recordDictation,
  evaluateDictationMastery,
} from '../miniprogram/services/study.ts';
import { createProgress, normalizeProgress } from '../miniprogram/models/progress.ts';

let checks = 0;
function ok(name, fn) {
  fn();
  checks += 1;
  console.log(`  ok ${checks} - ${name}`);
}

const MIN = 60 * 1000;
const T0 = 1700000000000;

console.log('dictation.test');

ok('常量为 A2 口径：窗口 5、通过线 80%、SRS 5 档', () => {
  assert.equal(DICTATION.window, 5);
  assert.equal(DICTATION.passRate, 0.8);
  assert.equal(DICTATION.minAttempts, 5);
  assert.equal(DICTATION_SRS_STEPS.length, 5);
  assert.deepEqual(DICTATION_SRS_STEPS, [10, 1440, 4320, 10080, 21600]);
});

ok('新进度默认带听写字段', () => {
  const p = createProgress('cet4:ability', T0);
  assert.deepEqual(p.dictation, []);
  assert.equal(p.dictationStep, 0);
  assert.equal(p.dictationDueAt, T0);
});

ok('旧数据补齐听写字段', () => {
  const old = { id: 'cet4:ability', count: 1, firstAt: T0, lastAt: T0, mastery: 0, streak: 0, wrong: 0, nextDueAt: T0 + 5, lastCorrectAt: 0, spellingCorrect: false };
  const p = normalizeProgress(old);
  assert.deepEqual(p.dictation, []);
  assert.equal(p.dictationStep, 0);
  assert.equal(p.dictationDueAt, T0 + 5);
});

ok('窗口只保留最近 5 次', () => {
  let p = createProgress('cet4:ability', T0);
  for (let i = 0; i < 7; i++) {
    p = recordDictation(p, i % 2 === 0, T0 + i * MIN);
  }
  assert.equal(p.dictation.length, 5);
  assert.deepEqual(p.dictation, [1, 0, 1, 0, 1]);
});

ok('5 次 4 对 = 80% 达标；3 对不达标', () => {
  let p = createProgress('cet4:ability', T0);
  for (const v of [true, true, true, true, false]) p = recordDictation(p, v, T0);
  const s = dictationStat(p);
  assert.equal(s.attempts, 5);
  assert.equal(s.correct, 4);
  assert.equal(s.rate, 0.8);
  assert.equal(s.passed, true);

  let q = createProgress('cet4:ability', T0);
  for (const v of [true, true, true, false, false]) q = recordDictation(q, v, T0);
  assert.equal(dictationStat(q).passed, false);
});

ok('不足 5 次即使全对也不算达标', () => {
  let p = createProgress('cet4:ability', T0);
  for (let i = 0; i < 4; i++) p = recordDictation(p, true, T0);
  assert.equal(dictationStat(p).passed, false);
});

ok('SRS 5 档：答对逐级推进，答错回退一档', () => {
  let p = createProgress('cet4:ability', T0);
  p = recordDictation(p, true, T0);
  assert.equal(p.dictationStep, 1);
  assert.equal(p.dictationDueAt, T0 + 1440 * MIN);
  for (let i = 0; i < 6; i++) p = recordDictation(p, true, T0 + i * MIN);
  assert.equal(p.dictationStep, 4, '封顶第 5 档');
  assert.equal(p.dictationDueAt, T0 + 5 * MIN + 21600 * MIN);
  p = recordDictation(p, false, T0 + 10 * MIN);
  assert.equal(p.dictationStep, 3);
  assert.equal(p.dictationDueAt, T0 + 10 * MIN + 10080 * MIN);
});

ok('A2 精通：只有听写达标时仍被辨析/造句阻塞', () => {
  let p = createProgress('cet4:ability', T0);
  for (let i = 0; i < 5; i++) p = recordDictation(p, true, T0);
  const m = evaluateDictationMastery(p, false);
  assert.equal(m.dictationPassed, true);
  assert.equal(m.promoted, false);
  assert.deepEqual(m.blockedBy, ['confusable', 'sentence']);

  let q = createProgress('cet4:ability', T0);
  q = recordDictation(q, false, T0);
  const m2 = evaluateDictationMastery(q, false);
  assert.equal(m2.dictationPassed, false);
  assert.deepEqual(m2.blockedBy, ['dictation', 'confusable', 'sentence']);
});

console.log(`dictation.test PASS (${checks} checks)`);
