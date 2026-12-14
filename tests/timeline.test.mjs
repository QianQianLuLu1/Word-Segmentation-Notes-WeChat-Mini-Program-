import assert from 'node:assert/strict';
import { Timeline } from '../miniprogram/engine/timeline.ts';
import { SINGLE, FIVE, fiveTotal, fiveFlipStart, singleStateAt } from '../miniprogram/engine/choreography.ts';
import { flipState } from '../miniprogram/engine/flip.ts';
import { QualityGuard, pickInitialTier } from '../miniprogram/engine/quality.ts';
import { CutGesture } from '../miniprogram/engine/gesture.ts';
import { outCubic, clamp01 } from '../miniprogram/engine/easing.ts';

let checks = 0;
function ok(name, fn) {
  fn();
  checks += 1;
  console.log(`  ok ${checks} - ${name}`);
}

console.log('timeline / engine test');

ok('单抽时间轴与方案 6.2 一致：裂包 420 / 升起 480 / 翻转 360 / 落位 160 / 定格 440 / 总 1730', () => {
  assert.equal(SINGLE.burst, 420);
  assert.equal(SINGLE.riseEnd - SINGLE.riseStart, 480);
  assert.equal(SINGLE.flipEnd - SINGLE.flipStart, 360);
  assert.equal(SINGLE.landEnd - SINGLE.flipEnd, 160);
  assert.equal(SINGLE.holdEnd - SINGLE.landEnd, 440);
  assert.equal(SINGLE.total, 1730);
});

ok('五连：一包 5 张，常规总时长 4570ms，快速更短', () => {
  assert.equal(FIVE.count, 5);
  assert.equal(fiveTotal(false), 4570);
  assert.ok(fiveTotal(true) < fiveTotal(false));
  assert.equal(fiveFlipStart(0, false), 890);
  assert.equal(fiveFlipStart(4, false), 890 + 4 * 680);
});

ok('时间轴按 start 顺序触发 onEnter，进度 0→1', () => {
  const seen = [];
  const tl = new Timeline();
  tl.add({ name: 'a', start: 100, dur: 100, onEnter: () => seen.push('a') });
  tl.add({ name: 'b', start: 0, dur: 50, onEnter: () => seen.push('b') });
  tl.update(60);
  assert.deepEqual(seen, ['b']);
  tl.update(100);
  assert.deepEqual(seen, ['b', 'a']);
});

ok('倍速：speed=2 时 100ms 只推进 50ms 真实时间', () => {
  const tl = new Timeline();
  let entered = false;
  tl.add({ name: 'x', start: 100, dur: 100, onEnter: () => { entered = true; } });
  tl.setSpeed(2);
  tl.update(40);
  assert.equal(entered, false);
  tl.update(20);
  assert.equal(entered, true);
});

ok('skipToEnd 补齐所有阶段且只触发一次 onEnd', () => {
  const log = [];
  let ends = 0;
  const tl = new Timeline();
  tl.add({ name: 'a', start: 0, dur: 100, onEnter: () => log.push('enter-a'), onUpdate: (p) => log.push('update-a:' + p) });
  tl.add({ name: 'b', start: 100, dur: 100, onEnter: () => log.push('enter-b'), onUpdate: (p) => log.push('update-b:' + p) });
  tl.onEnd = () => { ends += 1; };
  tl.skipToEnd();
  assert.ok(log.indexOf('enter-a') >= 0);
  assert.ok(log.indexOf('enter-b') >= 0);
  assert.ok(log.indexOf('update-b:1') >= 0);
  assert.equal(ends, 1);
  tl.skipToEnd();
  assert.equal(ends, 1);
});

ok('singleStateAt：0ms 未开口，420ms 盖子飞尽，1020ms 开始发光', () => {
  assert.ok(singleStateAt(0).gap === 0);
  assert.ok(singleStateAt(420).lidAlpha < 0.1);
  assert.equal(singleStateAt(1020).glow, 0);
  assert.ok(singleStateAt(1260).glow > 0.9);
});

ok('flipState：中点最窄、亮度最低、换面', () => {
  assert.equal(flipState(0).side, 'back');
  assert.ok(Math.abs(flipState(0.5).scaleX - 0.04) < 1e-9);
  assert.equal(flipState(0.6).side, 'front');
  assert.ok(flipState(0.5).shade < 0.7);
});

ok('画质：iOS/未知 → L1，benchmark≥30 → L0，<15 → L2', () => {
  assert.equal(pickInitialTier({ platform: 'ios', benchmarkLevel: 50 }), 'L1');
  assert.equal(pickInitialTier({ platform: 'android', benchmarkLevel: 35 }), 'L0');
  assert.equal(pickInitialTier({ platform: 'android', benchmarkLevel: 10 }), 'L2');
  assert.equal(pickInitialTier({ platform: 'android', benchmarkLevel: -1 }), 'L1');
});

ok('看门狗：连续 20 帧超阈值后降一级', () => {
  const guard = new QualityGuard('L0', 20);
  for (let i = 0; i < 19; i++) guard.tick(60);
  assert.equal(guard.tier, 'L0');
  guard.tick(60);
  assert.equal(guard.tier, 'L1');
  for (let i = 0; i < 20; i++) guard.tick(90);
  assert.equal(guard.tier, 'L2');
});

ok('手势：覆盖 62% 宽度才提交，轨迹采样有上限', () => {
  const g = new CutGesture();
  g.setPackRect(200, 260, 100);
  g.touchStart(20, 100 + 260 * 0.3);
  let committed = false;
  for (let x = 20; x <= 136; x += 6) committed = g.touchMove(x, 100 + 260 * 0.3) || committed;
  assert.equal(committed, false, '未达 62%（116/200）不应提交');
  for (let x = 136; x <= 200; x += 6) committed = g.touchMove(x, 100 + 260 * 0.3) || committed;
  assert.equal(committed, true);
  assert.ok(g.trail.length <= 48);
});

ok('缓动边界：outCubic(0)=0, outCubic(1)=1, clamp01 收敛', () => {
  assert.equal(outCubic(0), 0);
  assert.equal(outCubic(1), 1);
  assert.equal(clamp01(-3), 0);
  assert.equal(clamp01(3), 1);
});

console.log(`timeline / engine test PASS (${checks} checks)`);
