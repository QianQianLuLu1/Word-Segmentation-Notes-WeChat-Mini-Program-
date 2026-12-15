/**
 * 渲染「基线 2D 版」的同一时间码关键帧，用于并排对比。
 * 需要先把基线 commit checkout 到 /tmp/base2d（git worktree）。
 */
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const BASE = '/tmp/base2d';
const OUT = join(HERE, '..', 'frames-2d');

if (!existsSync(BASE)) {
  console.error('缺少基线 worktree：git worktree add /tmp/base2d bf006800ccb731f6e60f876d9cfc6a921d54f63c');
  process.exit(1);
}

const { createFiveScene } = await import(BASE + '/miniprogram/engine/scenes/five.ts');

for (const [file] of [['/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', 'Noto Sans CJK SC']]) {
  if (existsSync(file)) GlobalFonts.registerFromPath(file, 'Noto Sans CJK SC');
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

mkdirSync(OUT, { recursive: true });
const canvas = createCanvas(W, H);
for (const [name, t] of [
  ['01-rest', 700],
  ['02-tear', 1250],
  ['03-burst', 1980],
  ['04-rise', 2900],
  ['05-flip', 5350],
  ['06-fan', 6300],
  ['07-freeze', 9000],
  ['08-ssr', 9800],
]) {
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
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
  scene.update(Math.max(0, t - 200));
  scene.draw(ctx, 'L0');
  writeFileSync(join(OUT, name + '.png'), canvas.toBuffer('image/png'));
  console.log('saved', name);
}
