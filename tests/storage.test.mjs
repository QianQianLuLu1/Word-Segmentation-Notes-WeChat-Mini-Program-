#!/usr/bin/env node
/**
 * 存储清理边界测试：用最小 wx 桩验证 clearWrong / clearDaily / clearProgress
 * 只删除各自的 key，不影响图鉴、设置、统计与其他数据。
 */
import assert from 'node:assert/strict';
import * as storage from '../miniprogram/services/storage.ts';

const store = new Map();
globalThis.wx = {
  getStorageSync(key) {
    return store.has(key) ? store.get(key) : '';
  },
  setStorageSync(key, value) {
    store.set(key, value);
  },
  removeStorageSync(key) {
    store.delete(key);
  },
  clearStorageSync() {
    store.clear();
  },
};

const BUCKETS = 'abcdefghijklmnopqrstuvwxyz_'.split('');

let passed = 0;
function ok(name, fn) {
  fn();
  passed += 1;
  console.log(`  ok ${passed} - ${name}`);
}

/** 每个用例先清空模块内存与 wx 桩，避免上一轮的缓存干扰 */
function seed(entries) {
  storage.clearAll();
  for (const [key, value] of Object.entries(entries)) store.set(key, value);
}

console.log('storage.test (清理边界)');

ok('清空每日计数：只删 dc:daily，错题本与图鉴保留', () => {
  seed({
    'dc:daily': { date: storage.todayKey(), basic: 3, pro: 1, master: 0 },
    'dc:wrong': [{ id: 'cet4:abruptly' }],
    'dc:gacha': { total: 5 },
  });
  storage.clearDaily();
  assert.equal(store.has('dc:daily'), false);
  assert.equal(store.has('dc:wrong'), true);
  assert.equal(store.has('dc:gacha'), true);
  const counts = storage.getDailyCounts();
  assert.deepEqual(
    { date: counts.date, basic: counts.basic, pro: counts.pro, master: counts.master },
    { date: storage.todayKey(), basic: 0, pro: 0, master: 0 },
  );
});

ok('清空错题本：只删 dc:wrong，学习进度与图鉴保留', () => {
  seed({
    'dc:wrong': [{ id: 'cet4:abruptly' }],
    'dc:progress:a': { 'cet4:abruptly': { id: 'cet4:abruptly', mastery: 2 } },
    'dc:gacha': { total: 5 },
  });
  storage.clearWrong();
  storage.flushAll();
  assert.deepEqual(storage.getWrong(), []);
  assert.equal(store.has('dc:progress:a'), true);
  assert.equal(store.has('dc:gacha'), true);
});

ok('清空学习进度：删 26 桶与旧 dc:progress，保留图鉴/设置/统计/错题本', () => {
  const entries = {};
  for (const bucket of BUCKETS) {
    entries['dc:progress:' + bucket] = { ['cet4:' + bucket + 'word']: { id: 'cet4:' + bucket + 'word', mastery: 1 } };
  }
  entries['dc:progress'] = { 'cet4:abruptly': { id: 'cet4:abruptly', mastery: 3 } };
  entries['dc:progress-v2'] = 2;
  entries['dc:gacha'] = { total: 9 };
  entries['dc:meta'] = { audioEnabled: true };
  entries['dc:stats'] = { draws: 9, learned: 27, mastered: 1, lastStudyAt: 1, days: ['2026-12-15'] };
  entries['dc:wrong'] = [{ id: 'cet4:abruptly' }];
  seed(entries);
  storage.clearProgress();
  assert.equal(store.has('dc:progress'), false);
  for (const bucket of BUCKETS) assert.equal(store.has('dc:progress:' + bucket), false);
  assert.equal(store.has('dc:gacha'), true);
  assert.equal(store.has('dc:meta'), true);
  assert.equal(store.has('dc:stats'), true);
  assert.equal(store.has('dc:wrong'), true);
  assert.deepEqual(storage.getProgressMap(), {});
});

console.log(`storage.test PASS (${passed} checks)`);
