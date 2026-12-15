#!/usr/bin/env node
/**
 * A12 种子卡校验（主包 300 张，按词频前 300）：
 * - 数量 / 唯一性 / 必填字段 / 体积上限
 * - 与全量索引同 id、同稀有度、同难度分
 * - 取词规则：按词频 rank 升序前 300
 */
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SEED_SHARD, SEED_COUNT } from '../miniprogram/data/seed.ts';
import { decodeShard } from '../miniprogram/models/word.ts';
import { SHARDS } from '../miniprogram/data/index.ts';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
let passed = 0;
function ok(name, fn) {
  fn();
  passed += 1;
  console.log(`  ok ${passed} - ${name}`);
}

const cards = decodeShard(SEED_SHARD);
const report = JSON.parse(readFileSync(join(ROOT, 'data-source/build-report.json'), 'utf8'));
const reportById = new Map(report.words.map((w) => [w.id, w]));

// 全量索引：id -> { level, rarity }（稀有度来自分片 codes，与运行期一致）
const indexCards = new Map();
for (const shard of SHARDS) {
  const words = shard.list.split('\n');
  for (let i = 0; i < words.length; i++) {
    if (!words[i]) continue;
    const id = `${String(shard.level).toLowerCase()}:${words[i]}`;
    const code = shard.codes.charAt(i);
    const rarity = code === 'n' ? 'N' : code === 'r' ? 'R' : code === 's' ? 'SR' : 'SSR';
    indexCards.set(id, { level: shard.level, rarity });
  }
}

console.log('seed.test (A12 种子卡)');

ok('数量为 300，且 SEED_COUNT 与数据一致', () => {
  assert.equal(SEED_COUNT, 300);
  assert.equal(cards.length, 300);
});

ok('id 唯一、词条不重复', () => {
  const ids = new Set(cards.map((c) => c.id));
  assert.equal(ids.size, cards.length);
  const words = new Set(cards.map((c) => c.word));
  assert.equal(words.size, cards.length);
});

ok('必填字段完整：word / phonetic / pos / zh', () => {
  for (const card of cards) {
    for (const key of ['word', 'phonetic', 'pos', 'zh']) {
      assert.ok(String(card[key] || '').trim(), `${card.id} 缺少 ${key}`);
    }
    assert.ok(String(card.id).includes(':'), `${card.word} 的 id 非法`);
    assert.ok(card.id === `${String(card.level).toLowerCase()}:${card.word}`, `${card.word} 的 id 与 level 不一致`);
  }
});

ok('id 与全量索引一致，且都能在索引中查到', () => {
  for (const card of cards) {
    assert.ok(indexCards.has(card.id), `${card.id} 不在全量索引中`);
  }
});

ok('稀有度与全量索引、构建报告完全一致', () => {
  for (const card of cards) {
    assert.equal(card.rarity, indexCards.get(card.id).rarity, `${card.id} 稀有度与索引不一致`);
    const item = reportById.get(card.id);
    assert.ok(item, `${card.id} 不在构建报告中`);
    assert.equal(card.rarity, item.r, `${card.id} 稀有度与构建报告不一致`);
    assert.equal(card.difficulty, Math.round(item.score * 100), `${card.id} 难度分不一致`);
  }
});

ok('取词规则：按词频 rank 升序的前 300（并列按单词排序）', () => {
  const expected = report.words
    .slice()
    .sort((a, b) => a.rank - b.rank || a.id.localeCompare(b.id))
    .slice(0, 300)
    .map((w) => w.id)
    .sort();
  const actual = cards.map((c) => c.id).sort();
  assert.deepEqual(actual, expected);
});

ok('体积 ≤120KB', () => {
  const bytes = statSync(join(ROOT, 'miniprogram/data/seed.ts')).size;
  assert.ok(bytes <= 120 * 1024, `seed.ts ${bytes}B 超过 120KB`);
  console.log(`       seed.ts ${bytes}B（${(bytes / 1024).toFixed(1)}KB）`);
});

ok('稀有度分层统计可复现', () => {
  const dist = { N: 0, R: 0, SR: 0, SSR: 0 };
  for (const card of cards) dist[card.rarity] += 1;
  const expected = { N: 0, R: 0, SR: 0, SSR: 0 };
  for (const id of cards.map((c) => c.id)) expected[reportById.get(id).r] += 1;
  assert.deepEqual(dist, expected);
  console.log(`       N=${dist.N} R=${dist.R} SR=${dist.SR} SSR=${dist.SSR}`);
});

console.log(`seed.test PASS (${passed} checks)`);
