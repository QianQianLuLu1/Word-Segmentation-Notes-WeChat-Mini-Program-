/**
 * 3D 粒子：纸屑 / 星光 / 飘带 / 尘埃 / 光点。
 *
 * 和 2D 版的区别：
 *   1) 位置、速度都是三维的，闭式解积分（不逐帧累加），所以任意拖动时间轴都不漂移；
 *   2) 纸屑是「旋转的 3D 小纸片」：四个角经过 3D 旋转 → 投影，正反两面朝向不同亮度；
 *   3) 尺寸随相机距离衰减、深度参与全局排序，因此卡牌会挡住它后面的纸屑；
 *   4) 颜色不逐帧生成字符串，创建时预烘 5 级明暗色板。
 */
import type { CameraView } from './camera';
import { project, depthOf, sizeAt } from './camera';
import type { LightRig } from './light';
import type { DrawList } from './drawlist';
import { mat4, mat4FromEuler, mat4Point } from './math3d';
import { star4 } from '../draw';
import { mulberry32 } from '../rng';
import { clamp } from '../easing';

const CONFETTI = ['#ff4d4d', '#ff9f1c', '#ffd93d', '#6ee36e', '#2ed9c3', '#2e8bff', '#8b5cf6', '#ff5fa2'];
const RAINBOW = ['#ff4d4d', '#ff9f1c', '#ffd93d', '#2ee36e', '#2ed9c3', '#2e8bff', '#8b5cf6', '#ff5fa2', '#ff7ab8', '#7ce0ff'];

function tintSteps(hex: string): string[] {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const k = [0.52, 0.74, 1.0, 1.22, 1.42];
  const out: string[] = new Array(5);
  for (let i = 0; i < 5; i += 1) {
    const rr = Math.min(255, (r * k[i]) | 0);
    const gg = Math.min(255, (g * k[i]) | 0);
    const bb = Math.min(255, (b * k[i]) | 0);
    out[i] = `rgb(${rr},${gg},${bb})`;
  }
  return out;
}

export interface Piece3 {
  vx: number;
  vy: number;
  vz: number;
  w: number;
  h: number;
  rot0: number;
  spin: number;
  yaw0: number;
  yawSpin: number;
  /** 基础色下标（0..7）—— 批绘按它分组 */
  ci: number;
  cols: string[];
  delay: number;
  wf: number;
  ph: number;
  m: Float64Array;
  fn: (ctx: any) => void;
}

export interface Spark3 {
  vx: number;
  vy: number;
  vz: number;
  r: number;
  rot: number;
  vr: number;
  delay: number;
  col: string;
  fn: (ctx: any) => void;
}

export interface Ribbon3 {
  ang: number;
  tilt: number;
  len: number;
  col: string;
  w: number;
  delay: number;
  ph: number;
  fn: (ctx: any) => void;
}

export interface Mote3 {
  x: number;
  y: number;
  z: number;
  r: number;
  ph: number;
  sp: number;
  col: string;
  fn: (ctx: any) => void;
}

export interface Fx3D {
  pieces: Piece3[];
  sparks: Spark3[];
  ribbons: Ribbon3[];
  motes: Mote3[];
  t: number;
  t0: number;
  ox: number;
  oy: number;
  oz: number;
  view: CameraView | null;
  li: LightRig | null;
  gravity: number;
  streak: number;
}

const pt3 = { x: 0, y: 0, z: 0 };
const pj3 = { x: 0, y: 0, z: 0 };
const clX = new Float32Array(12);
const clY = new Float32Array(12);
const clD = new Float32Array(12);
const quadX = new Float32Array(4);
const quadY = new Float32Array(4);
const quadC = new Float32Array(8);

function quadPath(ctx: any): void {
  ctx.beginPath();
  ctx.moveTo(quadX[0], quadY[0]);
  ctx.lineTo(quadX[1], quadY[1]);
  ctx.lineTo(quadX[2], quadY[2]);
  ctx.lineTo(quadX[3], quadY[3]);
  ctx.closePath();
}

/* ---------------- 纸屑批绘（第 5 批） ---------------- */

/**
 * 爆开窗口（1.7–3.6s）每帧 100–220 片纸屑，逐片 fill 的话每片约 7.6µs：
 * 其中约 4µs 是逐像素 AA 扫描、3.6µs 是每次 fill 的路径与状态固定开销。
 * 这里把「同色、同明暗档、同 alpha 档」的片合成一条 path 一次 fill：
 *   - 同色同 alpha 的片互相遮挡没有可见差异（source-over 可交换），所以组内顺序无所谓；
 *   - alpha 按 1/8 量化，alpha≈1 单独成一档（误差 0），只有淡入/淡出那 1s 误差 ≤3%；
 *   - 深度按「本帧可见卡牌/包体的深度」分带（远→近），带内成组绘制 ——
 *     纸屑与卡牌的遮挡关系因此与逐片绘制完全一致，不会出现「纸屑突然盖到卡面上」。
 * 屏幕外的片在分组前就被剔除（四角整体出画）。
 */
const SHARED_COLS: string[][] = CONFETTI.map((c) => tintSteps(c));
const FX_BANDS = 8;
const FX_TINT = 5;
const FX_ASTEP = 8;
const FX_COLORS = CONFETTI.length * FX_TINT;
const FX_KEY = FX_BANDS * FX_COLORS * (FX_ASTEP + 1);
const P_MAX = 240;
const bqx = new Float32Array(P_MAX * 4);
const bqy = new Float32Array(P_MAX * 4);
const bkey = new Int32Array(P_MAX);
const bcnt = new Int32Array(FX_KEY);
const bstart = new Int32Array(FX_KEY);
const bcur = new Int32Array(FX_KEY);
const bsum = new Float32Array(FX_KEY);
const gsort = new Int32Array(FX_COLORS * (FX_ASTEP + 1));
const bord = new Int32Array(P_MAX);
const bdepth = new Float32Array(FX_BANDS);
const occD = new Float32Array(FX_BANDS);
let occN = 0;
let bN = 0;
let fxDw = 1080;
let fxDh = 1920;
let pieceAlpha = 1;
let pieceTint = 0;
let pieceDepth = 0;
/**
 * 纸屑批绘开关。默认关：批绘会把「同色纸屑之间的前后关系」压平，
 * A/B 实测爆开最密的一帧（2000ms）mean=0.32/255（0.5% 像素、遮挡顺序翻转），
 * 超过本批 0.15 的门限，所以 L0 不上；留给 L1/L2 低端机按档位打开（省 ~1.2ms/帧）。
 */
let fxBatch = false;

export function setFxBatch(on: boolean): void {
  fxBatch = on;
}

/** 四角是否整体出画（留 24px 余量） */
function pieceOffscreen(): boolean {
  let mnx = quadX[0];
  let mxx = quadX[0];
  let mny = quadY[0];
  let mxy = quadY[0];
  for (let k = 1; k < 4; k += 1) {
    if (quadX[k] < mnx) mnx = quadX[k];
    if (quadX[k] > mxx) mxx = quadX[k];
    if (quadY[k] < mny) mny = quadY[k];
    if (quadY[k] > mxy) mxy = quadY[k];
  }
  return mxx < -24 || mnx > fxDw + 24 || mxy < -24 || mny > fxDh + 24;
}

/** 场景每帧告知：可见卡牌/包体深度（远→近）+ 设计分辨率（屏幕外剔除用） */
export function setFxFrame(depths: Float32Array, n: number, dw: number, dh: number): void {
  occN = Math.min(n, FX_BANDS - 1);
  for (let i = 0; i < occN; i += 1) occD[i] = depths[i];
  fxDw = dw;
  fxDh = dh;
}

function bandOf(d: number): number {
  let b = 0;
  while (b < occN && d < occD[b]) b += 1;
  return b;
}

/** 单片纸屑投影：结果写进 quadX/quadY 与 pieceAlpha/pieceTint/pieceDepth */
function projectPiece(fx: Fx3D, p: Piece3, tau: number, view: CameraView): boolean {
  if (tau <= 0 || tau > 3.6) return false;
  const alpha = tau < 0.12 ? tau / 0.12 : tau > 2.7 ? clamp(1 - (tau - 2.7) / 0.9, 0, 1) : 1;
  if (alpha <= 0.01) return false;
  posAt(fx, p.vx, p.vy, p.vz, tau);
  if (pt3.y < -900) return false;
  pieceDepth = depthOf(view, pt3.x, pt3.y, pt3.z);
  if (pieceDepth < view.near) return false;
  mat4FromEuler(
    p.m,
    pt3.x,
    pt3.y,
    pt3.z,
    p.rot0 + p.spin * tau,
    p.yaw0 + p.yawSpin * tau,
    Math.sin(tau * p.wf + p.ph) * 0.7,
    1,
    1,
    1,
  );
  const hw = p.w / 2;
  const hh = (p.h / 2) * Math.abs(Math.cos(p.rot0 + p.spin * tau));
  quadC[0] = -hw;
  quadC[1] = -hh;
  quadC[2] = hw;
  quadC[3] = -hh;
  quadC[4] = hw;
  quadC[5] = hh;
  quadC[6] = -hw;
  quadC[7] = hh;
  for (let k = 0; k < 4; k += 1) {
    mat4Point(p.m, quadC[k * 2], quadC[k * 2 + 1], 0, pt3);
    if (!project(view, pt3.x, pt3.y, pt3.z, pj3)) return false;
    quadX[k] = pj3.x;
    quadY[k] = pj3.y;
  }
  const dot = Math.abs(Math.cos(p.yaw0 + p.yawSpin * tau));
  pieceTint = dot > 0.82 ? 4 : dot > 0.55 ? 3 : dot > 0.3 ? 2 : dot > 0.12 ? 1 : 0;
  pieceAlpha = alpha;
  return true;
}

/** 一条带内：按（色号 × 明暗档 × alpha 档）出 fill，组内一条 path；
 *  组间按组内平均深度从远到近画，尽量保住纸屑之间的前后关系 */
function drawBandPieces(b: number, ctx: any): void {
  const stride = FX_ASTEP + 1;
  const k0 = b * FX_COLORS * stride;
  const k1 = k0 + FX_COLORS * stride;
  const prev = ctx.globalAlpha;
  let gn = 0;
  for (let k = k0; k < k1; k += 1) {
    if (bcnt[k] > 0) gsort[gn++] = k;
  }
  // 组按平均深度降序（远的先画），插入排序：一轮至多 ~40 组
  for (let i = 1; i < gn; i += 1) {
    const v = gsort[i];
    const dv = bsum[v] / bcnt[v];
    let j = i - 1;
    while (j >= 0 && bsum[gsort[j]] / bcnt[gsort[j]] < dv) {
      gsort[j + 1] = gsort[j];
      j -= 1;
    }
    gsort[j + 1] = v;
  }
  for (let gi2 = 0; gi2 < gn; gi2 += 1) {
    const k = gsort[gi2];
    const n = bcnt[k];
    const gi = ((k / stride) | 0) % FX_COLORS;
    const aStep = k % stride;
    const a = aStep >= FX_ASTEP ? 1 : (aStep + 0.5) / FX_ASTEP;
    ctx.beginPath();
    const end = bstart[k] + n;
    for (let j = bstart[k]; j < end; j += 1) {
      const o = bord[j] * 4;
      ctx.moveTo(bqx[o], bqy[o]);
      ctx.lineTo(bqx[o + 1], bqy[o + 1]);
      ctx.lineTo(bqx[o + 2], bqy[o + 2]);
      ctx.lineTo(bqx[o + 3], bqy[o + 3]);
      ctx.closePath();
    }
    ctx.globalAlpha = prev * a;
    ctx.fillStyle = SHARED_COLS[(gi / FX_TINT) | 0][gi % FX_TINT];
    ctx.fill();
  }
  ctx.globalAlpha = prev;
}

const bandFns: ((ctx: any) => void)[] = [];
for (let b = 0; b < FX_BANDS; b += 1) {
  bandFns.push((ctx: any) => {
    if (bN > 0) drawBandPieces(b, ctx);
  });
}

/** 位置闭式解：指数阻尼 + 重力，与 2D 版同一套手感 */
function posAt(fx: Fx3D, vx: number, vy: number, vz: number, tau: number): void {
  const k = 1.35;
  const f = (1 - Math.exp(-k * tau)) / k;
  pt3.x = fx.ox + vx * f;
  pt3.y = fx.oy + vy * f - 0.5 * fx.gravity * tau * tau;
  pt3.z = fx.oz + vz * f;
}

export function createFx3D(): Fx3D {
  const rnd = mulberry32(90210);
  const fx: Fx3D = {
    pieces: [],
    sparks: [],
    ribbons: [],
    motes: [],
    t: 0,
    t0: 0,
    ox: 0,
    oy: 0,
    oz: 0,
    view: null,
    li: null,
    gravity: 1400,
    streak: 1,
  };

  for (let i = 0; i < 220; i += 1) {
    const a = Math.PI / 2 + (rnd() - 0.5) * 2.5;
    const sp = 520 + rnd() * 1150;
    const p: Piece3 = {
      vx: Math.cos(a) * sp * 0.72,
      vy: Math.sin(a) * sp,
      vz: (rnd() - 0.35) * 620,
      w: 12 + rnd() * 14,
      h: 20 + rnd() * 16,
      rot0: rnd() * Math.PI * 2,
      spin: (rnd() - 0.5) * 12,
      yaw0: rnd() * Math.PI * 2,
      yawSpin: (rnd() - 0.5) * 9,
      // 注意：这里必须保持与第 4 批完全相同的 rnd() 取值顺序，否则整批粒子外观都会变
      ci: (rnd() * CONFETTI.length) | 0,
      cols: SHARED_COLS[0],
      delay: rnd() * 0.18,
      wf: 3 + rnd() * 5,
      ph: rnd() * Math.PI * 2,
      m: mat4(),
      fn: null as any,
    };
    p.cols = SHARED_COLS[p.ci];
    p.fn = (ctx: any) => {
      const view = fx.view;
      if (!view) return;
      const tau = (fx.t - fx.t0) / 1000 - p.delay;
      if (!projectPiece(fx, p, tau, view)) return;
      if (pieceOffscreen()) return;
      const prev = ctx.globalAlpha;
      ctx.globalAlpha = prev * pieceAlpha;
      quadPath(ctx);
      ctx.fillStyle = p.cols[pieceTint];
      ctx.fill();
      ctx.globalAlpha = prev;
    };
    fx.pieces.push(p);
  }

  for (let i = 0; i < 46; i += 1) {
    const a = Math.PI / 2 + (rnd() - 0.5) * 2.2;
    const sp = 500 + rnd() * 1300;
    const s: Spark3 = {
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      vz: (rnd() - 0.3) * 460,
      r: 4 + rnd() * 9,
      rot: rnd() * 6,
      vr: (rnd() - 0.5) * 9,
      delay: rnd() * 0.16,
      col: rnd() > 0.45 ? '#ffffff' : '#ffe6a8',
      fn: null as any,
    };
    s.fn = (ctx: any) => {
      const view = fx.view;
      if (!view) return;
      const tau = (fx.t - fx.t0) / 1000 - s.delay;
      if (tau <= 0) return;
      const alpha = clamp(1 - tau / 2.2, 0, 1);
      if (alpha <= 0.01) return;
      posAt(fx, s.vx, s.vy, s.vz, tau);
      if (!project(view, pt3.x, pt3.y, pt3.z, pj3)) return;
      const r = sizeAt(view, s.r, pj3.z) * (1 + Math.sin(tau * 8 + s.rot) * 0.16);
      if (r < 0.6) return;
      const prev = ctx.globalAlpha;
      ctx.globalAlpha = prev * alpha;
      ctx.fillStyle = s.col;
      star4(ctx, pj3.x, pj3.y, r, 0.18, s.rot + s.vr * tau);
      ctx.fill();
      ctx.globalAlpha = prev;
    };
    fx.sparks.push(s);
  }

  for (let i = 0; i < 10; i += 1) {
    const r: Ribbon3 = {
      ang: Math.PI / 2 + (i - 4.5) * 0.18 + (rnd() - 0.5) * 0.09,
      tilt: (rnd() - 0.5) * 0.9,
      len: 150 + rnd() * 90,
      col: RAINBOW[i % RAINBOW.length],
      w: 26 + rnd() * 11,
      delay: rnd() * 0.08,
      ph: rnd() * 6,
      fn: null as any,
    };
    r.fn = (ctx: any) => {
      const view = fx.view;
      if (!view) return;
      const tau = (fx.t - fx.t0) / 1000 - r.delay;
      if (tau <= 0) return;
      const grow = tau >= 0.5 ? 1 : 1 - Math.pow(2, -10 * (tau / 0.5));
      const fade = clamp(1 - (tau - 0.95) / 0.5, 0, 1);
      if (fade <= 0.01) return;
      const N = 6;
      const wob = Math.sin(tau * 2.2 + r.ph) * 0.09;
      const ang = r.ang + wob;
      const dirX = Math.cos(ang);
      const dirY = Math.sin(ang);
      const dirZ = Math.sin(r.tilt + wob) * 0.7;
      // 中轴采样（带一点重力下垂 + 侧向弯）
      let ok = true;
      for (let k = 0; k <= N; k += 1) {
        const u = (k / N) * grow;
        const d = r.len * u;
        const bend = Math.sin(u * Math.PI * 1.1 + r.ph) * r.len * 0.16;
        const x = fx.ox + dirX * d - dirY * bend;
        const y = fx.oy + dirY * d + dirX * bend - 120 * u * u;
        const z = fx.oz + dirZ * d;
        if (!project(view, x, y, z, pj3)) {
          ok = false;
          break;
        }
        clX[k] = pj3.x;
        clY[k] = pj3.y;
        clD[k] = pj3.z;
      }
      if (!ok) return;
      const prev = ctx.globalAlpha;
      ctx.globalAlpha = prev * fade;
      ctx.beginPath();
      for (let k = 0; k <= N; k += 1) {
        const u = k / N;
        const w = (r.w * (1 - u * 0.55) * (0.55 + 0.45 * Math.abs(Math.cos(u * 8 + r.ph)))) / 2;
        const nx = k < N ? clY[k + 1] - clY[k] : clY[k] - clY[k - 1];
        const ny = k < N ? -(clX[k + 1] - clX[k]) : -(clX[k] - clX[k - 1]);
        const nl = Math.hypot(nx, ny) || 1;
        const px2 = clX[k] + (nx / nl) * w;
        const py2 = clY[k] + (ny / nl) * w;
        if (k === 0) ctx.moveTo(px2, py2);
        else ctx.lineTo(px2, py2);
      }
      for (let k = N; k >= 0; k -= 1) {
        const u = k / N;
        const w = (r.w * (1 - u * 0.55) * (0.55 + 0.45 * Math.abs(Math.cos(u * 8 + r.ph)))) / 2;
        const nx = k < N ? clY[k + 1] - clY[k] : clY[k] - clY[k - 1];
        const ny = k < N ? -(clX[k + 1] - clX[k]) : -(clX[k] - clX[k - 1]);
        const nl = Math.hypot(nx, ny) || 1;
        ctx.lineTo(clX[k] - (nx / nl) * w, clY[k] - (ny / nl) * w);
      }
      ctx.closePath();
      ctx.fillStyle = r.col;
      ctx.fill();
      // 高光：中轴细线
      ctx.globalAlpha = prev * fade * 0.5;
      ctx.strokeStyle = 'rgba(255,255,255,.9)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let k = 0; k <= N; k += 1) {
        if (k === 0) ctx.moveTo(clX[k], clY[k]);
        else ctx.lineTo(clX[k], clY[k]);
      }
      ctx.stroke();
      ctx.globalAlpha = prev;
      void clD;
    };
    fx.ribbons.push(r);
  }

  for (let i = 0; i < 34; i += 1) {
    const m: Mote3 = {
      x: (rnd() - 0.5) * 900,
      y: (rnd() - 0.5) * 900,
      z: (rnd() - 0.5) * 700,
      r: 1.6 + rnd() * 3.2,
      ph: rnd() * 6.28,
      sp: 0.3 + rnd() * 0.7,
      col: rnd() > 0.4 ? 'rgba(255,236,190,0.92)' : 'rgba(255,255,255,0.92)',
      fn: null as any,
    };
    m.fn = (ctx: any) => {
      const view = fx.view;
      if (!view) return;
      const tSec = fx.t / 1000;
      const x = fx.ox + m.x + Math.sin(tSec * m.sp + m.ph) * 40;
      const y = fx.oy + m.y + Math.cos(tSec * m.sp * 0.8 + m.ph) * 30;
      const z = fx.oz + m.z;
      if (!project(view, x, y, z, pj3)) return;
      const r = sizeAt(view, m.r, pj3.z) * (0.7 + 0.6 * Math.pow(Math.abs(Math.sin(tSec * m.sp * 2.4 + m.ph)), 3));
      if (r < 0.4) return;
      const prev = ctx.globalAlpha;
      ctx.globalAlpha = prev * fx.streak;
      ctx.fillStyle = m.col;
      star4(ctx, pj3.x, pj3.y, r * 1.7, 0.2, m.ph);
      ctx.fill();
      ctx.globalAlpha = prev;
    };
    fx.motes.push(m);
  }

  return fx;
}

/** 把可见粒子按深度推进绘制队列 */
export function emitFx3D(fx: Fx3D, list: DrawList, view: CameraView, li: LightRig, t: number, t0: number, ox: number, oy: number, oz: number, confetti: number, sparks: number, ribbons: number, motes: number): void {
  fx.view = view;
  fx.li = li;
  fx.t = t;
  fx.t0 = t0;
  fx.ox = ox;
  fx.oy = oy;
  fx.oz = oz;

  if (t < t0 && motes <= 0) return;

  const np = Math.min(confetti, fx.pieces.length);
  if (!fxBatch) {
    for (let i = 0; i < np; i += 1) {
      const p = fx.pieces[i];
      const tau = (t - t0) / 1000 - p.delay;
      if (tau <= 0 || tau > 3.6) continue;
      posAt(fx, p.vx, p.vy, p.vz, tau);
      const d = depthOf(view, pt3.x, pt3.y, pt3.z);
      if (d < view.near) continue;
      list.push(d, p.fn);
    }
  } else {
  // --- 纸屑：投影 / 剔除 / 分组 / 按深度带批绘 ---
  bN = 0;
  bcnt.fill(0);
  bsum.fill(0);
  for (let b = 0; b < FX_BANDS; b += 1) bdepth[b] = -1;
  for (let i = 0; i < np; i += 1) {
    const p = fx.pieces[i];
    const tau = (t - t0) / 1000 - p.delay;
    if (!projectPiece(fx, p, tau, view)) continue;
    let mnx = quadX[0];
    let mxx = quadX[0];
    let mny = quadY[0];
    let mxy = quadY[0];
    for (let k = 1; k < 4; k += 1) {
      if (quadX[k] < mnx) mnx = quadX[k];
      if (quadX[k] > mxx) mxx = quadX[k];
      if (quadY[k] < mny) mny = quadY[k];
      if (quadY[k] > mxy) mxy = quadY[k];
    }
    // 屏幕外剔除：四角整体出画（留 24px 余量，斜切超出画面的片不算）
    if (mxx < -24 || mnx > fxDw + 24 || mxy < -24 || mny > fxDh + 24) continue;
    const stride = FX_ASTEP + 1;
    const aStep = pieceAlpha > 0.995 ? FX_ASTEP : (pieceAlpha * FX_ASTEP) | 0;
    const band = bandOf(pieceDepth);
    const key = (band * FX_COLORS + p.ci * FX_TINT + pieceTint) * stride + aStep;
    const o = bN * 4;
    bqx[o] = quadX[0];
    bqy[o] = quadY[0];
    bqx[o + 1] = quadX[1];
    bqy[o + 1] = quadY[1];
    bqx[o + 2] = quadX[2];
    bqy[o + 2] = quadY[2];
    bqx[o + 3] = quadX[3];
    bqy[o + 3] = quadY[3];
    bkey[bN] = key;
    bcnt[key] += 1;
    bsum[key] += pieceDepth;
    if (pieceDepth > bdepth[band]) bdepth[band] = pieceDepth;
    bN += 1;
    if (bN >= P_MAX) break;
  }
  if (bN > 0) {
    let acc = 0;
    for (let k = 0; k < FX_KEY; k += 1) {
      bstart[k] = acc;
      bcur[k] = acc;
      acc += bcnt[k];
    }
    for (let i = 0; i < bN; i += 1) bord[bcur[bkey[i]]++] = i;
    for (let b = 0; b < FX_BANDS; b += 1) {
      if (bdepth[b] >= 0) list.push(bdepth[b], bandFns[b]);
    }
  }
  }
  const ns = Math.min(sparks, fx.sparks.length);
  for (let i = 0; i < ns; i += 1) {
    const s = fx.sparks[i];
    const tau = (t - t0) / 1000 - s.delay;
    if (tau <= 0 || tau > 2.4) continue;
    posAt(fx, s.vx, s.vy, s.vz, tau);
    const d = depthOf(view, pt3.x, pt3.y, pt3.z);
    if (d < view.near) continue;
    list.push(d, s.fn);
  }
  const nr = Math.min(ribbons, fx.ribbons.length);
  for (let i = 0; i < nr; i += 1) {
    const r = fx.ribbons[i];
    const tau = (t - t0) / 1000 - r.delay;
    if (tau <= 0 || tau > 1.9) continue;
    list.push(depthOf(view, ox, oy - 120, oz) - 40, r.fn);
  }
  const nm = Math.min(motes, fx.motes.length);
  for (let i = 0; i < nm; i += 1) {
    const m = fx.motes[i];
    const d = depthOf(view, ox + m.x, oy + m.y, oz + m.z);
    if (d < view.near) continue;
    list.push(d, m.fn);
  }
}
