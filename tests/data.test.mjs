import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SHARDS, TOTAL_WORDS, RARITY_CUTS, shardNameOf } from '../miniprogram/data/index.ts';
import { decodeShard } from '../miniprogram/models/word.ts';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const MODULES = {
  'cet4-a-c': (await import('../miniprogram/pkg-data-cet4-a-c/shards/cet4-a-c.ts')).SHARD,
  'cet4-d-l': (await import('../miniprogram/pkg-data-cet4-d-l/shards/cet4-d-l.ts')).SHARD,
  'cet4-m-r': (await import('../miniprogram/pkg-data-cet4-m-r/shards/cet4-m-r.ts')).SHARD,
  'cet4-s-z': (await import('../miniprogram/pkg-data-cet4-s-z/shards/cet4-s-z.ts')).SHARD,
  'cet6-a-f': (await import('../miniprogram/pkg-data-cet6-a-f/shards/cet6-a-f.ts')).SHARD,
  'cet6-g-p': (await import('../miniprogram/pkg-data-cet6-g-p/shards/cet6-g-p.ts')).SHARD,
  'cet6-q-z': (await import('../miniprogram/pkg-data-cet6-q-z/shards/cet6-q-z.ts')).SHARD,
};
const report = JSON.parse(readFileSync(join(ROOT, 'data-source', 'build-report.json'), 'utf8'));

let checks = 0;
function ok(name, fn) {
  fn();
  checks += 1;
  console.log(`  ok ${checks} - ${name}`);
}

console.log('data.test (full CET-4/CET-6)');

ok('索引进位：7 个分片、总数与词数一致', () => {
  assert.equal(SHARDS.length, 7);
  assert.equal(TOTAL_WORDS, 6661);
  assert.equal(TOTAL_WORDS, report.total);
  let sum = 0;
  for (const s of SHARDS) {
    assert.equal(s.list.split('\n').length, s.words);
    assert.equal(s.codes.length, s.words);
    sum += s.words;
  }
  assert.equal(sum, TOTAL_WORDS);
});

ok('分片文件与索引逐词对齐（词数、顺序、level、字母区间）', () => {
  for (const s of SHARDS) {
    const mod = MODULES[s.name];
    assert.ok(mod, '缺少分片模块 ' + s.name);
    const words = s.list.split('\n');
    assert.equal(mod.words.length, words.length);
    assert.equal(mod.level, s.level);
    const [from, to] = s.range.split('-');
    for (let i = 0; i < words.length; i++) {
      assert.equal(mod.words[i][0], words[i], `${s.name} 第 ${i} 词不一致`);
      const w = String(mod.words[i][0]);
      assert.ok(w[0] >= from && w[0] <= to, `${w} 不在区间 ${s.range}`);
    }
  }
});

ok('全局 id 唯一，CET-4 4543 / CET-6 新增 2118', () => {
  const ids = new Set();
  let c4 = 0;
  let c6 = 0;
  for (const s of SHARDS) {
    const cards = decodeShard(MODULES[s.name]);
    for (const card of cards) {
      assert.ok(!ids.has(card.id), '重复 id: ' + card.id);
      ids.add(card.id);
      if (card.level === 'CET4') c4 += 1;
      else if (card.level === 'CET6') c6 += 1;
    }
  }
  assert.equal(ids.size, TOTAL_WORDS);
  assert.equal(c4, 4543);
  assert.equal(c6, 2118);
  assert.equal(c4, report.cet4);
  assert.equal(c6, report.cet6);
});

ok('必填字段：word/phonetic/pos/zh 均非空；缺失统计与构建报告一致', () => {
  let noExample = 0;
  let noPhonetic = 0;
  let unknownPos = 0;
  for (const s of SHARDS) {
    for (const card of decodeShard(MODULES[s.name])) {
      assert.ok(card.word && card.phonetic && card.pos && card.zh, '缺字段: ' + card.id);
      assert.ok(card.difficulty >= 0 && card.difficulty <= 100);
      if (!card.example) noExample += 1;
      if (!card.phonetic) noPhonetic += 1;
      if (card.pos === '—') unknownPos += 1;
    }
  }
  assert.equal(noExample, report.missing.example, '缺例句数与报告不一致');
  assert.equal(noPhonetic, 0, '不应存在缺音标词条');
  assert.equal(unknownPos, report.missing.pos, '未知词性数与报告不一致');
  assert.ok(noExample <= 250, '缺例句过多: ' + noExample);
  assert.equal(report.dropped.noPhonetic.length, 1);
});

ok('稀有度与 A5 公式 + 30/65/92 分位完全一致（逐词重算）', () => {
  const norm = (rank) => 1 - 1 / Math.log(rank + 2);
  const scoreOf = (word, level, rank) =>
    0.55 * norm(rank) + 0.25 * (level === 'CET6' ? 1 : 0) + 0.2 * (Math.min(Array.from(word).length, 12) / 12);

  for (const row of report.words) {
    const [level, word] = row.id.split(':');
    const levelName = level === 'cet4' ? 'CET4' : 'CET6';
    const expect = scoreOf(word, levelName, row.rank);
    assert.ok(Math.abs(expect - row.score) < 1e-9, `${row.id} score 不一致`);
    const r = expect <= RARITY_CUTS[0] ? 'N' : expect <= RARITY_CUTS[1] ? 'R' : expect <= RARITY_CUTS[2] ? 'SR' : 'SSR';
    assert.equal(row.r, r, `${row.id} 稀有度不一致`);
  }
});

ok('稀有度分布接近目标 2000/2300/1800/500，且与索引计数一致', () => {
  const dist = { N: 0, R: 0, SR: 0, SSR: 0 };
  for (const s of SHARDS) {
    const counts = { N: 0, R: 0, SR: 0, SSR: 0 };
    for (const code of s.codes) {
      const map = { n: 'N', r: 'R', s: 'SR', x: 'SSR' };
      const rarity = map[code];
      assert.ok(rarity, '未知稀有度编码 ' + code);
      counts[rarity] += 1;
      dist[rarity] += 1;
    }
    assert.deepEqual([counts.N, counts.R, counts.SR, counts.SSR], s.rarity, s.name + ' 计数不一致');
  }
  assert.deepEqual(dist, report.rarity);
  const targets = { N: 2000, R: 2300, SR: 1800, SSR: 500 };
  for (const key of Object.keys(targets)) {
    const dev = Math.abs(dist[key] - targets[key]) / targets[key];
    assert.ok(dev < 0.1, `${key} 偏离目标 ${(dev * 100).toFixed(1)}%`);
  }
});

ok('分片区间无遗漏、无重复：任一 id 反查分片名与所属文件一致', () => {
  for (const s of SHARDS) {
    for (const word of s.list.split('\n')) {
      const id = `${s.level.toLowerCase()}:${word}`;
      assert.equal(shardNameOf(id), s.name);
    }
  }
  const total = SHARDS.reduce((n, s) => n + s.list.split('\n').length, 0);
  assert.equal(total, TOTAL_WORDS);
});

ok('体积：索引 < 200KB，单分片 < 300KB，分片合计 < 2MB', () => {
  const indexBytes = statSync(join(ROOT, 'miniprogram', 'data', 'index.ts')).size;
  assert.ok(indexBytes < 200 * 1024, '索引过大 ' + indexBytes);
  let sum = 0;
  for (const s of SHARDS) {
    const bytes = statSync(join(ROOT, 'miniprogram', s.pkg, 'shards', s.name + '.ts')).size;
    assert.ok(bytes < 300 * 1024, `${s.name} 过大 ${bytes}`);
    sum += bytes;
  }
  assert.ok(sum < 2 * 1024 * 1024, '分片合计过大 ' + sum);
});

ok('构建报告：无重复 id，难度分单调可切分', () => {
  const ids = new Set(report.words.map((w) => w.id));
  assert.equal(ids.size, report.words.length);
  const byR = { N: [], R: [], SR: [], SSR: [] };
  for (const w of report.words) byR[w.r].push(w.score);
  const max = (a) => Math.max.apply(null, a);
  const min = (a) => Math.min.apply(null, a);
  assert.ok(max(byR.N) <= min(byR.R) + 1e-9);
  assert.ok(max(byR.R) <= min(byR.SR) + 1e-9);
  assert.ok(max(byR.SR) <= min(byR.SSR) + 1e-9);
});

console.log(`data.test PASS (${checks} checks)`);
