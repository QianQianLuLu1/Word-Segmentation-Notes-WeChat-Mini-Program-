/** 微基准：整屏底图 blit 的几种写法（离屏 CPU 光栅） */
import { createCanvas } from '@napi-rs/canvas';

const W = 1080;
const H = 1920;
const src = createCanvas(W, H);
{
  const g = src.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#cde8fb');
  grad.addColorStop(1, '#fbe7ee');
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);
}

const dst = createCanvas(W, H);
const ctx = dst.getContext('2d');

const cases = {
  'source-over + 变换(平移+scale1)': () => {
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.scale(1, 1);
    ctx.drawImage(src, -W / 2, -H / 2);
    ctx.restore();
  },
  'source-over + 直贴': () => {
    ctx.drawImage(src, 0, 0);
  },
  'copy + 直贴': () => {
    ctx.save();
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(src, 0, 0);
    ctx.restore();
  },
  'copy + 变换': () => {
    ctx.save();
    ctx.globalCompositeOperation = 'copy';
    ctx.translate(W / 2, H / 2);
    ctx.scale(1, 1);
    ctx.drawImage(src, -W / 2, -H / 2);
    ctx.restore();
  },
  'source-over + 缩放1.26': () => {
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.scale(1.26, 1.26);
    ctx.drawImage(src, -W / 2, -H / 2, W, H);
    ctx.restore();
  },
};

for (const [name, fn] of Object.entries(cases)) {
  for (let i = 0; i < 5; i += 1) fn();
  const N = 40;
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < N; i += 1) fn();
  const ms = Number(process.hrtime.bigint() - t0) / 1e6 / N;
  console.log(name.padEnd(32), ms.toFixed(2) + 'ms');
}

// 像素一致性：copy 与 source-over 的结果应逐字节相同（底图不透明）
const a = createCanvas(W, H);
const ac = a.getContext('2d');
ac.fillStyle = '#000';
ac.fillRect(0, 0, W, H);
ac.drawImage(src, 0, 0);
const b = createCanvas(W, H);
const bc = b.getContext('2d');
bc.fillStyle = '#123456';
bc.fillRect(0, 0, W, H);
bc.globalCompositeOperation = 'copy';
bc.drawImage(src, 0, 0);
const da = ac.getImageData(0, 0, W, H).data;
const db = bc.getImageData(0, 0, W, H).data;
let diff = 0;
let max = 0;
for (let i = 0; i < da.length; i += 4) {
  const d = (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2])) / 3;
  diff += d;
  if (d > max) max = d;
}
console.log('copy vs source-over 平均差', (diff / (da.length / 4)).toFixed(4), 'max', max);
