#!/usr/bin/env node
/**
 * 离线资源与诊断的纯逻辑测试：
 * - 资源状态机（idle/loading/ready/failed）、进度估算、汇总
 * - 三态降级（full / seed / missing）与同 id 合并去重
 * - 帧率统计与 3 秒计时器
 * - 诊断报告格式化
 */
import assert from 'node:assert/strict';
import {
  buildResources,
  markLoading,
  markReady,
  markFailed,
  progressAt,
  summarize,
  resourceKey,
  formatBytes,
} from '../miniprogram/services/resources.ts';
import { FpsMeter, computeFps } from '../miniprogram/engine/fps.ts';
import { formatReport, quotaStatus } from '../miniprogram/services/diagnostics.ts';
import {
  cardSourceOf,
  mergeCards,
  seedCard,
  seedPool,
  SEED_CARDS,
} from '../miniprogram/services/data.ts';
import { SHARDS } from '../miniprogram/data/index.ts';

let passed = 0;
function ok(name, fn) {
  fn();
  passed += 1;
  console.log(`  ok ${passed} - ${name}`);
}

const shards = [
  { name: 'cet4-a-c', level: 'CET4', range: 'a-c', pkg: 'pkg-data-cet4-a-c', words: 1120, loaded: true },
  { name: 'cet4-d-l', level: 'CET4', range: 'd-l', pkg: 'pkg-data-cet4-d-l', words: 1570, loaded: false },
];
const audio = [
  { pkg: 'pkg-audio-a', words: 600, bytes: 1253793, ready: false },
  { pkg: 'pkg-audio-b', words: 600, bytes: 1343295, ready: true },
];

console.log('resources.test (离线资源 / 三态 / 帧率)');

ok('资源清单：7+2 结构、就绪态来自服务标志、key 唯一', () => {
  const items = buildResources(shards, audio);
  assert.equal(items.length, 4);
  assert.equal(items[0].state, 'ready');
  assert.equal(items[1].state, 'idle');
  assert.equal(items[2].state, 'idle');
  assert.equal(items[3].state, 'ready');
  assert.equal(items[0].key, resourceKey('data', 'pkg-data-cet4-a-c'));
  assert.equal(new Set(items.map((i) => i.key)).size, items.length);
});

ok('状态机：idle → loading → ready，失败保留错误', () => {
  const items = buildResources(shards, audio);
  const item = items[1];
  markLoading(item, 1000);
  assert.equal(item.state, 'loading');
  assert.equal(item.error, '');
  markFailed(item, 'network disabled', 1500);
  assert.equal(item.state, 'failed');
  assert.equal(item.error, 'network disabled');
  markLoading(item, 2000);
  markReady(item, 2600);
  assert.equal(item.state, 'ready');
  assert.equal(item.error, '');
  assert.equal(item.finishedAt, 2600);
});

ok('进度估算：0 → 渐近 95% → 就绪 100%，失败为 0', () => {
  const item = buildResources(shards, audio)[1];
  assert.equal(progressAt(item, 0), 0);
  markLoading(item, 0);
  assert.equal(progressAt(item, 0), 0);
  const p1 = progressAt(item, 800);
  const p2 = progressAt(item, 2400);
  assert.ok(p1 > 0 && p1 < p2, `${p1} !< ${p2}`);
  assert.ok(progressAt(item, 100000) <= 95);
  markReady(item, 3000);
  assert.equal(progressAt(item, 3000), 100);
  const failed = buildResources(shards, audio)[2];
  markFailed(failed, 'x', 100);
  assert.equal(progressAt(failed, 100), 0);
});

ok('汇总：数量、百分比、全部就绪判定', () => {
  const items = buildResources(shards, audio);
  let summary = summarize(items);
  assert.deepEqual(
    { total: summary.total, ready: summary.ready, idle: summary.idle, percent: summary.percent, allReady: summary.allReady },
    { total: 4, ready: 2, idle: 2, percent: 50, allReady: false },
  );
  for (const item of items) markReady(item, 1);
  summary = summarize(items);
  assert.equal(summary.percent, 100);
  assert.equal(summary.allReady, true);
});

ok('体积格式化', () => {
  assert.equal(formatBytes(0), '0B');
  assert.equal(formatBytes(1023), '1023B');
  assert.equal(formatBytes(1253793), '1.20MB');
});

ok('三态：seed / missing / 未加载的完整词条', () => {
  const seed = SEED_CARDS[0];
  assert.equal(cardSourceOf(seed.id), 'seed');
  assert.ok(seedCard(seed.id));
  assert.equal(seedPool().length, 300);
  assert.equal(cardSourceOf('cet4:zzzznotaword'), 'missing');
  // 词库里有、但不在种子池且未加载分片的词，应该暂时是 missing
  const seedIds = new Set(SEED_CARDS.map((c) => c.id));
  let outside = '';
  for (const shard of SHARDS) {
    for (const word of shard.list.split('\n')) {
      const id = `${String(shard.level).toLowerCase()}:${word}`;
      if (word && !seedIds.has(id)) {
        outside = id;
        break;
      }
    }
    if (outside) break;
  }
  assert.ok(outside, '未找到种子池之外的词');
  assert.equal(cardSourceOf(outside), 'missing');
});

ok('同 id 合并：完整分片覆盖种子卡且不产生重复', () => {
  const seeds = seedPool().slice(0, 3);
  const full = { ...seeds[1], zh: '完整分片释义', example: 'full example' };
  const extra = { ...seeds[0], id: 'cet4:__extra__', word: '__extra__' };
  const merged = mergeCards(seeds, [full, extra]);
  assert.equal(merged.length, 4);
  assert.equal(new Set(merged.map((c) => c.id)).size, 4);
  const hit = merged.filter((c) => c.id === full.id);
  assert.equal(hit.length, 1);
  assert.equal(hit[0].zh, '完整分片释义');
});

ok('帧率统计：正常窗口、0 帧、0 时长', () => {
  const stats = computeFps(180, 3000, 21);
  assert.equal(stats.fps, 60);
  assert.equal(stats.avgFrameMs, 16.7);
  assert.equal(stats.worstFrameMs, 21);
  assert.equal(computeFps(0, 3000).fps, 0);
  assert.equal(computeFps(10, 0).fps, 0);
});

ok('3 秒帧率计时器：只在窗口内累计，超时返回完成', () => {
  const meter = new FpsMeter(3000);
  meter.start(0);
  let done = false;
  let now = 0;
  for (let i = 0; i < 400 && !done; i++) {
    now += 16;
    done = meter.frame(now);
  }
  assert.equal(done, true);
  assert.ok(now >= 3000 && now <= 3020);
  const stats = meter.finish(now);
  assert.ok(stats.frames >= 180, `frames=${stats.frames}`);
  assert.ok(stats.fps >= 55 && stats.fps <= 66, `fps=${stats.fps}`);
  assert.ok(stats.worstFrameMs > 0);
});

ok('诊断报告：字段齐全、无 undefined、包含资源与帧率', () => {
  const text = formatReport({
    time: '2026-12-14T00:00:00.000Z',
    device: {
      sdkVersion: '3.0.0',
      system: 'iOS 18',
      model: 'iPhone',
      platform: 'ios',
      benchmarkLevel: 30,
      windowWidth: 390,
      windowHeight: 844,
      pixelRatio: 3,
      appVersion: '0.1.0',
    },
    storage: { keys: 9, currentSizeKB: 120, limitSizeKB: 10240 },
    coverage: { seed: 300, shards: 7, shardReady: 2, audioWords: 1200, audioPkgs: 2, audioReady: 1, voice: 'en_US-libritts_r-medium' },
    resources: [{ name: 'CET4 · a-c', state: '已就绪' }, { name: '发音包 B', state: '失败', error: 'timeout' }],
    fps: computeFps(180, 3000, 18),
    draws: 12,
  });
  for (const token of ['拆词记 · 诊断报告', '基础库 3.0.0', '种子卡：300', '2 / 7', '1 / 2', '60 fps', '发音包 B：失败（timeout）']) {
    assert.ok(text.includes(token), `报告缺少：${token}`);
  }
  assert.ok(!text.includes('undefined'));
});

ok('配额预警：<80% 静默，80% 起黄色，95% 起红色', () => {
  assert.deepEqual(quotaStatus(700, 10240), { level: 'ok', percent: 6, text: '' });
  const warn = quotaStatus(8192, 10240);
  assert.equal(warn.level, 'warn');
  assert.equal(warn.percent, 80);
  assert.ok(warn.text.includes('存储已用 80%，建议清理'), warn.text);
  assert.ok(warn.text.includes('不影响图鉴、收藏与设置'), warn.text);
  const danger = quotaStatus(9728, 10240);
  assert.equal(danger.level, 'danger');
  assert.equal(danger.percent, 95);
  assert.ok(danger.text.includes('95%') && danger.text.includes('立即清理'), danger.text);
});

ok('配额预警：limit 缺失或为 0 时不误报', () => {
  assert.deepEqual(quotaStatus(120, 0), { level: 'ok', percent: 0, text: '' });
  assert.deepEqual(quotaStatus(NaN, 10240), { level: 'ok', percent: 0, text: '' });
});

console.log(`resources.test PASS (${passed} checks)`);
