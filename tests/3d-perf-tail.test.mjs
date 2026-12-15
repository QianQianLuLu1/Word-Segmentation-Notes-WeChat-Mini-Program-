/**
 * 第 5 批：尾帧收口的行为回归（纯逻辑 + mock canvas，不依赖真机/DevTools）。
 *
 * 覆盖本批的三处改动：
 * 1) 纸屑剔除 + 预计算屏幕坐标：出画的片不再进队列，且每片仍是一笔四角（没丢片）；
 * 2) 纸屑批绘（按档位可选）：开批绘后爆开窗口的 fill 次数大幅下降，画出的片数不变；
 * 3) 内腔裁剪：不透明阶段包体内腔只画撕口以上（被前脸盖住的部分不再光栅），
 *    淡出阶段（alpha<1）必须整张画，否则半透前脸下面的内腔会「透没了」；
 * 4) 爆闪光斑：固定 840px 走 1:1 预烘贴图，只画一次 drawImage、只切一次 composite；
 * 5) 每帧 globalCompositeOperation 写次数有上界（整帧合成模式纪律）。
 *
 * 帧率/尾帧以 docs/visual-3d-perf-tail/bench.json 与 gate.json 的离屏实测为准。
 */
import assert from 'node:assert/strict';
import { createFiveScene } from '../miniprogram/engine/scenes/five.ts';

let checks = 0;
function ok(name, fn) {
  fn();
  checks += 1;
  console.log(`  ok ${checks} - ${name}`);
}

const stats = {
  drawImage: 0,
  fill: 0,
  stroke: 0,
  clip: 0,
  moveTo: 0,
  globalAlpha: 0,
  composite: 0,
};

function makeCtx() {
  const gradient = { addColorStop() {} };
  const base = {
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    createPattern: () => null,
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
    arc() {},
    arcTo() {},
    quadraticCurveTo() {},
    bezierCurveTo() {},
    transform() {},
    moveTo() {
      stats.moveTo += 1;
    },
    lineTo() {},
    fill() {
      stats.fill += 1;
    },
    stroke() {
      stats.stroke += 1;
    },
    fillRect() {
      stats.fill += 1;
    },
    strokeRect() {},
    clearRect() {},
    clip() {
      stats.clip += 1;
    },
    fillText() {},
    drawImage() {
      stats.drawImage += 1;
    },
  };
  let gco = 'source-over';
  const proxy = new Proxy(base, {
    get(target, prop) {
      if (prop in target) return target[prop];
      return () => {};
    },
    set(target, prop, value) {
      if (prop === 'globalCompositeOperation') {
        if (value !== gco) stats.composite += 1;
        gco = value;
      } else if (prop === 'globalAlpha') {
        stats.globalAlpha += 1;
      }
      target[prop] = value;
      return true;
    },
  });
  Object.defineProperty(proxy, 'globalCompositeOperation', {
    configurable: true,
    get: () => gco,
    set: (v) => {
      if (v !== gco) stats.composite += 1;
      gco = v;
    },
  });
  return proxy;
}

function reset() {
  for (const k of Object.keys(stats)) stats[k] = 0;
}

const card = (i, rarity) => ({
  id: 'cet4:t' + i,
  word: 'word' + i,
  phonetic: 'wɜːd',
  zh: '词',
  pos: 'n.',
  level: 'CET4',
  difficulty: 40,
  rarity,
});
const cards = [card(1, 'N'), card(2, 'R'), card(3, 'SR'), card(4, 'SSR'), card(5, 'R')];

function sceneWith(ctx, tier = 'L0') {
  return createFiveScene({
    ctx,
    width: 1080,
    height: 1920,
    dpr: 1,
    cards,
    mode: 'five',
    fast: false,
    tier,
    onEvent: () => {},
    createCanvas: (w, h) => ({ width: w, height: h, getContext: () => ctx }),
  });
}

function runTo(scene, ctx, t, tier = 'L0', step = 16.67) {
  scene.autoSlice();
  let now = 0;
  while (now < t) {
    scene.update(step);
    scene.draw(ctx, tier);
    now += step;
  }
  return now;
}

function frameCost(scene, ctx, tier = 'L0') {
  reset();
  scene.update(16.67);
  scene.draw(ctx, tier);
  return { ...stats };
}

console.log('3d-perf-tail');

ok('内腔裁剪：不透明阶段（撕开后）多一次裁剪，纸叠层被跳过 → fill 次数下降', () => {
  const ctx = makeCtx();
  const scene = sceneWith(ctx);
  // 撕开完成、还未爆开的瞬间：包体不透明，内腔只画撕口以上
  runTo(scene, ctx, 1500);
  const opaque = frameCost(scene, ctx);
  const ctx2 = makeCtx();
  const scene2 = sceneWith(ctx2);
  // 爆开后淡出段（alpha<1）：前脸半透明，内腔必须整张画
  runTo(scene2, ctx2, 2600);
  const faded = frameCost(scene2, ctx2);
  assert.ok(opaque.clip > 0, '内腔裁剪应真的下发 clip（实测 ' + opaque.clip + '）');
  assert.ok(faded.fill > opaque.fill, '淡出段 fill 应更多（纸叠层 + 未裁剪内腔）：' + faded.fill + ' > ' + opaque.fill);
});

ok('爆闪光斑：固定尺寸走 1:1 预烘，单帧只贴一次、合成模式只切一次', () => {
  const ctx = makeCtx();
  const scene = sceneWith(ctx);
  runTo(scene, ctx, 1760);
  const f = frameCost(scene, ctx);
  assert.ok(f.composite <= 2, '爆闪帧 composite 切换 ≤2（实测 ' + f.composite + '）');
  assert.ok(f.drawImage >= 1, '爆闪光斑仍然要画出来');
});

ok('纸屑：屏幕外剔除后队列里的片数少于满编，但每片仍是一笔四角', () => {
  const ctx = makeCtx();
  const scene = sceneWith(ctx);
  runTo(scene, ctx, 2400);
  const f = frameCost(scene, ctx);
  const quads = Math.round(f.moveTo / 4);
  assert.ok(quads > 0, '应画出了纸屑（' + quads + ' 片）');
  assert.ok(quads < 220, '出画的片应被剔除掉一部分（实测 ' + quads + ' < 220）');
  assert.ok(f.fill >= quads, '每片至少一次 fill（' + f.fill + ' ≥ ' + quads + '）');
});

ok('纸屑批绘（L1/L2 档位自动开启）：单片的 fill 次数显著低于 L0 逐片绘制', () => {
  // L0：逐片画（A/B 保住遮挡顺序）；L1：同色同 alpha 合并成一条 path
  const loCtx = makeCtx();
  const lo = sceneWith(loCtx, 'L0');
  runTo(lo, loCtx, 2400, 'L0');
  const off = frameCost(lo, loCtx, 'L0');

  const hiCtx = makeCtx();
  const hi = sceneWith(hiCtx, 'L1');
  runTo(hi, hiCtx, 2400, 'L1');
  const on = frameCost(hi, hiCtx, 'L1');

  const offQuads = Math.round(off.moveTo / 4);
  const onQuads = Math.round(on.moveTo / 4);
  assert.ok(offQuads > 0 && onQuads > 0, '两档都要画出纸屑');
  const offPer = off.fill / offQuads;
  const onPer = on.fill / onQuads;
  assert.ok(offPer > 1, 'L0 逐片绘制时 fill 次数 ≥ 片数（' + offPer.toFixed(2) + '）');
  assert.ok(onPer < offPer * 0.8, 'L1 批绘后单片 fill 明显下降（' + onPer.toFixed(2) + ' vs ' + offPer.toFixed(2) + '）');
});

ok('合成模式纪律：爆开最密的一帧 composite 写次数 ≤8', () => {
  const ctx = makeCtx();
  const scene = sceneWith(ctx);
  runTo(scene, ctx, 2100);
  const f = frameCost(scene, ctx);
  assert.ok(f.composite <= 8, 'composite 切换 ≤8/帧（实测 ' + f.composite + '）');
});

ok('定格缓存：缓存命中帧仍是最轻的一帧（不因本批改动退化）', () => {
  const ctx = makeCtx();
  const scene = sceneWith(ctx);
  runTo(scene, ctx, 7200);
  const cold = frameCost(scene, ctx);
  let warm = null;
  for (let i = 0; i < 9; i += 1) warm = frameCost(scene, ctx);
  assert.ok(cold.drawImage > warm.drawImage, '重烘帧应比命中帧更重');
  assert.ok(warm.drawImage <= 8, '命中帧主画布 drawImage ≤8（实测 ' + warm.drawImage + '）');
});

console.log(`3d-perf-tail / PASS (${checks} checks)`);
