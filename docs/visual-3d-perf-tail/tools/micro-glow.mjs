/**
 * 微基准：径向光斑（halo / 爆闪）三种画法的耗时与像素差。
 *   a) 256px 精灵逐帧放大到 s×s（当前做法）
 *   b) 直接按 s 画 radial gradient（省掉放大重采样）
 *   c) 按整数边长预烘一次，之后 1:1 贴（预烘那一帧仍要付 a 的代价）
 */
import { createCanvas } from '@napi-rs/canvas';

const W = 1080;
const H = 1920;
const SRC = 256;
const STOPS = [
  [0, 'rgba(255,232,170,.85)'],
  [0.35, 'rgba(255,206,110,.34)'],
  [0.7, 'rgba(255,190,90,.08)'],
  [1, 'rgba(255,190,90,0)'],
];

const sprite = createCanvas(SRC, SRC);
{
  const g = sprite.getContext('2d');
  const rg = g.createRadialGradient(SRC / 2, SRC / 2, 0, SRC / 2, SRC / 2, SRC / 2);
  for (const [p, c] of STOPS) rg.addColorStop(p, c);
  g.fillStyle = rg;
  g.fillRect(0, 0, SRC, SRC);
}

const S = 800;

function bench(name, fn, N = 30) {
  const c = createCanvas(W, H);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#2b3ae0';
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 4; i += 1) fn(ctx);
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < N; i += 1) fn(ctx);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6 / N;
  console.log(name.padEnd(34), ms.toFixed(3) + 'ms');
  return c;
}

const upscale = bench('a 精灵放大 s×s (lighter)', (ctx) => {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 0.3;
  ctx.drawImage(sprite, 140, 560, S, S);
  ctx.restore();
});

const gradient = bench('b 直接 radial gradient', (ctx) => {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 0.3;
  const rg = ctx.createRadialGradient(140 + S / 2, 560 + S / 2, 0, 140 + S / 2, 560 + S / 2, S / 2);
  for (const [p, c] of STOPS) rg.addColorStop(p, c);
  ctx.fillStyle = rg;
  ctx.fillRect(140, 560, S, S);
  ctx.restore();
});

const baked = createCanvas(S, S);
{
  const g = baked.getContext('2d');
  g.drawImage(sprite, 0, 0, S, S);
}
const blit = bench('c 1:1 贴预烘图 (lighter)', (ctx) => {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 0.3;
  ctx.drawImage(baked, 140, 560);
  ctx.restore();
});

function diff(x, y) {
  const da = x.getContext('2d').getImageData(0, 0, W, H).data;
  const db = y.getContext('2d').getImageData(0, 0, W, H).data;
  let sum = 0;
  let max = 0;
  for (let i = 0; i < da.length; i += 4) {
    const d = (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2])) / 3;
    sum += d;
    if (d > max) max = d;
  }
  return { mean: sum / (da.length / 4), max };
}
const dg = diff(upscale, gradient);
const db2 = diff(upscale, blit);
console.log(`a vs b: mean=${dg.mean.toFixed(4)} max=${dg.max.toFixed(0)}`);
console.log(`a vs c: mean=${db2.mean.toFixed(4)} max=${db2.max.toFixed(0)}（c 是 a 的等价 1:1 版，应为 0）`);
