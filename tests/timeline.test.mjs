import assert from 'node:assert/strict';
import { Timeline } from '../miniprogram/engine/timeline.ts';
import {
  CARD_RATIO,
  FIVE,
  LAYOUT,
  PACK_RATIO,
  SINGLE,
  budgetFor,
  cameraAt,
  cardStateAt,
  cueFor,
  fiveFlipStart,
  fiveTotal,
  flipSeqOf,
  paintOrderOf,
  singleTotal,
  stagesFor,
} from '../miniprogram/engine/ceremony.ts';
import { flipState } from '../miniprogram/engine/flip.ts';
import { QualityGuard, pickInitialTier, tierName } from '../miniprogram/engine/quality.ts';
import { CutGesture } from '../miniprogram/engine/gesture.ts';
import { outCubic, clamp01 } from '../miniprogram/engine/easing.ts';

let checks = 0;
function ok(name, fn) {
  fn();
  checks += 1;
  console.log(`  ok ${checks} - ${name}`);
}

console.log('timeline / engine test');

ok('卡包与卡牌比例对齐原型：460×702 → 0.655，292×335 → 0.872', () => {
  assert.equal(LAYOUT.packW, 460);
  assert.equal(LAYOUT.packH, 702);
  assert.equal(LAYOUT.cardW, 292);
  assert.equal(LAYOUT.cardH, 335);
  assert.ok(Math.abs(PACK_RATIO - 0.655) < 0.002, `卡包比例 ${PACK_RATIO}`);
  assert.ok(Math.abs(CARD_RATIO - 0.872) < 0.002, `卡牌比例 ${CARD_RATIO}`);
});

ok('五连：一包 5 张，常规 12400ms，快速按 0.56 压缩', () => {
  assert.equal(FIVE.count, 5);
  assert.equal(fiveTotal(false), 12400);
  assert.ok(Math.abs(fiveTotal(true) - 12400 * 0.56) < 1e-6, `快速总时长 ${fiveTotal(true)}`);
  assert.ok(fiveTotal(true) < fiveTotal(false));
});

ok('翻转错峰：两侧先翻、主角最后（0 → 4 → 1 → 3 → 2）', () => {
  assert.deepEqual(flipSeqOf(5), [0, 4, 1, 3, 2]);
  assert.deepEqual(paintOrderOf(5), [0, 4, 1, 3, 2]);
  assert.equal(fiveFlipStart(0, false), 5020);
  assert.equal(fiveFlipStart(4, false), 5220);
  assert.equal(fiveFlipStart(2, false), 5820);
});

ok('单抽：一张卡的紧凑时间轴 6000ms，主角就是 slot 0', () => {
  assert.equal(SINGLE.count, 1);
  assert.equal(singleTotal(false), 6000);
  assert.equal(cueFor('single', false).flip0, 2680);
  assert.deepEqual(flipSeqOf(1), [0]);
});

ok('五阶段：时间码随 cue 推导且严格递增', () => {
  const cue = cueFor('five', false);
  const stages = stagesFor(cue, 5);
  assert.equal(stages.length, 5);
  assert.deepEqual(
    stages.map((s) => s.key),
    ['划口', '碎裂', '升起', '翻转', '定格'],
  );
  for (let i = 0; i < stages.length; i += 1) {
    assert.ok(stages[i].t1 > stages[i].t0, `${stages[i].key} 区间为空`);
    if (i > 0) assert.ok(stages[i].t0 >= stages[i - 1].t1 - 1, `${stages[i].key} 起点早于上一阶段终点`);
  }
  assert.equal(stages[0].t1, cue.burst);
  assert.equal(stages[4].t0, cue.freeze);
});

ok('卡位状态：出包前为 null，落定后与定格位一致，且是 t 的纯函数', () => {
  const cue = cueFor('five', false);
  assert.equal(cardStateAt(0, 5, 0, cue), null);
  const a = cardStateAt(2, 5, cue.hero.b, cue);
  const b = cardStateAt(2, 5, cue.hero.b, cue);
  assert.deepEqual(a, b);
  assert.ok(Math.abs(a.x - 540) < 1, '主角应回到中轴');
  assert.ok(a.scale > 1.9 && a.scale < 2.0, `主角放大 ${a.scale}`);
  const side = cardStateAt(0, 5, cue.hero.b, cue);
  assert.ok(side.alpha < 0.4, '两侧卡片应被压暗退后');
});

ok('镜头：T2 有推近与爆开震动，T3 完全关闭镜头', () => {
  const cue = cueFor('five', false);
  const hi = cameraAt(cue.freeze + 200, cue, 'L0');
  assert.ok(hi.zoom > 1.04 && hi.zoom < 1.06, `zoom ${hi.zoom}`);
  const sh = cameraAt(cue.burst + 20, cue, 'L0');
  assert.ok(Math.abs(sh.shakeX) + Math.abs(sh.shakeY) > 2, '爆开瞬间应有震动');
  const lo = cameraAt(cue.freeze + 200, cue, 'L2');
  assert.equal(lo.zoom, 1);
  assert.equal(lo.shakeX, 0);
  assert.equal(lo.shakeY, 0);
});

ok('画质预算：T1 26 切片 / 220 纸屑，T3 退化为 0 切片 / 60 纸屑', () => {
  const t1 = budgetFor('L0');
  assert.equal(t1.slices, 26);
  assert.equal(t1.confetti, 220);
  assert.equal(t1.ribbons, 10);
  assert.equal(t1.dust, 34);
  const t3 = budgetFor('L2');
  assert.equal(t3.slices, 0);
  assert.equal(t3.confetti, 60);
  assert.equal(t3.dust, 0);
  assert.equal(t3.camera, false);
  assert.equal(tierName('L0'), 'T1');
  assert.equal(tierName('L1'), 'T2');
  assert.equal(tierName('L2'), 'T3');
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
