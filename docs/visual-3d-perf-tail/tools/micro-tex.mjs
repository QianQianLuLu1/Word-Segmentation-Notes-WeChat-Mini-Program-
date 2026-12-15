/**
 * 微基准：卡面/包面「三角拆分 + clip」vs「按行细分 + 无 clip」的耗时与像素差。
 * 这是第 5 批最关键的取舍，先在这里定，再改 texture.ts。
 */
import { createCanvas } from '@napi-rs/canvas';

const TW = 300;
const TH = 344;
const tex = createCanvas(TW, TH);
{
  const g = tex.getContext('2d');
  const lg = g.createLinearGradient(0, 0, TW, TH);
  lg.addColorStop(0, '#ffffff');
  lg.addColorStop(0.5, '#223eeb');
  lg.addColorStop(1, '#ffd93d');
  g.fillStyle = lg;
  g.fillRect(0, 0, TW, TH);
  g.fillStyle = '#111';
  g.font = '600 42px sans-serif';
  g.fillText('surgery', 18, 120);
  g.font = '400 20px sans-serif';
  g.fillText('/ˈsɜːdʒəri/ n. 外科', 18, 168);
}

const W = 1080;
const H = 1920;

/** 与真机渲染接近的变换：轻微旋转 + 非等比缩放 + 平移 */
const M = { a: 0.93, b: 0.06, c: -0.05, d: 0.95, e: 350, f: 620 };

function tri(ctx, x0, y0, x1, y1, x2, y2, c0, r0, c1, r1, c2, r2) {
  const t0x = c0 * TW;
  const t0y = r0 * TH;
  const u1 = (c1 - c0) * TW;
  const v1 = (r1 - r0) * TH;
  const u2 = (c2 - c0) * TW;
  const v2 = (r2 - r0) * TH;
  const D = u1 * v2 - u2 * v1;
  const dx1 = x1 - x0;
  const dy1 = y1 - y0;
  const dx2 = x2 - x0;
  const dy2 = y2 - y0;
  const a = (dx1 * v2 - dx2 * v1) / D;
  const c = (dx2 * u1 - dx1 * u2) / D;
  const b = (dy1 * v2 - dy2 * v1) / D;
  const d = (dy2 * u1 - dy1 * u2) / D;
  const e = x0 - a * t0x - c * t0y;
  const f = y0 - b * t0x - d * t0y;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.closePath();
  ctx.clip();
  ctx.transform(a, b, c, d, e, f);
  ctx.drawImage(tex, 0, 0);
  ctx.restore();
}

function projectivePoint(u, v) {
  // 简单透视：给 v 方向加一点深度收缩，模拟 3D 投影后的四边形
  const k = 1 / (1 + 0.0009 * v * TH);
  const x = (u - 0.5) * TW * M.a * k + M.e + M.c * (v - 0.5) * TH;
  const y = (v - 0.5) * TH * M.d * k + M.f + M.b * (u - 0.5) * TW;
  return [x, y];
}

function drawTwoTri(ctx) {
  const [x00, y00] = projectivePoint(0, 0);
  const [x10, y10] = projectivePoint(1, 0);
  const [x11, y11] = projectivePoint(1, 1);
  const [x01, y01] = projectivePoint(0, 1);
  tri(ctx, x00, y00, x10, y10, x11, y11, 0, 0, 1, 0, 1, 1);
  tri(ctx, x00, y00, x11, y11, x01, y01, 0, 0, 1, 1, 0, 1);
}

function drawRows(ctx, nv) {
  for (let j = 0; j < nv; j += 1) {
    const v0 = j / nv;
    const v1 = (j + 1) / nv;
    const [x0, y0] = projectivePoint(0, v0);
    const [x1, y1] = projectivePoint(1, v0);
    const [x2, y2] = projectivePoint(1, v1);
    const [x3, y3] = projectivePoint(0, v1);
    const sw = TW;
    const sh = TH / nv;
    const sy = v0 * TH;
    const a = (x1 - x0) / sw;
    const b = (y1 - y0) / sw;
    const c = (x3 - x0) / sh;
    const d = (y3 - y0) / sh;
    const e = x0 - a * 0 - c * sy;
    const f = y0 - b * 0 - d * sy;
    ctx.save();
    ctx.transform(a, b, c, d, e, f);
    // 源矩形上下各外扩 0.5px，相邻行重叠，靠重叠盖住缝
    ctx.drawImage(tex, -0.5, sy - 0.5, sw + 1, sh + 1);
    ctx.restore();
  }
}

function bench(name, fn) {
  const c = createCanvas(W, H);
  const ctx = c.getContext('2d');
  for (let i = 0; i < 5; i += 1) fn(ctx);
  const N = 40;
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < N; i += 1) fn(ctx);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6 / N;
  console.log(name.padEnd(26), ms.toFixed(3) + 'ms');
  return c;
}

const a = bench('2 三角 + clip', drawTwoTri);
const b = bench('1 格仿射(无 clip)', (ctx) => {
  ctx.save();
  ctx.transform(M.a, M.b, M.c, M.d, M.e, M.f);
  ctx.drawImage(tex, 0, 0);
  ctx.restore();
});
const c = bench('5 行细分(无 clip)', (ctx) => drawRows(ctx, 5));
const d = bench('8 行细分(无 clip)', (ctx) => drawRows(ctx, 8));

function diff(x, y) {
  const da = x.getContext('2d').getImageData(0, 0, W, H).data;
  const db = y.getContext('2d').getImageData(0, 0, W, H).data;
  let sum = 0;
  let max = 0;
  let over8 = 0;
  for (let i = 0; i < da.length; i += 4) {
    const dd = (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2])) / 3;
    sum += dd;
    if (dd > max) max = dd;
    if (dd > 8) over8 += 1;
  }
  const n = da.length / 4;
  return { mean: sum / n, max, over8: (over8 * 100) / n };
}
for (const [name, other] of [['1 格', b], ['5 行', c], ['8 行', d]]) {
  const r = diff(a, other);
  console.log(`三角 vs ${name}: mean=${r.mean.toFixed(4)} max=${r.max.toFixed(0)} >8=${r.over8.toFixed(2)}%`);
}
