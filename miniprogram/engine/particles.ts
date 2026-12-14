/**
 * 演出粒子：全部为闭式解（位置是时间 t 的纯函数），不做逐帧积分，
 * 因此可以任意拖动时间轴、逐帧导出而不漂移；也天然支持画质分级（只改绘制条数）。
 *
 * 参数取自 docs/visual-prototype/js/particles.js：
 *   纸屑 220 / 星光 46 / 飘带 10 / 尘埃 34 / 光点 26（T1 满配）
 */
import { mulberry32 } from './rng';
import { inv, outExpo, clamp } from './easing';
import { star4 } from './draw';

export interface Confetti {
  vx: number;
  vy: number;
  w: number;
  h: number;
  rot: number;
  vr: number;
  col: string;
  ph: number;
  wf: number;
  delay: number;
}

export interface Spark {
  vx: number;
  vy: number;
  r: number;
  rot: number;
  vr: number;
  delay: number;
  col: string;
}

export interface Ribbon {
  ang: number;
  len: number;
  bend: number;
  col: string;
  w: number;
  delay: number;
  ph: number;
}

export interface Dust {
  x: number;
  y: number;
  r: number;
  ph: number;
  sp: number;
  amp: number;
  col: string;
}

export interface Mote {
  x: number;
  y: number;
  r: number;
  ph: number;
  sp: number;
  col: string;
}

export interface FxSets {
  confetti: Confetti[];
  sparks: Spark[];
  ribbons: Ribbon[];
  dust: Dust[];
  motes: Mote[];
}

const CONFETTI_COLORS = ['#ff4d4d', '#ff9f1c', '#ffd93d', '#6ee36e', '#2ed9c3', '#2e8bff', '#8b5cf6', '#ff5fa2'];

const RAINBOW = ['#ff4d4d', '#ff9f1c', '#ffd93d', '#6ee36e', '#2ed9c3', '#2e8bff', '#8b5cf6', '#ff5fa2', '#ff7ab8', '#7ce0ff'];

export function createFx(): FxSets {
  const rnd = mulberry32(90210);
  const confetti: Confetti[] = [];
  const sparks: Spark[] = [];
  const dust: Dust[] = [];
  const ribbons: Ribbon[] = [];
  const motes: Mote[] = [];

  for (let i = 0; i < 220; i += 1) {
    const a = -Math.PI / 2 + (rnd() - 0.5) * 2.5;
    const sp = 560 + rnd() * 1150;
    confetti.push({
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      w: 6 + rnd() * 7,
      h: 13 + rnd() * 9,
      rot: rnd() * Math.PI * 2,
      vr: (rnd() - 0.5) * 14,
      col: CONFETTI_COLORS[(rnd() * CONFETTI_COLORS.length) | 0],
      ph: rnd() * Math.PI * 2,
      wf: 3 + rnd() * 5,
      delay: rnd() * 0.18,
    });
  }
  for (let i = 0; i < 46; i += 1) {
    const a = -Math.PI / 2 + (rnd() - 0.5) * 2.2;
    const sp = 500 + rnd() * 1300;
    sparks.push({
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      r: 3 + rnd() * 7,
      rot: rnd() * 6,
      vr: (rnd() - 0.5) * 9,
      delay: rnd() * 0.16,
      col: rnd() > 0.45 ? '#ffffff' : '#ffe6a8',
    });
  }
  for (let i = 0; i < 34; i += 1) {
    dust.push({
      x: 60 + rnd() * 960,
      y: 300 + rnd() * 1300,
      r: 1 + rnd() * 2.4,
      ph: rnd() * 6.28,
      sp: 0.15 + rnd() * 0.4,
      amp: 12 + rnd() * 34,
      col: rnd() > 0.5 ? 'rgba(255,255,255,.75)' : 'rgba(255,225,170,.8)',
    });
  }
  for (let i = 0; i < 10; i += 1) {
    ribbons.push({
      ang: -Math.PI / 2 + (i - 4.5) * 0.17 + (rnd() - 0.5) * 0.09,
      len: 380 + rnd() * 210,
      bend: (rnd() - 0.5) * 240,
      col: RAINBOW[i % RAINBOW.length],
      w: 26 + rnd() * 11,
      delay: rnd() * 0.08,
      ph: rnd() * 6,
    });
  }
  for (let i = 0; i < 26; i += 1) {
    motes.push({
      x: 160 + rnd() * 760,
      y: 560 + rnd() * 900,
      r: 1.5 + rnd() * 3.2,
      ph: rnd() * 6.28,
      sp: 0.3 + rnd() * 0.7,
      col: rnd() > 0.4 ? 'rgba(255,236,190,.9)' : 'rgba(255,255,255,.9)',
    });
  }

  return { confetti, sparks, ribbons, dust, motes };
}

/** t / t0 均为毫秒，ox / oy 为设计坐标 */
export function drawConfetti(
  ctx: any,
  sets: FxSets,
  t: number,
  t0: number,
  ox: number,
  oy: number,
  limit: number,
  gravity = 1150,
): void {
  if (t < t0) return;
  const n = Math.min(limit, sets.confetti.length);
  for (let i = 0; i < n; i += 1) {
    const p = sets.confetti[i];
    const tau = (t - t0) / 1000 - p.delay;
    if (tau <= 0) continue;
    const k = 1.35;
    const f = (1 - Math.exp(-k * tau)) / k;
    const x = ox + p.vx * f;
    const y = oy + p.vy * f + 0.5 * gravity * tau * tau;
    if (y > 2050) continue;
    const alpha = tau < 0.1 ? tau / 0.1 : tau > 2.9 ? clamp(1 - (tau - 2.9) / 0.9, 0, 1) : 1;
    if (alpha <= 0.01) continue;
    const fl = 0.35 + 0.65 * Math.abs(Math.sin(tau * p.wf + p.ph));
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(p.rot + p.vr * tau);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.col;
    ctx.fillRect(-p.w / 2, (-p.h / 2) * fl, p.w, p.h * fl);
    ctx.restore();
  }
}

export function drawSparks(
  ctx: any,
  sets: FxSets,
  t: number,
  t0: number,
  ox: number,
  oy: number,
  limit: number,
  gravity = 900,
): void {
  if (t < t0) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const n = Math.min(limit, sets.sparks.length);
  for (let i = 0; i < n; i += 1) {
    const p = sets.sparks[i];
    const tau = (t - t0) / 1000 - p.delay;
    if (tau <= 0) continue;
    const k = 1.6;
    const f = (1 - Math.exp(-k * tau)) / k;
    const x = ox + p.vx * f;
    const y = oy + p.vy * f + 0.5 * gravity * tau * tau;
    const alpha = clamp(1 - tau / 2.2, 0, 1);
    if (alpha <= 0.01) continue;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.col;
    star4(ctx, x, y, p.r * (1 + Math.sin(tau * 8 + p.rot) * 0.15), 0.18, p.rot + p.vr * tau);
    ctx.fill();
  }
  ctx.restore();
}

function ribbonPath(
  x0: number,
  y0: number,
  ang: number,
  len: number,
  bend: number,
  prog: number,
): Array<[number, number, number]> {
  const ex = x0 + Math.cos(ang) * len;
  const ey = y0 + Math.sin(ang) * len;
  const mx = x0 + Math.cos(ang) * len * 0.5 - Math.sin(ang) * bend;
  const my = y0 + Math.sin(ang) * len * 0.5 + Math.cos(ang) * bend;
  const N = 26;
  const pts: Array<[number, number, number]> = [];
  for (let i = 0; i <= N; i += 1) {
    const u = (i / N) * prog;
    const iu = 1 - u;
    pts.push([iu * iu * x0 + 2 * iu * u * mx + u * u * ex, iu * iu * y0 + 2 * iu * u * my + u * u * ey, u]);
  }
  return pts;
}

export function drawRibbons(ctx: any, sets: FxSets, t: number, t0: number, ox: number, oy: number, limit: number): void {
  if (t < t0) return;
  ctx.save();
  const n = Math.min(limit, sets.ribbons.length);
  for (let r = 0; r < n; r += 1) {
    const rb = sets.ribbons[r];
    const tau = (t - t0) / 1000 - rb.delay;
    if (tau <= 0) continue;
    const grow = outExpo(inv(0, 0.55, tau));
    const fade = clamp(1 - inv(1.15, 1.7, tau), 0, 1);
    if (fade <= 0.01) continue;
    const wob = Math.sin(tau * 2.2 + rb.ph) * 0.06;
    const ang = rb.ang + wob;
    const pts = ribbonPath(ox, oy, ang, rb.len, rb.bend, grow);
    if (pts.length < 2) continue;

    ctx.globalAlpha = fade;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i += 1) {
      const [x, y, u] = pts[i];
      const w = (rb.w * (1 - u * 0.32) * (0.42 + 0.58 * Math.abs(Math.cos(u * 9 + rb.ph)))) / 2;
      const dx = i < pts.length - 1 ? pts[i + 1][0] - x : x - pts[i - 1][0];
      const dy = i < pts.length - 1 ? pts[i + 1][1] - y : y - pts[i - 1][1];
      const l = Math.hypot(dx, dy) || 1;
      const nx = -dy / l;
      const ny = dx / l;
      if (i === 0) ctx.moveTo(x + nx * w, y + ny * w);
      else ctx.lineTo(x + nx * w, y + ny * w);
    }
    for (let i = pts.length - 1; i >= 0; i -= 1) {
      const [x, y, u] = pts[i];
      const w = (rb.w * (1 - u * 0.32) * (0.42 + 0.58 * Math.abs(Math.cos(u * 9 + rb.ph)))) / 2;
      const dx = i < pts.length - 1 ? pts[i + 1][0] - x : x - pts[i - 1][0];
      const dy = i < pts.length - 1 ? pts[i + 1][1] - y : y - pts[i - 1][1];
      const l = Math.hypot(dx, dy) || 1;
      const nx = -dy / l;
      const ny = dx / l;
      ctx.lineTo(x - nx * w, y - ny * w);
    }
    ctx.closePath();
    ctx.fillStyle = rb.col;
    ctx.fill();

    ctx.globalAlpha = fade * 0.4;
    ctx.strokeStyle = 'rgba(255,255,255,.9)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i += 1) {
      const [x, y] = pts[i];
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/** t 为秒（尘埃/光点是缓慢环境运动） */
export function drawDust(ctx: any, sets: FxSets, tSec: number, alpha: number, limit: number): void {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const n = Math.min(limit, sets.dust.length);
  for (let i = 0; i < n; i += 1) {
    const d = sets.dust[i];
    const x = d.x + Math.sin(tSec * d.sp + d.ph) * d.amp;
    const y = d.y - ((tSec * 26 * d.sp) % 420);
    const a = alpha * (0.35 + 0.65 * Math.pow(Math.abs(Math.sin(tSec * d.sp * 1.7 + d.ph)), 2));
    ctx.globalAlpha = a;
    ctx.fillStyle = d.col;
    ctx.beginPath();
    ctx.arc(x, y, d.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export function drawMotes(ctx: any, sets: FxSets, tSec: number, alpha: number, limit: number): void {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const n = Math.min(limit, sets.motes.length);
  for (let i = 0; i < n; i += 1) {
    const m = sets.motes[i];
    const x = m.x + Math.sin(tSec * m.sp + m.ph) * 30;
    const y = m.y + Math.cos(tSec * m.sp * 0.8 + m.ph) * 22;
    const tw = 0.4 + 0.6 * Math.pow(Math.abs(Math.sin(tSec * m.sp * 2.4 + m.ph)), 3);
    ctx.globalAlpha = alpha * tw;
    ctx.fillStyle = m.col;
    star4(ctx, x, y, m.r * 1.6, 0.2, m.ph);
    ctx.fill();
  }
  ctx.restore();
}
