/**
 * 离屏渲染 / 基准工具（仅开发期，不参与小程序打包）。
 *
 * 用法：
 *   node --experimental-loader ../../../tests/ts-loader.mjs render3d.mjs shots
 *   node --experimental-loader ../../../tests/ts-loader.mjs render3d.mjs bench
 *   node --experimental-loader ../../../tests/ts-loader.mjs render3d.mjs video
 *
 * 说明：这里用 @napi-rs/canvas 在 Node 里逐帧渲染 1080×1920，
 * 得到的是「离屏基准」，不等于真机帧率；真机受 GPU/驱动/JS 引擎影响。
 */
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFiveScene } from '../../../miniprogram/engine/scenes/five.ts';
import { createSingleScene } from '../../../miniprogram/engine/scenes/single.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, '..');

for (const [file, family] of [
  ['/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', 'Noto Sans CJK SC'],
  ['/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc', 'Noto Sans CJK SC'],
  // 音标字体链的第一顺位：离屏环境必须注册，否则 canvas 会回退到 CJK 字体继续渲染 tofu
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

function makeScene(mode, fast, tier, canvas) {
  const ctx = canvas.getContext('2d');
  const opts = {
    ctx,
    width: W,
    height: H,
    dpr: 1,
    cards: mode === 'single' ? [CARDS[3]] : CARDS,
    mode,
    fast,
    tier,
    onEvent: () => {},
    createCanvas: (w, h) => createCanvas(w, h),
  };
  const scene = mode === 'five' ? createFiveScene(opts) : createSingleScene(opts);
  return { scene, ctx };
}

/** 渲染 t 时刻的一帧（先提交，再一次性推进到 t） */
function renderAt(scene, ctx, t, tier) {
  scene.autoSlice();
  scene.update(Math.max(0, t - 200));
  scene.draw(ctx, tier);
}

function cmdShots() {
  const dir = join(OUT, 'frames');
  mkdirSync(dir, { recursive: true });
  const canvas = createCanvas(W, H);
  const specs = [
    { name: '01-rest', t: 700, tier: 'L0' },
    { name: '02-tear', t: 1250, tier: 'L0' },
    { name: '03-burst', t: 1980, tier: 'L0' },
    { name: '04-rise', t: 2900, tier: 'L0' },
    { name: '05-flip', t: 5350, tier: 'L0' },
    { name: '06-fan', t: 6300, tier: 'L0' },
    { name: '07-freeze', t: 9000, tier: 'L0' },
    { name: '08-ssr', t: 9800, tier: 'L0' },
    { name: '09-t2-fan', t: 6300, tier: 'L1' },
    { name: '10-t3-fan', t: 6300, tier: 'L2' },
  ];
  for (const s of specs) {
    const { scene, ctx } = makeScene('five', false, s.tier, canvas);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    renderAt(scene, ctx, s.t, s.tier);
    const file = join(dir, s.name + '.png');
    writeFileSync(file, canvas.toBuffer('image/png'));
    console.log('saved', file);
  }
  // 单抽（6s）
  const single = [
    { name: '11-single-flip', t: 3050 },
    { name: '12-single-freeze', t: 4650 },
  ];
  for (const s of single) {
    const { scene, ctx } = makeScene('single', false, 'L0', canvas);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    renderAt(scene, ctx, s.t, 'L0');
    const file = join(dir, s.name + '.png');
    writeFileSync(file, canvas.toBuffer('image/png'));
    console.log('saved', file);
  }
}

function cmdBench() {
  const canvas = createCanvas(W, H);
  const results = [];
  for (const tier of ['L0', 'L1', 'L2']) {
    const { scene, ctx } = makeScene('five', false, tier, canvas);
    scene.autoSlice();
    // 预热（含烘焙）
    for (let i = 0; i < 10; i++) {
      scene.update(16);
      scene.draw(ctx, tier);
    }
    const frameMs = [];
    const total = 12400;
    let t = 200;
    while (t < total) {
      const t0 = process.hrtime.bigint();
      scene.update(16.67);
      scene.draw(ctx, tier);
      const t1 = process.hrtime.bigint();
      frameMs.push(Number(t1 - t0) / 1e6);
      t += 16.67;
    }
    frameMs.sort((a, b) => a - b);
    const sum = frameMs.reduce((a, b) => a + b, 0);
    const avg = sum / frameMs.length;
    const p95 = frameMs[Math.floor(frameMs.length * 0.95)];
    const worst = frameMs[frameMs.length - 1];
    results.push({ tier, frames: frameMs.length, avg, p95, worst, fps: 1000 / avg });
    console.log(
      `${tier}: frames=${frameMs.length} avg=${avg.toFixed(2)}ms p95=${p95.toFixed(2)}ms worst=${worst.toFixed(2)}ms fps≈${(1000 / avg).toFixed(1)}`,
    );
  }
  writeFileSync(join(OUT, 'bench.json'), JSON.stringify(results, null, 2));
  const lines = results.map(
    (r) =>
      `| ${r.tier} | ${r.frames} | ${r.avg.toFixed(2)} | ${r.p95.toFixed(2)} | ${r.worst.toFixed(2)} | ${r.fps.toFixed(1)} |`,
  );
  writeFileSync(join(OUT, 'bench.md'), '| 档位 | 帧数 | 平均(ms) | p95(ms) | 最差(ms) | 等效 fps |\n|---|---|---|---|---|---|\n' + lines.join('\n') + '\n');
}

function cmdVideo() {
  const dir = join(OUT, 'frames-video');
  mkdirSync(dir, { recursive: true });
  const canvas = createCanvas(W, H);
  const { scene, ctx } = makeScene('five', false, 'L0', canvas);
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
  console.log('frames', idx);
}

/** 四种屏幕比例的适配检查（同一时间码） */
function cmdRatios() {
  const dir = join(OUT, 'frames-ratios');
  mkdirSync(dir, { recursive: true });
  const sizes = [
    [1080, 1920, '9x16'],
    [1080, 2340, '9x19.5'],
    [1080, 1440, '3x4'],
    [1080, 1080, '1x1'],
  ];
  for (const [w, h, name] of sizes) {
    const canvas = createCanvas(w, h);
    const ctx = canvas.getContext('2d');
    const opts = {
      ctx,
      width: w,
      height: h,
      dpr: 1,
      cards: CARDS,
      mode: 'five',
      fast: false,
      tier: 'L0',
      onEvent: () => {},
      createCanvas: (cw, ch) => createCanvas(cw, ch),
    };
    const scene = createFiveScene(opts);
    scene.autoSlice();
    scene.update(8800);
    scene.draw(ctx, 'L0');
    writeFileSync(join(dir, `freeze-${name}.png`), canvas.toBuffer('image/png'));
    console.log('saved', name, w + 'x' + h);
  }
}

const cmd = process.argv[2] || 'shots';
if (cmd === 'shots') cmdShots();
else if (cmd === 'bench') cmdBench();
else if (cmd === 'video') cmdVideo();
else if (cmd === 'ratios') cmdRatios();
else console.log('unknown command', cmd);
