/**
 * 第 4 批：性能 / 适配回归测试（纯逻辑 + mock canvas，不依赖真机或 DevTools）。
 *
 * 覆盖：
 * 1) 纹理透视细分：极度倾斜的窄条不再切出几十个裁剪三角形（第 4 批之前是 6×4=24 格 → 48 个 drawImage）；
 * 2) 单格贴图走「无裁剪一次仿射」快路径；
 * 3) 定格阶段卡层缓存生效：主画布每帧 drawImage 数大幅下降，且仍走 3D 光栅；
 * 4) 缓存可失效：切档后首帧重新烘卡层；
 * 5) 地面暖光并入底图后，位置小幅变化不会触发重烘（避免每帧 800k px 加法混合）。
 *
 * 说明：这些是「行为」断言，帧率仍以 docs/visual-3d-perf/bench.json 的离屏实测为准。
 */
import assert from 'node:assert/strict';
import { drawPlanarTexture } from '../miniprogram/engine/three/texture.ts';
import { createView, defaultRig, updateView } from '../miniprogram/engine/three/camera.ts';
import { mat4FromEuler } from '../miniprogram/engine/three/math3d.ts';
import { createFiveScene } from '../miniprogram/engine/scenes/five.ts';

let checks = 0;
function ok(name, fn) {
  fn();
  checks += 1;
  console.log(`  ok ${checks} - ${name}`);
}

const stats = { drawImage: 0, clip: 0, transform: 0, fill: 0, stroke: 0, clearRect: 0 };

function makeCtx() {
  const gradient = { addColorStop() {} };
  const base = {
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    measureText: (text) => ({ width: String(text).length * 8 }),
    setLineDash() {},
    setTransform() {},
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    scale() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    arcTo() {},
    transform() {
      stats.transform += 1;
    },
    fill() {
      stats.fill += 1;
    },
    stroke() {
      stats.stroke += 1;
    },
    fillRect() {},
    strokeRect() {},
    clearRect() {
      stats.clearRect += 1;
    },
    clip() {
      stats.clip += 1;
    },
    fillText() {},
    drawImage() {
      stats.drawImage += 1;
    },
  };
  return new Proxy(base, {
    get(target, prop) {
      if (prop in target) return target[prop];
      return () => {};
    },
    set(target, prop, value) {
      target[prop] = value;
      return true;
    },
  });
}

function reset() {
  stats.drawImage = 0;
  stats.clip = 0;
  stats.transform = 0;
  stats.fill = 0;
  stats.stroke = 0;
  stats.clearRect = 0;
}

const view = updateView(createView(), defaultRig(), 1080, 1920);
const ident = mat4FromEuler(new Float64Array(16), 0, 0, 0, 0, 0, 0, 1, 1, 1);
const edgeOn = mat4FromEuler(new Float64Array(16), 0, 0, 0, 0, 1.42, 0, 1, 1, 1);
const tex = { width: 520, height: 794 };

console.log('3d-perf');

ok('纹理细分：正面一格贴图走无裁剪快路径（1 次 drawImage、0 次 clip）', () => {
  const ctx = makeCtx();
  reset();
  const cells = drawPlanarTexture(
    ctx, tex,
    -20, -20, 20, 20, // 世界坐标：小四边形（屏幕上 ≈ 47px 见方）
    0, 0, 520, 794,
    null, ident, view, 6, 1,
  );
  assert.equal(cells, 1, '小格不应细分');
  assert.equal(stats.drawImage, 1, '应只画一次');
  assert.equal(stats.clip, 0, '单格不应裁剪');
});

ok('纹理细分：90° 侧立的封口条按屏幕面积封顶，不再切出 24 格 / 48 个三角', () => {
  const ctx = makeCtx();
  reset();
  const cells = drawPlanarTexture(
    ctx, tex,
    -230, -351, 230, 351, // 整张卡包面
    0, 0, 520, 794,
    null, edgeOn, view, 6, 1,
  );
  assert.ok(cells <= 4, '侧立窄条最多 4 格（实测 ' + cells + '）');
  assert.ok(stats.drawImage <= 8, 'drawImage 不超过 8 次（实测 ' + stats.drawImage + '）');
  assert.ok(stats.drawImage >= 1, '仍要真的把贴图画出来');
});

ok('纹理细分：大面积正对镜头时保留网格（不会退化成 1 格平面）', () => {
  const ctx = makeCtx();
  reset();
  const cells = drawPlanarTexture(
    ctx, tex,
    -230, -351, 230, 351,
    0, 0, 520, 794,
    null, ident, view, 6, 1,
  );
  assert.ok(cells >= 1 && cells <= 36, '网格在 1..36 之间（实测 ' + cells + '）');
  assert.ok(stats.drawImage >= cells, '每个格子至少一次 drawImage');
});

const card = (i, rarity) => ({
  id: 'cet4:w' + i,
  word: 'word' + i,
  phonetic: 'wɜːd',
  zh: '词',
  pos: 'n.',
  example: 'A word.',
  level: 'CET4',
  difficulty: 40,
  rarity,
});
const cards = [card(1, 'N'), card(2, 'R'), card(3, 'SR'), card(4, 'SSR'), card(5, 'R')];

/** 主画布 + 离屏画布都返回同一个计数 ctx */
function sceneWith(ctx) {
  return createFiveScene({
    ctx,
    width: 1080,
    height: 1920,
    dpr: 1,
    cards,
    mode: 'five',
    fast: false,
    tier: 'L0',
    onEvent: () => {},
    createCanvas: (w, h) => ({ width: w, height: h, getContext: () => ctx }),
  });
}

function runTo(scene, ctx, t, step = 16.67) {
  scene.autoSlice();
  let now = 0;
  while (now < t) {
    scene.update(step);
    scene.draw(ctx, 'L0');
    now += step;
  }
}

function frameCost(scene, ctx) {
  reset();
  scene.update(16.67);
  scene.draw(ctx, 'L0');
  return { ...stats };
}

ok('定格缓存：freeze 阶段主画布每帧 drawImage 显著下降（卡层走离屏缓存）', () => {
  const ctx = makeCtx();
  const scene = sceneWith(ctx);
  runTo(scene, ctx, 7200);
  const cold = frameCost(scene, ctx); // 进入定格后的首帧：烘一次卡层
  let warm = null;
  for (let i = 0; i < 9; i += 1) warm = frameCost(scene, ctx);
  assert.ok(cold.drawImage > warm.drawImage, '首帧（重烘）应比缓存命中帧更重');
  assert.ok(warm.drawImage <= 8, '缓存命中帧主画布 drawImage ≤ 8（实测 ' + warm.drawImage + '）');
  assert.ok(warm.drawImage >= 2, '仍要有底图 + 卡层 blit');
  assert.ok(warm.fill + warm.stroke > 0, '仍在画 3D 内容（文字/光效）');
});

ok('定格缓存：切档后必须重烘（不能拿旧档位的卡层凑数）', () => {
  const ctx = makeCtx();
  const scene = sceneWith(ctx);
  runTo(scene, ctx, 8200);
  for (let i = 0; i < 4; i += 1) frameCost(scene, ctx);
  const before = frameCost(scene, ctx);
  scene.onQualityChange('L2');
  reset();
  scene.update(16.67);
  scene.draw(ctx, 'L2');
  assert.ok(stats.drawImage > before.drawImage, '切档首帧应重新烘卡层（' + stats.drawImage + ' > ' + before.drawImage + '）');
});

ok('定格缓存：8 帧一刷的节奏稳定，底图 / 暖光不会逐帧重烘', () => {
  const ctx = makeCtx();
  const scene = sceneWith(ctx);
  runTo(scene, ctx, 8200);
  const counts = [];
  for (let i = 0; i < 16; i += 1) counts.push(frameCost(scene, ctx).drawImage);
  const heavy = counts.filter((n) => n >= 10).length;
  // 16 帧里只允许 2 帧是「重烘」（卡层 8 帧一刷 + 兜底），其余都是命中缓存的轻帧
  assert.ok(heavy <= 3, '重烘帧应很少（实测 ' + heavy + '/16：' + counts.join(',') + '）');
  assert.ok(counts.filter((n) => n <= 8).length >= 12, '多数帧应是缓存命中帧（' + counts.join(',') + '）');
});

ok('结果页 3D 卡面：拿不到离屏画布时返回 false（页面据此隐藏平面卡，不回落到 2D）', async () => {
  const { paintHeroFace } = await import('../miniprogram/engine/heroFace.ts');
  const ctx = makeCtx();
  reset();
  const okFlag = paintHeroFace(ctx, {
    width: 320,
    height: 420,
    dpr: 2,
    rarity: 'SSR',
    cardW: 292,
    cardH: 335,
    createCanvas: () => null,
  });
  assert.equal(okFlag, false, 'createCanvas 失败应返回 false');
  assert.ok(stats.drawImage === 0, '失败时不应在页面 canvas 上画任何东西');
});

console.log(`3d-perf / PASS (${checks} checks)`);
