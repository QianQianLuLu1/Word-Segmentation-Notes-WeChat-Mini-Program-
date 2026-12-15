/**
 * 关键帧像素对比（开发期工具）：第 4 批优化后的帧 vs 上一批基线帧。
 * 用法：node diff.mjs <a.png> <b.png>
 */
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

const [a, b] = process.argv.slice(2);
if (!a || !b) {
  console.log('usage: node diff.mjs a.png b.png');
  process.exit(1);
}
const ia = await loadImage(readFileSync(a));
const ib = await loadImage(readFileSync(b));
if (ia.width !== ib.width || ia.height !== ib.height) {
  console.log(`${basename(a)} 与 ${basename(b)} 尺寸不同：${ia.width}x${ia.height} vs ${ib.width}x${ib.height}`);
  process.exit(1);
}
const W = ia.width;
const H = ia.height;
const ca = createCanvas(W, H);
const cb = createCanvas(W, H);
ca.getContext('2d').drawImage(ia, 0, 0);
cb.getContext('2d').drawImage(ib, 0, 0);
const da = ca.getContext('2d').getImageData(0, 0, W, H).data;
const db = cb.getContext('2d').getImageData(0, 0, W, H).data;
let sum = 0;
let max = 0;
let over8 = 0;
for (let i = 0; i < da.length; i += 4) {
  const d = (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2])) / 3;
  sum += d;
  if (d > max) max = d;
  if (d > 8) over8 += 1;
}
const n = da.length / 4;
console.log(
  `${basename(a)} vs ${basename(b)}: mean=${(sum / n).toFixed(2)} max=${max.toFixed(0)} >8=${((over8 * 100) / n).toFixed(2)}%`,
);
