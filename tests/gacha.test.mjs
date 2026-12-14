import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import {
  RARITY_RATE,
  PITY,
  DUPLICATE,
  drawCards,
  rollRarity,
  createGachaState,
  weightOf,
  pickWord,
  highestRarity,
} from '../miniprogram/services/gacha.ts';

/** mulberry32：可复现的伪随机数 */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const POOL_SIZE = { N: 2000, R: 2300, SR: 1800, SSR: 500 };
const pool = [];
for (const rarity of ['N', 'R', 'SR', 'SSR']) {
  for (let i = 0; i < POOL_SIZE[rarity]; i++) {
    pool.push({
      id: `${rarity.toLowerCase()}:${i}`,
      word: `w${rarity}${i}`,
      phonetic: '',
      pos: 'n.',
      zh: '',
      example: '',
      level: 'CET4',
      difficulty: 0,
      rarity,
    });
  }
}

let checks = 0;
function ok(name, fn) {
  fn();
  checks += 1;
  console.log(`  ok ${checks} - ${name}`);
}

console.log('gacha.test');

ok('常量与方案一致：52/30/14/4，保底 5/25/80，重复 60/40', () => {
  assert.equal(RARITY_RATE.N, 0.52);
  assert.equal(RARITY_RATE.R, 0.3);
  assert.equal(RARITY_RATE.SR, 0.14);
  assert.equal(RARITY_RATE.SSR, 0.04);
  assert.deepEqual(PITY, { r: 5, sr: 25, ssr: 80 });
  assert.equal(DUPLICATE.keepRate, 0.6);
  assert.equal(DUPLICATE.rerollRate, 0.4);
  assert.equal(DUPLICATE.maxReroll, 3);
  assert.equal(DUPLICATE.masteredWeight, 0.3);
});

ok('基础概率分布：每次全新计数器，10 万次偏差 < 1 个百分点', () => {
  const rnd = mulberry32(20261214);
  const count = { N: 0, R: 0, SR: 0, SSR: 0 };
  const N = 100000;
  for (let i = 0; i < N; i++) {
    // 每次用新 state，隔离保底对基础概率的抬升；保底行为在下一个用例单独验证
    count[rollRarity(createGachaState(), rnd)] += 1;
  }
  for (const rarity of ['N', 'R', 'SR', 'SSR']) {
    const actual = count[rarity] / N;
    const diff = Math.abs(actual - RARITY_RATE[rarity]);
    assert.ok(diff < 0.01, `${rarity} 实际 ${actual.toFixed(4)} 偏差 ${diff.toFixed(4)}`);
  }
});

ok('保底：第 5 / 25 / 80 抽必出 R / SR / SSR', () => {
  const alwaysN = () => 0.1; // 落在 N 区间（0 - 0.52），只靠保底出高稀有度
  const state = createGachaState();
  const seq = [];
  for (let i = 0; i < 80; i++) seq.push(rollRarity(state, alwaysN));
  assert.equal(seq[4], 'R', '第 5 抽应为 R');
  assert.equal(seq[24], 'SR', '第 25 抽应为 SR');
  assert.equal(seq[79], 'SSR', '第 80 抽应为 SSR');
});

ok('五连：同一批不重复 id', () => {
  const rnd = mulberry32(7);
  for (let round = 0; round < 200; round++) {
    const state = createGachaState();
    const cards = drawCards(5, {
      pool,
      state,
      owned: new Set(),
      masteryOf: () => 0,
      random: rnd,
    });
    assert.equal(cards.length, 5);
    assert.equal(new Set(cards.map((c) => c.id)).size, 5);
    assert.ok(cards.some((c) => c.rarity !== 'N'), '五连应至少 1 张 R 及以上');
  }
});

ok('重复卡：已拥有时 40% 重抽，最多 3 次后保留', () => {
  const owned = new Set(pool.map((c) => c.id));
  const state = createGachaState();
  let rolls = 0;
  const rnd = () => {
    rolls += 1;
    return 0.39; // 命中重抽分支（<0.4），且抽到池内第一张
  };
  const cards = drawCards(1, { pool, state, owned, masteryOf: () => 0, random: rnd });
  assert.equal(cards.length, 1);
  assert.ok(rolls >= 4, `应发生最多 3 次重抽（实际 random 调用 ${rolls} 次）`);
  assert.equal(state.sinceR, 1, '重抽不应推进保底计数');
});

ok('已掌握卡权重 0.3', () => {
  assert.equal(weightOf(0), 1);
  assert.equal(weightOf(1), 1);
  assert.equal(weightOf(2), 0.3);
  assert.equal(weightOf(3), 0.3);
});

ok('pickWord 排除本批已有 id', () => {
  const exclude = new Set(['r:0']);
  const picked = pickWord(pool, 'R', exclude, () => 0, mulberry32(1));
  assert.ok(picked && picked.id !== 'r:0');
});

ok('确定性：同种子两次抽卡结果一致', () => {
  const run = () => {
    const state = createGachaState();
    return drawCards(5, { pool, state, owned: new Set(), masteryOf: () => 0, random: mulberry32(99) }).map((c) => c.id);
  };
  assert.deepEqual(run(), run());
});

ok('highestRarity 返回最高稀有度', () => {
  assert.equal(highestRarity([pool[0], pool[2500], pool[6500]]), 'SSR');
});

ok('2,000 次单抽性能 < 800ms（含 6,600 词池过滤）', () => {
  const state = createGachaState();
  const rnd = mulberry32(3);
  const t0 = performance.now();
  for (let i = 0; i < 2000; i++) {
    drawCards(1, { pool, state, owned: new Set(), masteryOf: () => 0, random: rnd });
  }
  const cost = performance.now() - t0;
  assert.ok(cost < 800, `耗时 ${cost.toFixed(1)}ms`);
});

console.log(`gacha.test PASS (${checks} checks)`);
