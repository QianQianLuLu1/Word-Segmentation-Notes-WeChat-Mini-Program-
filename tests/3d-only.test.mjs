/**
 * 3D-only 画面回归：确保拆卡演出没有退回 2D 精灵 / scaleX 翻转 / 平面阴影。
 *
 * 纯静态 + mock Canvas 断言，不依赖 DevTools 与真机；真机观感仍需人工验收。
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFiveScene } from '../miniprogram/engine/scenes/five.ts';
import { createSingleScene } from '../miniprogram/engine/scenes/single.ts';
import { budgetFor } from '../miniprogram/engine/ceremony.ts';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const MP = join(ROOT, 'miniprogram');
const ENGINE = join(MP, 'engine');

let checks = 0;
function ok(name, fn) {
  fn();
  checks += 1;
  console.log(`  ok ${checks} - ${name}`);
}

function readTs(p) {
  return readFileSync(join(ROOT, p), 'utf8');
}

function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, p1) => p1 + ' '.repeat(m.length - p1.length));
}

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.git') continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

/** 记录绘制行为，用来证明某个档位仍然走透视贴图 / 面填充，而不是平面精灵 */
const stats = { transform: 0, clip: 0, drawImage: 0, fill: 0, setTransform: 0, scale: 0 };

function makeCtx() {
  const gradient = { addColorStop() {} };
  const base = {
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    measureText: (text) => ({ width: String(text).length * 8 }),
    setLineDash() {},
    setTransform() {
      stats.setTransform += 1;
    },
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    scale() {
      stats.scale += 1;
    },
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
    stroke() {},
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
const createCanvas = (w, h) => ({ width: w, height: h, getContext: () => ctx });
const card = (i, rarity) => ({
  id: 'cet4:t' + i,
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
const baseOpts = { ctx, width: 375, height: 667, dpr: 2, createCanvas };

console.log('3d-only');

ok('2D-only 模块已删除：flip / particles / 旧 2D 场景文件都不存在', () => {
  for (const p of [
    'miniprogram/engine/flip.ts',
    'miniprogram/engine/particles.ts',
    'miniprogram/engine/draw2d.ts',
    'miniprogram/engine/scenes/ceremony2d.ts',
    'miniprogram/engine/scenes/single2d.ts',
    'miniprogram/engine/scenes/five2d.ts',
  ]) {
    assert.equal(existsSync(join(ROOT, p)), false, p + ' 不应存在');
  }
});

ok('三个场景不再引用 2D-only 模块 / 旧精灵画法', () => {
  for (const name of ['ceremony.ts', 'single.ts', 'five.ts']) {
    const src = stripComments(readFileSync(join(ENGINE, 'scenes', name), 'utf8'));
    assert.doesNotMatch(src, /from\s*['"][^'"]*\/(flip|particles)['"]/, name + ' 不得 import flip / particles');
    assert.doesNotMatch(src, /\bscaleX\b/, name + ' 不得出现 scaleX');
    assert.doesNotMatch(src, /\bflipState\b|\bstripeCount\b/, name + ' 不得使用伪 3D 翻转状态');
    assert.doesNotMatch(src, /\bdrawSprite\b|\bdrawPackFallback\b|\bdrawCardFaceFallback\b|\bdrawCardBackFallback\b/, name + ' 不得使用 2D 兜底绘制');
    assert.doesNotMatch(src, /drawImage\s*\([^)]*art\s*(?:&&\s*art\s*)?\.\s*(pack|shadow|back|faces)\b/, name + ' 不得把卡包 / 卡牌 / 阴影贴图当平面精灵');
  }
});

ok('运行期没有任何文件 import 已删除的 2D 模块 / 旧 2D 场景', () => {
  for (const file of walk(MP).filter((f) => f.endsWith('.ts'))) {
    const src = stripComments(readFileSync(file, 'utf8'));
    const re = /(?:from\s*|require\s*\(\s*)['"]([^'"]+)['"]/g;
    let m;
    while ((m = re.exec(src))) {
      assert.doesNotMatch(
        m[1].replace(/\.ts$/, ''),
        /\/(flip|particles|sprites?2d|draw2d|scenes\/(ceremony|single|five)2d)$/,
        relative(ROOT, file) + ' 仍引用 ' + m[1],
      );
    }
  }
});

ok('T3（L2）：预算只减面 / 减粒子 / 关阴影，仍保留 3D 网格', () => {
  const t3 = budgetFor('L2');
  assert.equal(t3.shadow, 0, 'T3 必须关阴影');
  assert.equal(t3.camera, false, 'T3 必须关镜头运动');
  assert.equal(t3.cavity, false, 'T3 必须关内腔 / 撕裂截面');
  assert.ok(t3.mesh >= 2, 'T3 仍须保留正面纹理网格');
  assert.ok(t3.confetti > 0 && t3.confetti < budgetFor('L1').confetti, 'T3 只减粒子，不清零');
});

ok('T3 渲染路径仍是 3D：透视纹理 + 逐面填充，且不启用阴影缓冲', () => {
  for (const k of Object.keys(stats)) stats[k] = 0;
  const scene = createFiveScene({ ...baseOpts, cards, mode: 'five', fast: false, tier: 'L2', onEvent: () => {} });
  scene.autoSlice();
  scene.update(2400); // 撕开 + 爆开：卡包 3D 实体 + 粒子
  scene.draw(ctx, 'L2');
  scene.update(9000); // 翻转后定格：五张 3D 薄板卡
  scene.draw(ctx, 'L2');
  assert.ok(stats.transform > 0, 'T3 应有透视纹理四边形的仿射变换');
  assert.ok(stats.clip > 0, 'T3 应有逐格裁剪');
  assert.ok(stats.drawImage > 0, 'T3 应有纹理绘制');
  assert.ok(stats.fill > 0, 'T3 应有逐面填充（几何仍在）');
  assert.equal(stats.setTransform, 0, 'T3 关阴影后不应再切到阴影缓冲');
});

ok('单抽 T3 同样是 3D 路径', () => {
  for (const k of Object.keys(stats)) stats[k] = 0;
  const scene = createSingleScene({ ...baseOpts, cards: [cards[3]], mode: 'single', fast: false, tier: 'L2', onEvent: () => {} });
  scene.autoSlice();
  scene.update(3600); // 定格：主角卡
  scene.draw(ctx, 'L2');
  assert.ok(stats.transform > 0 && stats.clip > 0 && stats.drawImage > 0, '单抽 T3 仍走透视贴图');
});

console.log(`3d-only PASS (${checks} checks)`);
