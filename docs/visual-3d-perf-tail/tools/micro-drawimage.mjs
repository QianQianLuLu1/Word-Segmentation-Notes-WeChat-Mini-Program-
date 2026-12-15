/** 微基准：drawImage 在不同变换下的耗时（离屏 CPU 光栅 / Skia） */
import { createCanvas } from '@napi-rs/canvas';

const tex = createCanvas(920, 1404);
{
  const g = tex.getContext('2d');
  const lg = g.createLinearGradient(0, 0, 920, 1404);
  lg.addColorStop(0, '#223eeb');
  lg.addColorStop(1, '#ffe6a8');
  g.fillStyle = lg;
  g.fillRect(0, 0, 920, 1404);
}
const dst = createCanvas(1080, 1920);
const ctx = dst.getContext('2d');

const cases = {
  'identity 1:1 (920x1404)': () => ctx.drawImage(tex, 80, 250),
  'translate 整数': () => {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 81, 251);
    ctx.drawImage(tex, 0, 0);
    ctx.restore();
  },
  'translate 半像素': () => {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 80.5, 250.5);
    ctx.drawImage(tex, 0, 0);
    ctx.restore();
  },
  'uniform scale 0.55': () => {
    ctx.save();
    ctx.setTransform(0.55, 0, 0, 0.55, 80, 250);
    ctx.drawImage(tex, 0, 0);
    ctx.restore();
  },
  'rotate 0.05rad': () => {
    ctx.save();
    ctx.translate(540, 960);
    ctx.rotate(0.05);
    ctx.drawImage(tex, -460, -702);
    ctx.restore();
  },
  'rotate 0.05 + scale 0.55': () => {
    ctx.save();
    ctx.translate(540, 960);
    ctx.rotate(0.05);
    ctx.scale(0.55, 0.55);
    ctx.drawImage(tex, -460, -702);
    ctx.restore();
  },
  'affine 三点仿射(含剪切)': () => {
    ctx.save();
    ctx.transform(0.55, 0.01, -0.02, 0.55, 80, 250);
    ctx.drawImage(tex, 0, 0);
    ctx.restore();
  },
  'affine + clip 三角形': () => {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(80, 250);
    ctx.lineTo(600, 300);
    ctx.lineTo(120, 1000);
    ctx.closePath();
    ctx.clip();
    ctx.transform(0.55, 0.01, -0.02, 0.55, 80, 250);
    ctx.drawImage(tex, 0, 0);
    ctx.restore();
  },
  'affine + globalAlpha .5': () => {
    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.transform(0.55, 0.01, -0.02, 0.55, 80, 250);
    ctx.drawImage(tex, 0, 0);
    ctx.restore();
  },
  'affine + lighter': () => {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.transform(0.55, 0.01, -0.02, 0.55, 80, 250);
    ctx.drawImage(tex, 0, 0);
    ctx.restore();
  },
  'affine + smoothing off': () => {
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.transform(0.55, 0.01, -0.02, 0.55, 80, 250);
    ctx.drawImage(tex, 0, 0);
    ctx.restore();
  },
  '缩小 3.6× (900→250)': () => {
    ctx.save();
    ctx.transform(0.28, 0.01, -0.02, 0.28, 80, 250);
    ctx.drawImage(tex, 0, 0);
    ctx.restore();
  },
};

for (const [name, fn] of Object.entries(cases)) {
  for (let i = 0; i < 4; i += 1) fn();
  const N = 30;
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < N; i += 1) fn();
  const ms = Number(process.hrtime.bigint() - t0) / 1e6 / N;
  console.log(name.padEnd(30), ms.toFixed(3) + 'ms');
}
