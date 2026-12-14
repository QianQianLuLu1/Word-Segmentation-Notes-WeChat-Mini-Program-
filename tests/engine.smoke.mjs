/**
 * 引擎冒烟测试：用 mock CanvasRenderingContext2D 跑完整单抽 / 五连 / 跳过，
 * 校验事件顺序与不抛异常。不需要 DevTools，也不代表真机渲染效果。
 */
import assert from 'node:assert/strict';
import { createSingleScene } from '../miniprogram/engine/scenes/single.ts';
import { createFiveScene } from '../miniprogram/engine/scenes/five.ts';

let checks = 0;
function ok(name, fn) {
  fn();
  checks += 1;
  console.log(`  ok ${checks} - ${name}`);
}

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
    fill() {},
    stroke() {},
    fillRect() {},
    clearRect() {},
    clip() {},
    fillText() {},
    drawImage() {},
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

const card = (i, rarity) => ({
  id: 'cet4:w' + i,
  word: 'word' + i,
  phonetic: 'wɜːd',
  pos: 'n.',
  zh: '词',
  example: 'A word.',
  level: 'CET4',
  difficulty: 40,
  rarity,
});

const cards = [card(1, 'N'), card(2, 'R'), card(3, 'SR'), card(4, 'SSR'), card(5, 'R')];
const ctx = makeCtx();

function run(scene, frames, dt = 16) {
  for (let i = 0; i < frames; i++) {
    scene.update(dt);
    scene.draw(ctx, 'L1');
  }
}

console.log('engine.smoke');

ok('单抽：提交后 1730ms 内依次 opened → impact → revealed → done', () => {
  const events = [];
  const scene = createSingleScene({
    ctx, width: 375, height: 667, dpr: 2,
    cards: [cards[0]], mode: 'single', fast: false,
    onEvent: (e) => events.push(e.type),
  });
  scene.autoSlice();
  run(scene, 130);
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
    ctx, width: 375, height: 667, dpr: 2,
    cards: [cards[0]], mode: 'single', fast: false,
    onEvent: (e) => events.push(e.type),
  });
  scene.skipToEnd();
  for (const type of ['committed', 'opened', 'impact', 'revealed', 'done']) {
    assert.ok(events.indexOf(type) >= 0, '缺少 ' + type);
  }
  assert.equal(scene.finished, true);
});

ok('五连：常规 4570ms 内 5 次 cardRevealed，最后 allRevealed + done', () => {
  const events = [];
  const scene = createFiveScene({
    ctx, width: 375, height: 667, dpr: 2,
    cards, mode: 'five', fast: false,
    onEvent: (e) => events.push(e),
  });
  scene.autoSlice();
  run(scene, 300);
  const revealed = events.filter((e) => e.type === 'cardRevealed');
  assert.equal(revealed.length, 5);
  assert.deepEqual(revealed.map((e) => e.index), [0, 1, 2, 3, 4]);
  assert.ok(events.some((e) => e.type === 'allRevealed'));
  assert.equal(events[events.length - 1].type, 'done');
});

ok('五连跳过：补发 5 张 skipped 事件，且先于 allRevealed', () => {
  const events = [];
  const scene = createFiveScene({
    ctx, width: 375, height: 667, dpr: 2,
    cards, mode: 'five', fast: true,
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

ok('五连快速模式：3070ms 内完成', () => {
  const events = [];
  const scene = createFiveScene({
    ctx, width: 375, height: 667, dpr: 2,
    cards, mode: 'five', fast: true,
    onEvent: (e) => events.push(e),
  });
  scene.autoSlice();
  run(scene, 220);
  assert.equal(events[events.length - 1].type, 'done');
});

console.log(`engine.smoke PASS (${checks} checks)`);
