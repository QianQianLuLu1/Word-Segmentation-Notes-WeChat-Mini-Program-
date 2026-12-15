/** 一次性诊断：dump 单帧的纹理细分统计（依赖 texture.ts 里的 __TEXLOG__ 钩子） */
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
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
    } catch (e) {}
  }
}
const CARDS = [
  { id: 'a', word: 'surgery', phonetic: '/x/', zh: 'n. 外科', pos: 'n.', level: 'CET4', difficulty: 62, rarity: 'N' },
  { id: 'b', word: 'leap', phonetic: '/x/', zh: 'v. 跳跃', pos: 'v.', level: 'CET4', difficulty: 41, rarity: 'R' },
  { id: 'c', word: 'permission', phonetic: '/x/', zh: 'n. 许可', pos: 'n.', level: 'CET4', difficulty: 48, rarity: 'SR' },
  { id: 'd', word: 'ambiguous', phonetic: '/x/', zh: 'adj. 模糊', pos: 'adj.', level: 'CET6', difficulty: 78, rarity: 'SSR' },
  { id: 'e', word: 'dose', phonetic: '/x/', zh: 'n. 剂量', pos: 'n.', level: 'CET4', difficulty: 55, rarity: 'R' },
];
const W = 1080;
const H = 1920;
const { createFiveScene } = await import(ROOT + '/miniprogram/engine/scenes/five.ts');
const canvas = createCanvas(W, H);
const ctx = canvas.getContext('2d');
const scene = createFiveScene({
  ctx, width: W, height: H, dpr: 1, cards: CARDS, mode: 'five', fast: false, tier: 'L0',
  onEvent: () => {}, createCanvas: (w, h) => createCanvas(w, h),
});
scene.autoSlice();
const target = Number(process.argv[2] || 2400);
let t = 200;
while (t < target) {
  scene.update(16.67);
  scene.draw(ctx, 'L0');
  t += 16.67;
}
globalThis.__TEXLOG__ = [];
scene.update(16.67);
scene.draw(ctx, 'L0');
const log = globalThis.__TEXLOG__;
console.log('t≈', Math.round(t), 'texture calls', log.length);
const agg = new Map();
for (const r of log) {
  const k = `${r.tex} nu=${r.nu} nv=${r.nv} cells=${r.cells} area=${Math.round(r.area / 1000)}k dev=${r.dev} wTop=${r.wTop} wBot=${r.wBot} hL=${r.hL} hR=${r.hR}`;
  agg.set(k, (agg.get(k) || 0) + 1);
}
for (const [k, n] of [...agg.entries()].sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(3)}× ${k}`);
