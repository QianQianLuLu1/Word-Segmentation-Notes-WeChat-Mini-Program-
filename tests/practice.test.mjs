import assert from 'node:assert/strict';
import {
  MASTERY,
  SOFT_LIMIT,
  judgeSpelling,
  masteryProgress,
  maybePromoteMastery,
  recordFollow,
  recordPractice,
  spellingHint,
  windowStat,
} from '../miniprogram/services/study.ts';
import { recordDictation } from '../miniprogram/services/study.ts';
import { createProgress } from '../miniprogram/models/progress.ts';
import { daySeed, pickQueue, shuffleSeeded } from '../miniprogram/services/session.ts';
import { SENTENCE_BANK } from '../miniprogram/pkg-study-master/data/sentences.ts';
import { CONFUSABLE_PAIRS } from '../miniprogram/pkg-study-master/data/confusables.ts';
import { SHARDS } from '../miniprogram/data/index.ts';

let checks = 0;
function ok(name, fn) {
  fn();
  checks += 1;
  console.log(`  ok ${checks} - ${name}`);
}

const T0 = 1700000000000;
const MIN = 60 * 1000;

console.log('practice.test');

const IDS = new Set();
for (const shard of SHARDS) {
  const prefix = shard.level.toLowerCase() + ':';
  for (const w of shard.list.split('\n')) if (w) IDS.add(prefix + w);
}

ok('词库 id 集合可用于校验题目引用', () => {
  assert.equal(IDS.size, 6661);
  assert.ok(IDS.has('cet4:ability'));
});

ok('造句题库：50 题、字段完整、选项唯一、空位唯一、引用有效', () => {
  assert.equal(SENTENCE_BANK.length, 50);
  const ids = new Set();
  for (const item of SENTENCE_BANK) {
    assert.ok(!ids.has(item.id), '重复题号 ' + item.id);
    ids.add(item.id);
    assert.equal(item.options.length, 3, item.id + ' 需要 3 个选项');
    assert.equal(new Set(item.options).size, 3, item.id + ' 选项重复');
    assert.ok(item.answer >= 0 && item.answer < 3, item.id + ' answer 越界');
    assert.ok((item.text.match(/___/g) || []).length === 1, item.id + ' 必须有且只有一个空位');
    assert.ok(item.why && item.why.length >= 6, item.id + ' 缺少原创解析');
    assert.ok(IDS.has(item.wordId), item.id + ' 引用不存在的词 ' + item.wordId);
    // 题干不能直接出现正确选项，避免答案泄露
    assert.ok(!item.text.toLowerCase().includes(item.options[item.answer].toLowerCase()), item.id + ' 题干泄露答案');
  }
});

ok('造句题库：正确答案覆盖多种连接词，非单一模板', () => {
  const kinds = new Set(SENTENCE_BANK.map((i) => i.options[i.answer].toLowerCase()));
  assert.ok(kinds.size >= 8, '连接词种类 ' + kinds.size);
});

ok('辨析词对：引用有效、id 唯一、分数达标、两侧不同词', () => {
  assert.ok(CONFUSABLE_PAIRS.length >= 800, '词对数量 ' + CONFUSABLE_PAIRS.length);
  const seen = new Set();
  for (const p of CONFUSABLE_PAIRS) {
    assert.ok(IDS.has(p.a), '不存在的词 ' + p.a);
    assert.ok(IDS.has(p.b), '不存在的词 ' + p.b);
    assert.notEqual(p.a, p.b, p.id);
    assert.ok(p.score >= 0.55 && p.score <= 1, p.id + ' 分数异常 ' + p.score);
    assert.ok(p.pos && p.pos.length > 0, p.id + ' 缺词性');
    const key = [p.a, p.b].sort().join('|');
    assert.ok(!seen.has(key), '重复词对 ' + key);
    seen.add(key);
  }
});

ok('拼写判定：忽略大小写与空格，拒绝空输入', () => {
  assert.equal(judgeSpelling('Ability', 'ability'), true);
  assert.equal(judgeSpelling('  ability  ', 'ability'), true);
  assert.equal(judgeSpelling('abilitty', 'ability'), false);
  assert.equal(judgeSpelling('   ', 'ability'), false);
});

ok('首字母提示：保留首字母与长度', () => {
  assert.equal(spellingHint('ability'), 'a _ _ _ _ _ _');
  assert.equal(spellingHint('a'), 'a ');
});

ok('5 次窗口：不足 5 次不算通过，超过 5 次只保留最近 5 次', () => {
  let p = createProgress('cet4:ability', T0);
  for (let i = 0; i < 4; i++) p = recordPractice(p, 'confusable', true, T0 + i * MIN);
  assert.equal(p.confusable.length, 4);
  assert.equal(windowStat(p.confusable, 0.7).passed, false);
  for (let i = 0; i < 4; i++) p = recordPractice(p, 'confusable', false, T0 + (5 + i) * MIN);
  assert.equal(p.confusable.length, 5);
  assert.equal(p.confusable.join(''), '10000');
  assert.equal(windowStat(p.confusable, 0.7).passed, false);
});

ok('跟读自评只写 follow 窗口，不参与 A2', () => {
  let p = createProgress('cet4:ability', T0);
  p = recordFollow(p, true);
  p = recordFollow(p, true);
  assert.deepEqual(p.follow, [1, 1]);
  assert.equal(masteryProgress(p).dictation.attempts, 0);
});

ok('A2 精通：三项窗口同时达标才提升 mastery=2', () => {
  let p = createProgress('cet4:ability', T0);
  for (let i = 0; i < 5; i++) p = recordDictation(p, true, T0 + i * MIN);
  for (let i = 0; i < 5; i++) p = recordPractice(p, 'confusable', true, T0 + i * MIN);
  for (let i = 0; i < 4; i++) p = recordPractice(p, 'sentence', true, T0 + i * MIN);
  let mp = masteryProgress(p);
  assert.equal(mp.allPassed, false);
  assert.equal(maybePromoteMastery(p).mastery, 0, '造句只有 4 次，不应提升');

  p = recordPractice(p, 'sentence', true, T0 + 4 * MIN);
  mp = masteryProgress(p);
  assert.equal(mp.allPassed, true);
  assert.equal(mp.reasons.length, 0);
  p = maybePromoteMastery(p);
  assert.equal(p.mastery, 2);
});

ok('阈值边界：听写 4/5=80% 通过，3/5=60% 不通过，造句 4/5=80% 通过', () => {
  let p = createProgress('cet4:ability', T0);
  for (let i = 0; i < 4; i++) p = recordDictation(p, true, T0 + i * MIN);
  p = recordDictation(p, false, T0 + 4 * MIN);
  assert.equal(windowStat(p.dictation, MASTERY.dictation).passed, true, '4/5=80% 应通过');

  let bad = createProgress('cet4:ability', T0);
  for (let i = 0; i < 3; i++) bad = recordDictation(bad, true, T0 + i * MIN);
  for (let i = 0; i < 2; i++) bad = recordDictation(bad, false, T0 + (3 + i) * MIN);
  assert.equal(windowStat(bad.dictation, MASTERY.dictation).passed, false, '3/5=60% 不应通过');

  let q = createProgress('cet4:ability', T0);
  for (let i = 0; i < 4; i++) q = recordPractice(q, 'sentence', true, T0 + i * MIN);
  q = recordPractice(q, 'sentence', false, T0 + 4 * MIN);
  assert.equal(windowStat(q.sentence, 0.7).passed, true, '80% ≥ 70% 应通过');
});

ok('降级：已精通后窗口回落，mastery 仍保持 2', () => {
  let p = createProgress('cet4:ability', T0);
  for (let i = 0; i < 5; i++) p = recordDictation(p, true, T0 + i * MIN);
  for (let i = 0; i < 5; i++) p = recordPractice(p, 'confusable', true, T0 + i * MIN);
  for (let i = 0; i < 5; i++) p = recordPractice(p, 'sentence', true, T0 + i * MIN);
  p = maybePromoteMastery(p);
  assert.equal(p.mastery, 2);
  for (let i = 0; i < 5; i++) {
    p = recordDictation(p, false, T0 + i * MIN);
    p = recordPractice(p, 'confusable', false, T0 + i * MIN);
    p = recordPractice(p, 'sentence', false, T0 + i * MIN);
  }
  p = maybePromoteMastery(p);
  assert.equal(p.mastery, 2, '降级不清 mastery');
  const mp = masteryProgress(p);
  assert.equal(mp.mastered, true);
  assert.equal(mp.reasons.length, 3);
});

ok('软上限：允许继续，文案明确标注待确认', () => {
  assert.equal(SOFT_LIMIT.allowContinue, true);
  assert.ok(SOFT_LIMIT.note.includes('软上限'));
  assert.ok(SOFT_LIMIT.note.includes('待产品确认'));
});

ok('队列：到期优先，未学过其次，可排除、可复现', () => {
  const now = T0;
  const pool = ['a', 'b', 'c', 'd'].map((w) => ({ id: 'cet4:' + w, word: w }));
  const progress = {
    'cet4:a': { nextDueAt: now + MIN },
    'cet4:b': { nextDueAt: now - MIN },
    'cet4:c': { nextDueAt: now - 2 * MIN },
  };
  const q = pickQueue('pro', 4, now, progress, pool, ['cet4:d']);
  assert.deepEqual(q, ['cet4:c', 'cet4:b', 'cet4:a']);
  assert.deepEqual(pickQueue('pro', 4, now, progress, pool, ['cet4:d']), q);
});

ok('洗牌：同种子一致，不同种子不同', () => {
  const list = Array.from({ length: 20 }, (_, i) => i);
  assert.deepEqual(shuffleSeeded(list, 7), shuffleSeeded(list, 7));
  assert.notDeepEqual(shuffleSeeded(list, 7), shuffleSeeded(list, 8));
  assert.equal(daySeed(Date.UTC(2026, 11, 14, 12)), 20261214);
});

console.log(`practice.test PASS (${checks} checks)`);
