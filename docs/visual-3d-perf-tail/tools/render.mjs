/**
 * 第 4 批：离屏渲染 / 基准 / 关键帧工具（仅开发期，不进小程序包）。
 *
 * 用法（在本目录）：
 *   npm run frames    → ../frames/*.png（8 个关键帧，1080×1920）
 *   npm run ratios    → ../ratios/<比例>/<时刻>.png（9:16 / 9:19.5 / 3:4 / 1:1 / iPad 横屏）
 *   npm run bench     → ../bench.json + ../bench.md（avg / p50 / p95 / worst + 每秒窗口）
 *   npm run profile   → 终端输出热区表（按标签 / 按 canvas 操作）
 *   npm run video     → ../clips/ceremony.mp4 + ceremony.gif
 *   npm run cache     → ../cache-check.json（定格卡层缓存命中帧 vs 逐帧直出的像素差）
 *   npm run gate      → 尾帧门禁：T1 p95 ≤33.3ms / 平均 ≥50fps / T2、T3 不退化
 *   npm run mem       → ../mem.json（离屏缓存的实测峰值内存）
 *
 * 说明：这里用 @napi-rs/canvas 在 Node 里逐帧渲染，是「离屏 CPU 光栅」，
 * 不是真机、不是 DevTools、也不代表 GPU 路径；结论只能作为下限参考。
 */
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFiveScene } from '../../../miniprogram/engine/scenes/five.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, '..');

for (const [file, family] of [
  ['/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', 'Noto Sans CJK SC'],
  ['/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc', 'Noto Sans CJK SC'],
  ['/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 'DejaVu Sans'],
  ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 'DejaVu Sans'],
]) {
  if (existsSync(file)) {
    try {
      GlobalFonts.registerFromPath(file, family);
    } catch (e) {
      console.log('font register failed', file, e.message);
    }
  }
}

const W = 1080;
const H = 1920;

const CARDS = [
  { id: 'cet4:surgery', word: 'surgery', phonetic: '/ˈsɜːdʒəri/', zh: 'n. 外科；外科学', pos: 'n.', level: 'CET4', difficulty: 62, rarity: 'N' },
  { id: 'cet4:leap', word: 'leap', phonetic: '/liːp/', zh: 'v. 跳跃，剧增', pos: 'v.', level: 'CET4', difficulty: 41, rarity: 'R' },
  { id: 'cet4:permission', word: 'permission', phonetic: '/pəˈmɪʃn/', zh: 'n. 允许，许可', pos: 'n.', level: 'CET4', difficulty: 48, rarity: 'SR' },
  { id: 'cet6:ambiguous', word: 'ambiguous', phonetic: '/æmˈbɪɡjuəs/', zh: 'adj. 模棱两可的', pos: 'adj.', level: 'CET6', difficulty: 78, rarity: 'SSR' },
  { id: 'cet4:dose', word: 'dose', phonetic: '/dəʊs/', zh: 'n. 剂量，一剂', pos: 'n.', level: 'CET4', difficulty: 55, rarity: 'R' },
];

function makeScene(w, h, tier, canvas) {
  const ctx = canvas.getContext('2d');
  const scene = createFiveScene({
    ctx,
    width: w,
    height: h,
    dpr: 1,
    cards: CARDS,
    mode: 'five',
    fast: false,
    tier,
    onEvent: () => {},
    createCanvas: (cw, ch) => createCanvas(cw, ch),
  });
  return { scene, ctx };
}

/** 渲染 t 时刻的一帧（先提交，再一次性推进到 t） */
function renderAt(scene, ctx, t, tier) {
  scene.autoSlice();
  scene.update(Math.max(0, t - 200));
  scene.draw(ctx, tier);
}

const FRAMES = [
  { name: '01-rest', t: 700 },
  { name: '02-tear', t: 1250 },
  { name: '03-burst', t: 1980 },
  { name: '04-rise', t: 2900 },
  { name: '05-flip', t: 5350 },
  { name: '06-fan', t: 6300 },
  { name: '07-freeze', t: 9000 },
  { name: '08-ssr', t: 9800 },
];

function cmdFrames() {
  const dir = join(OUT, 'frames');
  mkdirSync(dir, { recursive: true });
  const canvas = createCanvas(W, H);
  for (const f of FRAMES) {
    const { scene, ctx } = makeScene(W, H, 'L0', canvas);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    renderAt(scene, ctx, f.t, 'L0');
    writeFileSync(join(dir, f.name + '.png'), canvas.toBuffer('image/png'));
    console.log('saved', f.name);
  }
}

const RATIOS = [
  [1080, 1920, '9x16'],
  [1080, 2340, '9x19.5'],
  [1080, 1440, '3x4'],
  [1080, 1080, '1x1'],
  [1362, 951, 'ipad-landscape'],
];
const RATIO_TIMES = [
  ['rest', 700],
  ['tear', 1250],
  ['freeze', 8800],
];

function cmdRatios() {
  for (const [w, h, name] of RATIOS) {
    const dir = join(OUT, 'ratios', name);
    mkdirSync(dir, { recursive: true });
    const canvas = createCanvas(w, h);
    for (const [label, t] of RATIO_TIMES) {
      const { scene, ctx } = makeScene(w, h, 'L0', canvas);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, w, h);
      renderAt(scene, ctx, t, 'L0');
      writeFileSync(join(dir, label + '.png'), canvas.toBuffer('image/png'));
    }
    console.log('saved', name, w + 'x' + h);
  }
}

function cmdBench() {
  const canvas = createCanvas(W, H);
  const results = [];
  const windows = {};
  for (const tier of ['L0', 'L1', 'L2']) {
    const { scene, ctx } = makeScene(W, H, tier, canvas);
    scene.autoSlice();
    for (let i = 0; i < 10; i += 1) {
      scene.update(16);
      scene.draw(ctx, tier);
    }
    const frameMs = [];
    const bins = new Map();
    const total = 12400;
    let t = 200;
    while (t < total) {
      const t0 = process.hrtime.bigint();
      scene.update(16.67);
      scene.draw(ctx, tier);
      const ms = Number(process.hrtime.bigint() - t0) / 1e6;
      frameMs.push(ms);
      const b = Math.floor(t / 1000);
      if (!bins.has(b)) bins.set(b, []);
      bins.get(b).push(ms);
      t += 16.67;
    }
    const sorted = frameMs.slice().sort((a, b) => a - b);
    const avg = frameMs.reduce((a, b) => a + b, 0) / frameMs.length;
    const p = (q) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];
    results.push({
      tier,
      frames: frameMs.length,
      avg,
      p50: p(0.5),
      p95: p(0.95),
      worst: sorted[sorted.length - 1],
      fps: 1000 / avg,
    });
    windows[tier] = [...bins.entries()].map(([sec, arr]) => ({
      sec,
      n: arr.length,
      avg: arr.reduce((a, b) => a + b, 0) / arr.length,
      p95: arr.slice().sort((a, b) => a - b)[Math.floor(arr.length * 0.95)],
    }));
    console.log(
      `${tier}: frames=${frameMs.length} avg=${avg.toFixed(2)} p50=${p(0.5).toFixed(2)} p95=${p(0.95).toFixed(2)} worst=${sorted[sorted.length - 1].toFixed(2)} fps≈${(1000 / avg).toFixed(1)}`,
    );
  }
  writeFileSync(
    join(OUT, 'bench.json'),
    JSON.stringify({ env: { raster: 'offscreen CPU (@napi-rs/canvas)', canvas: `${W}x${H}`, dpr: 1 }, results, windows }, null, 2),
  );
  const lines = results.map(
    (r) =>
      `| ${r.tier} | ${r.frames} | ${r.avg.toFixed(2)} | ${r.p50.toFixed(2)} | ${r.p95.toFixed(2)} | ${r.worst.toFixed(2)} | ${r.fps.toFixed(1)} |`,
  );
  writeFileSync(
    join(OUT, 'bench.md'),
    '| 档位 | 帧数 | 平均(ms) | p50(ms) | p95(ms) | 最差(ms) | 等效 fps |\n|---|---|---|---|---|---|---|\n' + lines.join('\n') + '\n',
  );
  console.log('windows:', JSON.stringify(windows).length, 'bytes');
}

function cmdVideo() {
  const dir = join(OUT, 'clips', 'frames');
  mkdirSync(dir, { recursive: true });
  const canvas = createCanvas(W, H);
  const { scene, ctx } = makeScene(W, H, 'L0', canvas);
  scene.autoSlice();
  const fps = 30;
  const total = 12400;
  let idx = 0;
  let t = 200;
  while (t < total) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    scene.update(1000 / fps);
    scene.draw(ctx, 'L0');
    writeFileSync(join(dir, `f${String(idx).padStart(4, '0')}.png`), canvas.toBuffer('image/png'));
    idx += 1;
    t += 1000 / fps;
  }
  console.log('frames', idx, '→ 用 ffmpeg 合成 mp4 / gif');
}

/** 定格卡层缓存校验：连续帧（缓存命中）与单帧直出的像素差 */
function cmdCache() {
  const canvas = createCanvas(W, H);
  const shot = (t, continuous) => {
    const { scene, ctx } = makeScene(W, H, 'L0', canvas);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (continuous) {
      scene.autoSlice();
      // 连续推进（走到定格阶段中间，cacheAge 不在重烘帧）
      let now = 0;
      while (now < t - 16.67) {
        scene.update(16.67);
        scene.draw(ctx, 'L0');
        now += 16.67;
      }
      scene.update(16.67);
      scene.draw(ctx, 'L0');
    } else {
      renderAt(scene, ctx, t, 'L0');
    }
    const d = ctx.getImageData(0, 0, W, H).data;
    return { buf: Buffer.from(d), canvas };
  };
  const out = [];
  for (const t of [7600, 8600, 9600]) {
    const a = shot(t, true);
    const b = shot(t, false);
    let sum = 0;
    let max = 0;
    let over8 = 0;
    for (let i = 0; i < a.buf.length; i += 4) {
      const d = (Math.abs(a.buf[i] - b.buf[i]) + Math.abs(a.buf[i + 1] - b.buf[i + 1]) + Math.abs(a.buf[i + 2] - b.buf[i + 2])) / 3;
      sum += d;
      if (d > max) max = d;
      if (d > 8) over8 += 1;
    }
    const n = a.buf.length / 4;
    out.push({ t, mean: sum / n, max, over8Pct: (over8 * 100) / n });
    console.log(`cache @${t}ms mean=${(sum / n).toFixed(3)} max=${max.toFixed(0)} >8=${((over8 * 100) / n).toFixed(2)}%`);
  }
  writeFileSync(join(OUT, 'cache-check.json'), JSON.stringify(out, null, 2));
}

/** 尾帧门禁（第 5 批）：把 bench 的口径固化成可执行的断言，失败退出码 1 */
function cmdGate() {
  const canvas = createCanvas(W, H);
  // L0 用本批目标（p95 ≤33.3 = 30fps 底线）；L1/L2 用第 4 批实测值 +3% 容差，守「不退化」
  const TARGET = { L0: { p95: 33.3, avgMax: 20.0 }, L1: { p95: 33.1, avgMax: 19.9 }, L2: { p95: 21.6, avgMax: 15.7 } };
  const rows = [];
  let failed = 0;
  for (const tier of ['L0', 'L1', 'L2']) {
    const { scene, ctx } = makeScene(W, H, tier, canvas);
    scene.autoSlice();
    for (let i = 0; i < 10; i += 1) {
      scene.update(16);
      scene.draw(ctx, tier);
    }
    const frameMs = [];
    let t = 200;
    while (t < 12400) {
      const t0 = process.hrtime.bigint();
      scene.update(16.67);
      scene.draw(ctx, tier);
      frameMs.push(Number(process.hrtime.bigint() - t0) / 1e6);
      t += 16.67;
    }
    const sorted = frameMs.slice().sort((a, b) => a - b);
    const avg = frameMs.reduce((a, b) => a + b, 0) / frameMs.length;
    const p95 = sorted[Math.floor(sorted.length * 0.95)];
    const worst = sorted[sorted.length - 1];
    const tgt = TARGET[tier];
    const okP95 = p95 <= tgt.p95;
    const okAvg = avg <= tgt.avgMax;
    if (!okP95 || !okAvg) failed += 1;
    rows.push({ tier, avg, p95, worst, fps: 1000 / avg, okP95, okAvg, tgt });
    console.log(
      `${tier}: avg=${avg.toFixed(2)}ms(${(1000 / avg).toFixed(1)}fps) p95=${p95.toFixed(2)}ms worst=${worst.toFixed(2)}ms ` +
        `${okP95 ? 'PASS' : 'FAIL'} p95≤${tgt.p95} / ${okAvg ? 'PASS' : 'FAIL'} avg≤${tgt.avgMax}`,
    );
  }
  writeFileSync(join(OUT, 'gate.json'), JSON.stringify({ env: 'offscreen CPU raster', rows }, null, 2));
  process.exitCode = failed ? 1 : 0;
}

/** 离屏缓存的实际峰值内存（rss/external 采样 + 画布理论占用） */
function cmdMem() {
  const canvas = createCanvas(W, H);
  const { scene, ctx } = makeScene(W, H, 'L0', canvas);
  scene.autoSlice();
  const base = process.memoryUsage();
  let peakRss = base.rss;
  let peakExt = base.external;
  let t = 200;
  while (t < 12400) {
    scene.update(16.67);
    scene.draw(ctx, 'L0');
    t += 16.67;
    if (Math.round(t) % 500 < 17) {
      const m = process.memoryUsage();
      if (m.rss > peakRss) peakRss = m.rss;
      if (m.external > peakExt) peakExt = m.external;
    }
  }
  const end = process.memoryUsage();
  const out = {
    env: 'offscreen CPU raster (@napi-rs/canvas) / Node ' + process.version,
    note: 'rss/external 是进程级采样，含 Node 堆与字体；画布理论占用单列，便于和真机内存对照',
    canvasBytes: {
      main: W * H * 4,
      bgFull: W * H * 4,
      cardCache: W * H * 4,
      shadow: Math.ceil(W / 4) * Math.ceil(H / 4) * 4,
      glowCache: 960 * 960 * 4,
    },
    rssBaseMB: base.rss / 1048576,
    rssPeakMB: peakRss / 1048576,
    externalBaseMB: base.external / 1048576,
    externalPeakMB: peakExt / 1048576,
    externalEndMB: end.external / 1048576,
  };
  out.canvasBytes.total = Object.values(out.canvasBytes).reduce((a, b) => a + b, 0);
  writeFileSync(join(OUT, 'mem.json'), JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
}

const cmd = process.argv[2] || 'frames';
if (cmd === 'frames') cmdFrames();
else if (cmd === 'ratios') cmdRatios();
else if (cmd === 'bench') cmdBench();
else if (cmd === 'video') cmdVideo();
else if (cmd === 'cache') cmdCache();
else if (cmd === 'gate') cmdGate();
else if (cmd === 'mem') cmdMem();
else console.log('unknown command', cmd);
