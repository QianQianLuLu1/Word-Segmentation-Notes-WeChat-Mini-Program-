/**
 * 引擎冒烟测试：用 mock CanvasRenderingContext2D 跑完整单抽 / 五连 / 跳过，
 * 校验事件顺序与不抛异常。不需要 DevTools，也不代表真机渲染效果。
 *
 * 注意：拆卡演出改为「离屏精灵 + 设计稿坐标」后，测试也要提供离屏画布 mock，
 * 否则 art.ts 会走矢量兜底路径，覆盖不到真正的烘焙代码。
 */
import assert from 'node:assert/strict';
import { createSingleScene } from '../miniprogram/engine/scenes/single.ts';
import { createFiveScene } from '../miniprogram/engine/scenes/five.ts';
import { LAYOUT, worldY } from '../miniprogram/engine/ceremony.ts';

let checks = 0;
function ok(name, fn) {
  fn();
  checks += 1;
  console.log(`  ok ${checks} - ${name}`);
}

/** 统计关键绘制调用，用来证明「走了 3D 光栅路径」而不是退回平面贴图 */
const stats = { transform: 0, clip: 0, drawImage: 0, fill: 0, stroke: 0 };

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
    clearRect() {},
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

const ctx = makeCtx();

/** 离屏画布 mock：art.ts 只会用到 width/height/getContext */
function createCanvas(w, h) {
  return { width: w, height: h, getContext: () => ctx };
}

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

function run(scene, frames, dt = 16) {
  for (let i = 0; i < frames; i++) {
    scene.update(dt);
    scene.draw(ctx, 'L1');
  }
}

const baseOpts = {
  ctx,
  width: 375,
  height: 667,
  dpr: 2,
  createCanvas,
};

console.log('engine.smoke');

ok('单抽：提交后 6000ms 内依次 opened → impact → revealed → done', () => {
  const events = [];
  const scene = createSingleScene({
    ...baseOpts,
    cards: [cards[0]],
    mode: 'single',
    fast: false,
    onEvent: (e) => events.push(e.type),
  });
  scene.autoSlice();
  run(scene, 400);
  assert.ok(events.indexOf('committed') >= 0, '应触发 committed');
  assert.ok(events.indexOf('opened') >= 0, '应触发 opened');
  assert.ok(events.indexOf('impact') >= 0, '应触发 impact');
  assert.ok(events.indexOf('revealed') >= 0, '应触发 revealed');
  assert.equal(events[events.length - 1], 'done');
  assert.equal(scene.finished, true);
  assert.ok(events.indexOf('opened') < events.indexOf('impact'));
  assert.ok(events.indexOf('impact') < events.indexOf('revealed'));
});

ok('单抽跳过：一次补齐 committed/opened/impact/revealed/done', () => {
  const events = [];
  const scene = createSingleScene({
    ...baseOpts,
    cards: [cards[0]],
    mode: 'single',
    fast: false,
    onEvent: (e) => events.push(e.type),
  });
  scene.skipToEnd();
  for (const type of ['committed', 'opened', 'impact', 'revealed', 'done']) {
    assert.ok(events.indexOf(type) >= 0, '缺少 ' + type);
  }
  assert.equal(scene.finished, true);
});

ok('五连：常规 12400ms 内 5 次 cardRevealed，最后 allRevealed + done', () => {
  const events = [];
  const scene = createFiveScene({
    ...baseOpts,
    cards,
    mode: 'five',
    fast: false,
    onEvent: (e) => events.push(e),
  });
  scene.autoSlice();
  run(scene, 800);
  const revealed = events.filter((e) => e.type === 'cardRevealed');
  assert.equal(revealed.length, 5);
  assert.deepEqual(revealed.map((e) => e.index).sort((a, b) => a - b), [0, 1, 2, 3, 4]);
  assert.equal(new Set(revealed.map((e) => e.index)).size, 5, '不得重复揭示同一张卡');
  const allIdx = events.findIndex((e) => e.type === 'allRevealed');
  assert.ok(allIdx > events.findIndex((e) => e.type === 'cardRevealed'));
  assert.equal(events[events.length - 1].type, 'done');
});

ok('五连跳过：补发 5 张 skipped 事件，且先于 allRevealed', () => {
  const events = [];
  const scene = createFiveScene({
    ...baseOpts,
    cards,
    mode: 'five',
    fast: true,
    onEvent: (e) => events.push(e),
  });
  scene.skipToEnd();
  const revealed = events.filter((e) => e.type === 'cardRevealed');
  assert.equal(revealed.length, 5);
  assert.ok(revealed.every((e) => e.skipped === true));
  const allIdx = events.findIndex((e) => e.type === 'allRevealed');
  assert.ok(allIdx > events.findIndex((e) => e.type === 'cardRevealed'));
  assert.equal(events[events.length - 1].type, 'done');
});

ok('五连快速模式：0.56 压缩后在 7s 内完成', () => {
  const events = [];
  const scene = createFiveScene({
    ...baseOpts,
    cards,
    mode: 'five',
    fast: true,
    onEvent: (e) => events.push(e),
  });
  scene.autoSlice();
  run(scene, 460);
  assert.equal(events[events.length - 1].type, 'done');
});

ok('3D 光栅：三个档位都能渲染，且都走透视贴图（transform/clip/drawImage 非 0）', () => {
  for (const tier of ['L0', 'L1', 'L2']) {
    for (const k of Object.keys(stats)) stats[k] = 0;
    const scene = createFiveScene({
      ...baseOpts,
      cards,
      mode: 'five',
      fast: false,
      tier,
      onEvent: () => {},
    });
    scene.autoSlice();
    scene.update(2400); // 爆开 + 纸屑 + 卡牌出包
    scene.draw(ctx, tier);
    scene.update(4200); // 扇面 + 翻转
    scene.draw(ctx, tier);
    assert.ok(stats.transform > 0, tier + ' 应有纹理四边形的仿射变换');
    assert.ok(stats.clip > 0, tier + ' 应有逐格裁剪');
    assert.ok(stats.drawImage > 0, tier + ' 应有纹理绘制');
    assert.ok(stats.fill > 0, tier + ' 应有面填充');
  }
});

ok('3D 几何：卡包厚度 / 卡牌厚度 / 地面高度在合理区间', () => {
  assert.ok(LAYOUT.packDepth > 20 && LAYOUT.packDepth < LAYOUT.packW, '卡包应有可见厚度');
  assert.ok(LAYOUT.cardDepth >= 4, '卡牌应是有厚度的薄板');
  // 第 3 批：地面 = 卡包静止位下缘再下 5u（接触阴影贴脚），
  // 引擎里卡包绘制的世界中心是 0（dy 叠加），所以以「卡包下缘」为基准判定。
  assert.ok(LAYOUT.groundY < -LAYOUT.packH / 2, '地面应在卡包下缘下方');
  assert.ok(-LAYOUT.packH / 2 - LAYOUT.groundY < 40, '地面应贴近卡包下缘（接触阴影，不是远处地板）');
});

console.log(`engine.smoke PASS (${checks} checks)`);
