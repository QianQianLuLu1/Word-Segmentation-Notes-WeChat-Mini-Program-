import assert from 'node:assert/strict';
import { Timeline } from '../miniprogram/engine/timeline.ts';
import {
  CARD_RATIO,
  FIVE,
  LAYOUT,
  PACK_RATIO,
  SINGLE,
  budgetFor,
  cameraRigAt,
  cardPoseAt,
  cueFor,
  worldY,
  fiveFlipStart,
  fiveTotal,
  flipSeqOf,
  paintOrderOf,
  singleTotal,
  stagesFor,
  flipYawAt,
} from '../miniprogram/engine/ceremony.ts';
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

ok('卡位状态（3D 世界坐标）：出包前为 null，定格时主角回中轴并放大', () => {
  const cue = cueFor('five', false);
  assert.equal(cardPoseAt(0, 5, 0, cue), null);
  // cardPoseAt 复用同一个对象，测试里必须立刻拷贝
  const a = { ...cardPoseAt(2, 5, cue.hero.b, cue) };
  const b = cardPoseAt(2, 5, cue.hero.b, cue);
  assert.deepEqual({ ...b }, a, '必须是 t 的纯函数');
  assert.ok(Math.abs(a.x) < 2, `主角应回到中轴 x=${a.x}`);
  assert.ok(Math.abs(a.y - worldY(LAYOUT.heroY)) < 12, `主角 y=${a.y}`);
  // 第 3 批把主角放大从 1.95 提到 2.0（留出卡缘厚度与落位弹簧的余量）
  assert.ok(a.scale > 1.95 && a.scale < 2.2, `主角放大 ${a.scale}`);
  const side = { ...cardPoseAt(0, 5, cue.hero.b, cue) };
  // 两侧卡不再淡到 0.26（会读成磨砂玻璃），改成 0.58 + 卡间投影
  assert.ok(side.alpha > 0.4 && side.alpha < 0.65, '两侧卡片应被压暗退后');
  assert.ok(side.z < a.z, '两侧卡片应退到主角后面（z 更小）');
});

ok('扇面是 3D 排布：五张卡 x 递增、z 由中间向两侧递减、yaw 反向内收', () => {
  const cue = cueFor('five', false);
  const t = cue.fan.b - 10;
  const poses = [0, 1, 2, 3, 4].map((i) => ({ ...cardPoseAt(i, 5, t, cue) }));
  for (let i = 1; i < poses.length; i += 1) {
    assert.ok(poses[i].x > poses[i - 1].x, 'x 应单调递增');
  }
  assert.ok(poses[2].z > poses[1].z && poses[2].z > poses[3].z, '中间那张最靠前');
  assert.ok(poses[0].yaw > poses[4].yaw, '左侧卡 yaw 更大（向内收）');
  assert.ok(poses[2].scale >= poses[0].scale, '中间那张不应更小');
});

ok('镜头：T2 有推近与爆开震动，T3 关掉镜头运动但仍是 3D', () => {
  const cue = cueFor('five', false);
  const hi = cameraRigAt(cue.freeze + 200, cue, 'L0');
  assert.ok(hi.dist < 2300 && hi.dist > 2050, `落位推近 dist=${hi.dist}`);
  assert.ok(Math.abs(hi.yaw) > 0.02, '应有环绕角');
  assert.ok(hi.fovY > 34 * Math.PI / 180 && hi.fovY < 40 * Math.PI / 180, 'FOV 应在 35–40°');
  const sh = cameraRigAt(cue.burst + 20, cue, 'L0');
  assert.ok(Math.abs(sh.shakeX) + Math.abs(sh.shakeY) > 2, '爆开瞬间应有震动');
  const lo = cameraRigAt(cue.freeze + 200, cue, 'L2');
  assert.equal(lo.shakeX, 0);
  assert.equal(lo.shakeY, 0);
  assert.equal(lo.yaw, 0);
  const t3 = budgetFor('L2');
  assert.equal(t3.camera, false);
  assert.ok(t3.mesh >= 2, 'T3 仍要保留正面网格（3D 几何），不能退化成平面贴图');
});

ok('画质预算：T1 网格 6 / 阴影 3 层 / 220 纸屑，T3 网格 2 / 关阴影 / 60 纸屑', () => {
  const t1 = budgetFor('L0');
  // 第 3 批：T1 网格 8→6、侧壁分组 7→5（几何与材质全部保留，只降细分）
  assert.equal(t1.mesh, 6);
  assert.equal(t1.shadow, 3);
  assert.equal(t1.confetti, 220);
  assert.equal(t1.ribbons, 10);
  assert.equal(t1.groups, 5);
  const t2 = budgetFor('L1');
  assert.equal(t2.mesh, 4);
  assert.ok(t2.confetti < t1.confetti);
  const t3 = budgetFor('L2');
  assert.equal(t3.mesh, 2);
  assert.equal(t3.shadow, 0);
  assert.equal(t3.confetti, 60);
  assert.equal(t3.cavity, false);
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

ok('翻转：3D yaw 整圈（0 → π → 2π），旧 scaleX 挤压模块已删除', () => {
  assert.equal(flipYawAt(0), 0);
  assert.ok(Math.abs(flipYawAt(0.5) - Math.PI) < 1e-9);
  assert.ok(Math.abs(flipYawAt(1) - Math.PI * 2) < 1e-9);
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
