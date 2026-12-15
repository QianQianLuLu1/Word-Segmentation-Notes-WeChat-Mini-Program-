/**
 * 第 5 批：尾帧收口专用的离屏剖析工具（开发期，不参与打包）。
 *
 * 和前一批的 profile.mjs 的区别：
 *   - 不抓调用栈（profile.mjs 每调用一次 new Error().stack，单帧会多出 10–20ms），
 *     这里只按「canvas 操作 × 绘制标签」聚合，绝对时间更接近真实；
 *   - 额外统计 save/restore、clip、globalCompositeOperation 赋值次数 ——
 *     这三项是 Canvas 2D 在 CPU 光栅下的隐性开销；
 *   - 输出 JSON，供 report.md / bench.json 直接引用。
 *
 * 用法（在本目录）：
 *   node --experimental-loader ../../../tests/ts-loader.mjs prof.mjs frames L0
 *   node --experimental-loader ../../../tests/ts-loader.mjs prof.mjs ops L0
 *   node --experimental-loader ../../../tests/ts-loader.mjs prof.mjs trace L0 2400
 *
 * 注意：这是「离屏 CPU 光栅」(@napi-rs/canvas)，不是真机、不是 DevTools。
 */
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { existsSync, writeFileSync } from 'node:fs';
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

const CARDS = [
  { id: 'cet4:surgery', word: 'surgery', phonetic: '/ˈsɜːdʒəri/', zh: 'n. 外科；外科学', pos: 'n.', level: 'CET4', difficulty: 62, rarity: 'N' },
  { id: 'cet4:leap', word: 'leap', phonetic: '/liːp/', zh: 'v. 跳跃，剧增', pos: 'v.', level: 'CET4', difficulty: 41, rarity: 'R' },
  { id: 'cet4:permission', word: 'permission', phonetic: '/pəˈmɪʃn/', zh: 'n. 允许，许可', pos: 'n.', level: 'CET4', difficulty: 48, rarity: 'SR' },
  { id: 'cet6:ambiguous', word: 'ambiguous', phonetic: '/æmˈbɪɡjuəs/', zh: 'adj. 模棱两可的', pos: 'adj.', level: 'CET6', difficulty: 78, rarity: 'SSR' },
  { id: 'cet4:dose', word: 'dose', phonetic: '/dəʊs/', zh: 'n. 剂量，一剂', pos: 'n.', level: 'CET4', difficulty: 55, rarity: 'R' },
];

const W = 1080;
const H = 1920;
const TOTAL = 12400;
const STEP = 16.67;

const nowMs = () => Number(process.hrtime.bigint()) / 1e6;

/* ---------------- 绘制标签（按 DrawList 闭包源码分类） ---------------- */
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
  if (src.includes('drawEnd')) return 'end';
  return 'other';
}

let LABEL = 'stage';
const LIST_LABELS = new WeakMap();

const { createFiveScene } = await import(ROOT + '/miniprogram/engine/scenes/five.ts');
const { DrawList } = await import(ROOT + '/miniprogram/engine/three/drawlist.ts');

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

/* ---------------- 计数 / 计时包装 ---------------- */
const OPS = ['drawImage', 'fill', 'stroke', 'clip', 'fillRect', 'fillText', 'save', 'restore', 'setTransform', 'transform', 'clearRect',
  'beginPath', 'moveTo', 'lineTo', 'arc', 'arcTo', 'closePath', 'quadraticCurveTo', 'bezierCurveTo'];
const agg = new Map();
let gcoSets = 0;
let curGco = 'source-over';

function key(op, label) {
  return op + '|' + label;
}

let INWIN = true;

function bump(op, label, dt, extra) {
  if (!INWIN) return;
  const k = key(op, label);
  let e = agg.get(k);
  if (!e) {
    e = { op, label, n: 0, ms: 0, extra: extra || null };
    agg.set(k, e);
  }
  e.n += 1;
  e.ms += dt;
  if (extra && !e.extra) e.extra = extra;
  return e;
}

let TRACE = false;
const traceRows = [];

function wrapCtx(ctx) {
  for (const op of OPS) {
    const orig = ctx[op];
    if (typeof orig !== 'function') continue;
    ctx[op] = function (...args) {
      const label = LABEL;
      const t0 = nowMs();
      const r = orig.apply(ctx, args);
      const dt = nowMs() - t0;
      let extra = null;
      if (op === 'drawImage') {
        const dw = args.length >= 9 ? args[7] : args[3];
        const dh = args.length >= 9 ? args[8] : args[4];
        extra = Math.round(Math.abs(dw || 0) * Math.abs(dh || 0) / 1000) + 'k';
      }
      bump(op, label, dt, extra);
      if (TRACE) traceRows.push({ op, label, ms: dt, gco: curGco, extra });
      return r;
    };
  }
  // globalCompositeOperation 是访问器属性：用同名自有属性遮住，顺带统计切换次数
  const desc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(ctx), 'globalCompositeOperation');
  if (desc && desc.get) {
    Object.defineProperty(ctx, 'globalCompositeOperation', {
      configurable: true,
      get() {
        return desc.get.call(ctx);
      },
      set(v) {
        if (v !== curGco) {
          gcoSets += 1;
          curGco = v;
        }
        desc.set.call(ctx, v);
      },
    });
  }
  return ctx;
}

/* ---------------- 场景 ---------------- */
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

function percentile(sorted, q) {
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];
}

const cmd = process.argv[2] || 'frames';
const tier = process.argv[3] || 'L0';

if (cmd === 'frames') {
  // 纯帧时间（不做逐 op 计时）：avg / p50 / p95 / worst + 每秒窗口
  const raw = createCanvas(W, H);
  const rctx = raw.getContext('2d');
  const scene = createFiveScene({
    ctx: rctx,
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
  for (let i = 0; i < 10; i += 1) {
    scene.update(16);
    scene.draw(rctx, tier);
  }
  const frames = [];
  const frameT = [];
  const bins = new Map();
  let t = 200;
  while (t < TOTAL) {
    const t0 = nowMs();
    scene.update(STEP);
    scene.draw(rctx, tier);
    const ms = nowMs() - t0;
    frames.push(ms);
    frameT.push(Math.round(t));
    const b = Math.floor(t / 1000);
    if (!bins.has(b)) bins.set(b, []);
    bins.get(b).push(ms);
    t += STEP;
  }
  const sorted = frames.slice().sort((a, b) => a - b);
  const windows = [...bins.entries()].map(([sec, arr]) => {
    const s = arr.slice().sort((a, b) => a - b);
    return { sec, n: arr.length, avg: arr.reduce((a, b) => a + b, 0) / arr.length, p95: percentile(s, 0.95) };
  });
  const out = {
    tier,
    frames: frames.length,
    avg: frames.reduce((a, b) => a + b, 0) / frames.length,
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    p99: percentile(sorted, 0.99),
    worst: sorted[sorted.length - 1],
    fps: 1000 / (frames.reduce((a, b) => a + b, 0) / frames.length),
    windows,
    top: frames
      .map((ms, i) => ({ t: frameT[i], ms }))
      .sort((a, b) => b.ms - a.ms)
      .slice(0, 20),
    all: frames.map((ms, i) => ({ t: frameT[i], ms })),
  };
  console.log(JSON.stringify(out, null, 2));
  if (process.env.PROF_OUT) writeFileSync(process.env.PROF_OUT, JSON.stringify(out, null, 2));
} else if (cmd === 'ops') {
  // 全程逐 op 聚合（带包装开销，看占比）
  const scene = mk(tier);
  for (let i = 0; i < 10; i += 1) {
    scene.update(16);
    scene.draw(ctx, tier);
  }
  let t = 200;
  const frameTimes = [];
  while (t < TOTAL) {
    const t0 = nowMs();
    scene.update(STEP);
    scene.draw(ctx, tier);
    frameTimes.push(nowMs() - t0);
    t += STEP;
  }
  const rows = [...agg.values()].sort((a, b) => b.ms - a.ms);
  const totalMs = rows.reduce((a, b) => a + b.ms, 0);
  console.log(`=== ops ${tier}（含包装开销）frames=${frameTimes.length} avg=${(frameTimes.reduce((a, b) => a + b, 0) / frameTimes.length).toFixed(2)}ms 画布操作合计=${totalMs.toFixed(0)}ms gco切换=${gcoSets} ===`);
  for (const r of rows.slice(0, 30)) {
    const perFrame = (r.ms / frameTimes.length).toFixed(3);
    console.log(`  ${(r.op + '|' + r.label).padEnd(26)} n=${String(r.n).padStart(6)} ${r.ms.toFixed(1).padStart(8)}ms  ${perFrame.padStart(7)}ms/帧  ${r.extra || ''}`);
  }
  const out = { tier, frames: frameTimes.length, gcoSets, ops: rows };
  if (process.env.PROF_OUT) writeFileSync(process.env.PROF_OUT, JSON.stringify(out, null, 2));
} else if (cmd === 'window') {
  // 只统计一段时间窗内的逐 op 开销（爆开 1.7–3.5s / 定格 7.5–10.8s），看这段时间到底在干什么
  const from = Number(process.argv[4] || 1720);
  const to = Number(process.argv[5] || 3500);
  const scene = mk(tier);
  for (let i = 0; i < 10; i += 1) {
    scene.update(16);
    scene.draw(ctx, tier);
  }
  agg.clear();
  gcoSets = 0;
  let t = 200;
  let n = 0;
  let sum = 0;
  while (t < TOTAL) {
    const inWin = t >= from && t < to;
    INWIN = inWin;
    const t0 = nowMs();
    scene.update(STEP);
    scene.draw(ctx, tier);
    const ms = nowMs() - t0;
    if (inWin) {
      n += 1;
      sum += ms;
    }
    t += STEP;
  }
  INWIN = true;
  const rows = [...agg.values()].sort((a, b) => b.ms - a.ms);
  console.log(`=== window ${tier} ${from}–${to}ms frames=${n} avg=${(sum / Math.max(1, n)).toFixed(2)}ms gco切换=${gcoSets}（${(gcoSets / Math.max(1, n)).toFixed(2)}/帧） ===`);
  for (const r of rows.slice(0, 26)) {
    console.log(`  ${(r.op + '|' + r.label).padEnd(26)} n=${String(r.n).padStart(6)} ${(r.n / Math.max(1, n)).toFixed(1).padStart(7)}/帧 ${r.ms.toFixed(1).padStart(8)}ms  ${(r.ms / Math.max(1, n)).toFixed(3).padStart(7)}ms/帧`);
  }
  const out = { tier, from, to, frames: n, avg: sum / Math.max(1, n), gcoSets, ops: rows };
  if (process.env.PROF_OUT) writeFileSync(process.env.PROF_OUT, JSON.stringify(out, null, 2));
} else if (cmd === 'trace') {
  const scene = mk(tier);
  const target = Number(process.argv[4] || 2400);
  for (let i = 0; i < 10; i += 1) {
    scene.update(16);
    scene.draw(ctx, tier);
  }
  let t = 200;
  while (t + STEP < target) {
    scene.update(STEP);
    scene.draw(ctx, tier);
    t += STEP;
  }
  agg.clear();
  gcoSets = 0;
  scene.update(STEP);
  TRACE = true;
  const t0 = nowMs();
  scene.draw(ctx, tier);
  const total = nowMs() - t0;
  TRACE = false;
  console.log(`=== trace ${tier} t≈${Math.round(t + STEP)}ms total=${total.toFixed(2)}ms（含包装开销，不含调用栈抓取）gco切换=${gcoSets} ===`);
  const byKey = new Map();
  for (const r of traceRows) {
    const k = r.op + '|' + r.label + '|' + (r.extra || '');
    const e = byKey.get(k) || { n: 0, ms: 0 };
    e.n += 1;
    e.ms += r.ms;
    byKey.set(k, e);
  }
  for (const [k, v] of [...byKey.entries()].sort((a, b) => b[1].ms - a[1].ms).slice(0, 22)) {
    console.log(`  ${k.padEnd(42)} n=${String(v.n).padStart(4)} ${v.ms.toFixed(2)}ms`);
  }
  const byLabel = new Map();
  for (const r of traceRows) {
    const e = byLabel.get(r.label) || { n: 0, ms: 0 };
    e.n += 1;
    e.ms += r.ms;
    byLabel.set(r.label, e);
  }
  console.log('  --- 按标签 ---');
  for (const [k, v] of [...byLabel.entries()].sort((a, b) => b[1].ms - a[1].ms)) {
    console.log(`  ${k.padEnd(42)} n=${String(v.n).padStart(4)} ${v.ms.toFixed(2)}ms`);
  }
  if (process.env.PROF_OUT) writeFileSync(process.env.PROF_OUT, JSON.stringify({ tier, total, gcoSets, rows: traceRows }, null, 2));
}
