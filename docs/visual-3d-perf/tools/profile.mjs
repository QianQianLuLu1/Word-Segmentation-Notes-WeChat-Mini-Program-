/**
 * 第 4 批：渲染热区剖析（开发期工具，不参与打包）。
 *
 * 用法：
 *   node --experimental-loader ../../../tests/ts-loader.mjs profile.mjs windows L0
 *   node --experimental-loader ../../../tests/ts-loader.mjs profile.mjs trace L0 1984
 *   node --experimental-loader ../../../tests/ts-loader.mjs profile.mjs trace L0 9000
 *
 * 做法：包一层 canvas 2d context，按「绘制标签」（pack/card/glow/confetti/…）+「canvas 操作」
 * 两个维度累计耗时；trace 模式额外抓调用点，用来定位具体函数。
 * 注意：包一层会带来 ~1-2ms/帧 的额外开销，绝对时间偏大，只看占比与前后对比。
 */
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.PROF_ROOT || join(HERE, '../../..');

for (const [file, family] of [
  ['/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', 'Noto Sans CJK SC'],
  ['/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc', 'Noto Sans CJK SC'],
]) {
  if (existsSync(file)) {
    try {
      GlobalFonts.registerFromPath(file, family);
    } catch (e) {
      /* ignore */
    }
  }
}

const { createFiveScene } = await import(ROOT + '/miniprogram/engine/scenes/five.ts');
const { DrawList } = await import(ROOT + '/miniprogram/engine/three/drawlist.ts');

const W = 1080;
const H = 1920;
const CARDS = [
  { id: 'cet4:surgery', word: 'surgery', phonetic: '/ˈsɜːdʒəri/', zh: 'n. 外科', pos: 'n.', level: 'CET4', difficulty: 62, rarity: 'N' },
  { id: 'cet4:leap', word: 'leap', phonetic: '/liːp/', zh: 'v. 跳跃', pos: 'v.', level: 'CET4', difficulty: 41, rarity: 'R' },
  { id: 'cet4:permission', word: 'permission', phonetic: '/pəˈmɪʃn/', zh: 'n. 许可', pos: 'n.', level: 'CET4', difficulty: 48, rarity: 'SR' },
  { id: 'cet6:ambiguous', word: 'ambiguous', phonetic: '/æmˈbɪɡjuəs/', zh: 'adj. 模糊', pos: 'adj.', level: 'CET6', difficulty: 78, rarity: 'SSR' },
  { id: 'cet4:dose', word: 'dose', phonetic: '/dəʊs/', zh: 'n. 剂量', pos: 'n.', level: 'CET4', difficulty: 55, rarity: 'R' },
];

let LABEL = 'stage';
let TRACE = false;
const traces = [];
const now = () => Number(process.hrtime.bigint()) / 1e6;
let bb = { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 };

function site() {
  const lines = String(new Error().stack).split('\n').slice(1);
  for (const l of lines) {
    if (l.includes('profile.mjs')) continue;
    return l.trim().replace(/^at\s+/, '').replace(/^.*\/miniprogram\//, '');
  }
  return '';
}

function trackPt(x, y) {
  if (typeof x !== 'number' || typeof y !== 'number') return;
  if (x < bb.x0) bb.x0 = x;
  if (x > bb.x1) bb.x1 = x;
  if (y < bb.y0) bb.y0 = y;
  if (y > bb.y1) bb.y1 = y;
}

function wrapCtx(ctx, fixedLabel) {
  if (ctx.__profWrapped) return ctx;
  ctx.__profWrapped = true;
  const patch = (m, fn) => {
    const orig = ctx[m];
    if (typeof orig !== 'function') return;
    ctx[m] = function (...args) {
      return fn(orig, args);
    };
  };
  patch('drawImage', (orig, args) => {
    const t0 = now();
    const r = orig.apply(ctx, args);
    const dt = now() - t0;
    if (TRACE) {
      const src = args.length >= 9 ? [args[3], args[4]] : [args[1], args[2]];
      const dst = args.length >= 9 ? [args[7], args[8]] : [args[3], args[4]];
      traces.push({ op: 'drawImage', site: site(), label: fixedLabel || LABEL, ms: dt, src: Math.round((src[0] * src[1]) / 1000) + 'k', dst: Math.round((dst[0] * dst[1]) / 1000) + 'k', w: Math.round(dst[0] || 0) });
    }
    return r;
  });
  patch('fill', (orig, args) => {
    const t0 = now();
    const r = orig.apply(ctx, args);
    const dt = now() - t0;
    if (TRACE) {
      traces.push({ op: 'fill', site: site(), label: fixedLabel || LABEL, ms: dt, area: Math.round((Math.max(0, bb.x1 - bb.x0) * Math.max(0, bb.y1 - bb.y0)) / 1000) + 'k', op2: ctx.globalCompositeOperation });
    }
    return r;
  });
  patch('stroke', (orig, args) => {
    const t0 = now();
    const r = orig.apply(ctx, args);
    if (TRACE) traces.push({ op: 'stroke', site: site(), label: fixedLabel || LABEL, ms: now() - t0, lw: ctx.lineWidth });
    return r;
  });
  patch('clip', (orig, args) => {
    const t0 = now();
    const r = orig.apply(ctx, args);
    if (TRACE) traces.push({ op: 'clip', site: site(), label: fixedLabel || LABEL, ms: now() - t0 });
    return r;
  });
  for (const m of ['beginPath', 'moveTo', 'lineTo', 'arc', 'quadraticCurveTo', 'bezierCurveTo', 'closePath']) {
    patch(m, (orig, args) => {
      if (m === 'beginPath') bb = { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 };
      else if (m === 'moveTo' || m === 'lineTo') trackPt(args[0], args[1]);
      else if (m === 'arc') {
        trackPt(args[0] - args[2], args[1] - args[2]);
        trackPt(args[0] + args[2], args[1] + args[2]);
      }
      return orig.apply(ctx, args);
    });
  }
  return ctx;
}

function classify(fn) {
  let src = '';
  try {
    src = Function.prototype.toString.call(fn);
  } catch (e) {
    return 'other';
  }
  if (src.includes('drawPack3D')) return 'pack';
  if (src.includes('drawCardSlab')) return 'card';
  if (src.includes('glowBillboard') || src.includes('glowRings')) return 'glow';
  if (src.includes('quadPath')) return 'confetti';
  if (src.includes('star4')) return 'spark';
  if (src.includes('clX')) return 'ribbon';
  return 'other';
}

const LIST_LABELS = new WeakMap();
const origPush = DrawList.prototype.push;
DrawList.prototype.push = function (depth, fn) {
  LIST_LABELS.set(fn, classify(fn));
  return origPush.call(this, depth, fn);
};
const origFlush = DrawList.prototype.flush;
DrawList.prototype.flush = function (ctx) {
  this.sort();
  const o = this.order;
  for (let i = 0; i < this.n; i += 1) {
    const fn = this.fns[o[i]];
    if (!fn) continue;
    LABEL = LIST_LABELS.get(fn) || 'other';
    fn(ctx);
  }
  LABEL = 'stage';
};

const canvas = createCanvas(W, H);
const ctx = wrapCtx(canvas.getContext('2d'));

function mk(tier) {
  const scene = createFiveScene({
    ctx,
    width: W,
    height: H,
    dpr: 1,
    cards: CARDS,
    mode: 'five',
    fast: false,
    tier,
    onEvent: () => {},
    createCanvas: (w, h) => createCanvas(w, h),
  });
  scene.autoSlice();
  return scene;
}

const cmd = process.argv[2] || 'windows';
const tier = process.argv[3] || 'L0';

if (cmd === 'windows') {
  const scene = mk(tier);
  for (let i = 0; i < 12; i += 1) {
    scene.update(16);
    scene.draw(ctx, tier);
  }
  const bins = new Map();
  const frames = [];
  let t = 200;
  while (t < 12400) {
    const t0 = now();
    scene.update(16.67);
    scene.draw(ctx, tier);
    const dt = now() - t0;
    frames.push(dt);
    const b = Math.floor(t / 1000);
    if (!bins.has(b)) bins.set(b, []);
    bins.get(b).push(dt);
    t += 16.67;
  }
  const sorted = frames.slice().sort((a, b) => a - b);
  console.log(`=== ${tier}（含剖析开销）frames=${frames.length} avg=${(frames.reduce((a, b) => a + b, 0) / frames.length).toFixed(2)}ms p95=${sorted[Math.floor(frames.length * 0.95)].toFixed(2)}ms ===`);
  for (const [b, arr] of [...bins.entries()].sort((a, b) => a[0] - b[0])) {
    const s = arr.slice().sort((x, y) => x - y);
    console.log(`  ${String(b).padStart(2)}s  n=${String(arr.length).padStart(3)} avg=${(arr.reduce((x, y) => x + y, 0) / arr.length).toFixed(2)} p95=${s[Math.floor(s.length * 0.95)].toFixed(2)}`);
  }
} else if (cmd === 'trace') {
  const scene = mk(tier);
  const target = Number(process.argv[4] || 1984);
  for (let i = 0; i < 12; i += 1) {
    scene.update(16);
    scene.draw(ctx, tier);
  }
  let t = 200;
  while (t + 16.67 < target) {
    scene.update(16.67);
    scene.draw(ctx, tier);
    t += 16.67;
  }
  scene.update(16.67);
  TRACE = true;
  const t0 = now();
  scene.draw(ctx, tier);
  const total = now() - t0;
  TRACE = false;
  console.log(`=== trace ${tier} t≈${Math.round(t + 16.67)}ms total=${total.toFixed(2)}ms（含调用点抓取开销） ===`);
  const agg = new Map();
  for (const tr of traces) {
    const key = tr.op + '|' + tr.label + '|' + (tr.site || '') + '|' + (tr.op === 'drawImage' ? tr.w + 'px' : tr.op === 'fill' ? tr.area : '');
    const e = agg.get(key) || { n: 0, ms: 0 };
    e.n += 1;
    e.ms += tr.ms;
    agg.set(key, e);
  }
  for (const [k, v] of [...agg.entries()].sort((a, b) => b[1].ms - a[1].ms).slice(0, 18)) {
    console.log(`  ${k.padEnd(48)} n=${String(v.n).padStart(3)} ${v.ms.toFixed(2)}ms`);
  }
}
