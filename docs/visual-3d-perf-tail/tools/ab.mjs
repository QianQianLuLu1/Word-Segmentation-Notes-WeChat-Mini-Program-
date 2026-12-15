/**
 * 第 5 批：A/B 像素对比（同一时刻、连续播放后的同一帧）。
 *
 * 用法（在 tools 目录）：
 *   # 1) 优化后工作区渲染一套帧
 *   node --experimental-loader ../../../tests/ts-loader.mjs ab.mjs render after
 *   # 2) 基线 worktree 渲染同一套帧
 *   PROF_ROOT=/workspace/baseline-7b3fb44 node --experimental-loader ../../../tests/ts-loader.mjs ab.mjs render before
 *   # 3) 逐帧算差
 *   node ab.mjs diff before after
 *
 * 为什么必须「连续播放」再截帧：定格卡层缓存、底图烘焙、粒子闭式解都依赖前面的帧，
 * 直接跳到 t 渲染出来的画面和演出里的真实画面不同，那就不是在比同一个东西。
 */
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.PROF_ROOT || join(HERE, '../../..');
const OUT = join(HERE, '..');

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

const W = 1080;
const H = 1920;
const CARDS = [
  { id: 'cet4:surgery', word: 'surgery', phonetic: '/ˈsɜːdʒəri/', zh: 'n. 外科；外科学', pos: 'n.', level: 'CET4', difficulty: 62, rarity: 'N' },
  { id: 'cet4:leap', word: 'leap', phonetic: '/liːp/', zh: 'v. 跳跃，剧增', pos: 'v.', level: 'CET4', difficulty: 41, rarity: 'R' },
  { id: 'cet4:permission', word: 'permission', phonetic: '/pəˈmɪʃn/', zh: 'n. 允许，许可', pos: 'n.', level: 'SR', difficulty: 48, rarity: 'SR' },
  { id: 'cet6:ambiguous', word: 'ambiguous', phonetic: '/æmˈbɪɡjuəs/', zh: 'adj. 模棱两可的', pos: 'adj.', level: 'SR', difficulty: 78, rarity: 'SSR' },
  { id: 'cet4:dose', word: 'dose', phonetic: '/dəʊs/', zh: 'n. 剂量，一剂', pos: 'n.', level: 'CET4', difficulty: 55, rarity: 'R' },
];

/** 关键帧时刻（覆盖撕口 / 爆开 / 升起 / 翻转 / 扇形 / 定格 / 片尾） */
const STAMPS = [700, 1250, 1800, 2000, 2400, 2800, 3200, 3800, 4600, 5350, 6300, 7600, 9000, 10400, 11000];

const cmd = process.argv[2];

if (cmd === 'render') {
  const tag = process.argv[3] || 'after';
  const dir = join(OUT, 'ab', tag);
  mkdirSync(dir, { recursive: true });
  const { createFiveScene } = await import(ROOT + '/miniprogram/engine/scenes/five.ts');
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  const scene = createFiveScene({
    ctx,
    width: W,
    height: H,
    dpr: 1,
    cards: CARDS,
    mode: 'five',
    fast: false,
    tier: 'L0',
    onEvent: () => {},
    createCanvas: (w, h) => createCanvas(w, h),
  });
  scene.autoSlice();
  let t = 200;
  let si = 0;
  while (si < STAMPS.length) {
    scene.update(16.67);
    t += 16.67;
    scene.draw(ctx, 'L0');
    if (t >= STAMPS[si]) {
      writeFileSync(join(dir, String(STAMPS[si]).padStart(5, '0') + '.png'), canvas.toBuffer('image/png'));
      si += 1;
    }
  }
  console.log('rendered', STAMPS.length, 'frames →', dir);
} else if (cmd === 'diff') {
  const a = process.argv[3] || 'before';
  const b = process.argv[4] || 'after';
  const rows = [];
  for (const t of STAMPS) {
    const fa = join(OUT, 'ab', a, String(t).padStart(5, '0') + '.png');
    const fb = join(OUT, 'ab', b, String(t).padStart(5, '0') + '.png');
    if (!existsSync(fa) || !existsSync(fb)) continue;
    const [ia, ib] = await Promise.all([loadImage(fa), loadImage(fb)]);
    const ca = createCanvas(W, H);
    const cb = createCanvas(W, H);
    const ga = ca.getContext('2d');
    const gb = cb.getContext('2d');
    ga.drawImage(ia, 0, 0);
    gb.drawImage(ib, 0, 0);
    const da = ga.getImageData(0, 0, W, H).data;
    const db = gb.getImageData(0, 0, W, H).data;
    let sum = 0;
    let max = 0;
    let over8 = 0;
    const n = da.length / 4;
    for (let i = 0; i < da.length; i += 4) {
      const d = (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2])) / 3;
      sum += d;
      if (d > max) max = d;
      if (d > 8) over8 += 1;
    }
    const r = { t, mean: sum / n, max, over8Pct: (over8 * 100) / n };
    rows.push(r);
    console.log(`${t}ms  mean=${r.mean.toFixed(4)} max=${r.max.toFixed(0)} >8=${r.over8Pct.toFixed(2)}%`);
  }
  const worst = rows.reduce((m, r) => Math.max(m, r.mean), 0);
  console.log(`最差 mean=${worst.toFixed(4)}（门限 0.15/255）`);
  writeFileSync(join(OUT, 'ab', `diff-${a}-${b}.json`), JSON.stringify(rows, null, 2));
}
