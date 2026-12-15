/**
 * 视觉验收测量（开发期工具，不打包）。
 *
 * 直接复用 render3d 的场景构建，在 Node 里渲染指定时刻的一帧，
 * 然后按「参考报告 §11 验收清单」的定义量像素，输出 JSON。
 * 所有窗口都写死在这里，便于修前/修后用同一把尺子对比。
 *
 *   node --experimental-loader ../../../tests/ts-loader.mjs measure3d.mjs
 */
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFiveScene } from '../../../miniprogram/engine/scenes/five.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, '..', '..', 'visual-3d-quality');

for (const [file, family] of [
  ['/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', 'Noto Sans CJK SC'],
  ['/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc', 'Noto Sans CJK SC'],
  ['/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 'DejaVu Sans'],
  ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 'DejaVu Sans'],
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
  { id: 'cet4:permission', word: 'permission', phonetic: '/pəˈmɪʃn/', zh: 'n. 允许，许可', pos: 'n.', level: 'CET4', difficulty: 48, rarity: 'SR' },
  { id: 'cet6:ambiguous', word: 'ambiguous', phonetic: '/æmˈbɪɡjuəs/', zh: 'adj. 模棱两可的', pos: 'adj.', level: 'CET6', difficulty: 78, rarity: 'SSR' },
  { id: 'cet4:dose', word: 'dose', phonetic: '/dəʊs/', zh: 'n. 剂量，一剂', pos: 'n.', level: 'CET4', difficulty: 55, rarity: 'R' },
];

function frame(t) {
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
  scene.update(Math.max(0, t - 200));
  scene.draw(ctx, 'L0');
  return canvas;
}

const px = (ctx, x, y) => {
  const d = ctx.getImageData(x | 0, y | 0, 1, 1).data;
  return [d[0], d[1], d[2]];
};
const lum = (c) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];

function rowProfile(ctx, y, x0, x1, step) {
  const out = [];
  for (let x = x0; x <= x1; x += step) out.push([x, Math.round(lum(px(ctx, x, y)))]);
  return out;
}

/** 蓝色卡包掩膜包围盒：按行/列统计蓝像素数量，取「成片」的行列，避免命中标题蓝字 */
function packBox(ctx) {
  const img = ctx.getImageData(0, 0, W, H).data;
  const isBlue = (i) => {
    const r = img[i];
    const g = img[i + 1];
    const b = img[i + 2];
    return b > 120 && b > r * 1.5 && b > g * 1.3;
  };
  const rows = new Int32Array(H);
  for (let y = 0; y < H; y += 1) {
    let c = 0;
    for (let x = 0; x < W; x += 2) if (isBlue((y * W + x) * 4)) c += 1;
    rows[y] = c;
  }
  let y0 = -1;
  let y1 = -1;
  for (let y = 0; y < H; y += 1) {
    if (rows[y] > 60) {
      if (y0 < 0) y0 = y;
      y1 = y;
    }
  }
  if (y0 < 0) return { x0: 0, y0: 0, x1: 0, y1: 0, n: 0 };
  const cols = new Int32Array(W);
  for (let x = 0; x < W; x += 1) {
    let c = 0;
    for (let y = y0; y <= y1; y += 2) if (isBlue((y * W + x) * 4)) c += 1;
    cols[x] = c;
  }
  let x0 = -1;
  let x1 = -1;
  for (let x = 0; x < W; x += 1) {
    if (cols[x] > 40) {
      if (x0 < 0) x0 = x;
      x1 = x;
    }
  }
  let n = 0;
  for (let y = y0; y <= y1; y += 2) for (let x = x0; x <= x1; x += 2) if (isBlue((y * W + x) * 4)) n += 1;
  return { x0, y0, x1, y1, n };
}

function measureRest() {
  const cv = frame(700);
  const ctx = cv.getContext('2d');
  const box = packBox(ctx);
  const cx = (box.x0 + box.x1) / 2;
  const bottom = box.y1;

  // 阴影纵剖面：包底正下方
  const colX = Math.round(cx);
  const prof = [];
  for (let d = 2; d <= 120; d += 6) prof.push([d, Math.round(lum(px(ctx, colX, bottom + d)))]);

  // 背景参照（远离卡包的同一高度）
  const bgL = lum(px(ctx, 120, bottom + 40));

  // 阴影 x 向包围：在 bottom+18 处扫一行（限包体附近），找比背景暗 8 的范围
  let sx0 = -1;
  let sx1 = -1;
  for (let x = Math.max(0, box.x0 - 70); x < Math.min(W, box.x1 + 70); x += 2) {
    const v = lum(px(ctx, x, bottom + 18));
    if (v < bgL - 8) {
      if (sx0 < 0) sx0 = x;
      sx1 = x;
    }
  }

  // 前脸左右亮度差（避开星形徽标与封口带）
  const fy = Math.round(box.y0 + (box.y1 - box.y0) * 0.78);
  // 只量「印刷面」左右三分：避开外缘倒角/侧壁（右缘 0–4% 是亮倒角）
  const bw = box.x1 - box.x0;
  const leftMean = meanL(ctx, Math.round(box.x0 + bw * 0.05), Math.round(box.x0 + bw * 0.28), fy, fy + 4);
  const rightMean = meanL(ctx, Math.round(box.x0 + bw * 0.72), Math.round(box.x0 + bw * 0.94), fy, fy + 4);
  const midMean = meanL(ctx, cx - 40, cx + 40, fy, fy + 4);

  // 左 1/3 窄亮带：沿该行找最大值与其邻域
  // 镜面亮带只在「印刷面左半」找（右缘 0–4% 是倒角亮线，会把峰值吃掉）
  const prof2 = rowProfile(ctx, fy, box.x0 + 8, box.x1 - 8, 4);
  const inner = rowProfile(ctx, fy, Math.round(box.x0 + bw * 0.04), Math.round(box.x0 + bw * 0.5), 4);
  let peak = inner[0];
  for (const p of inner) if (p[1] > peak[1]) peak = p;
  const band = inner.filter((p) => p[1] > peak[1] - 8).length * 4;

  // 右缘侧壁：横向剖面（从右缘外 10px 到内 30px）
  const edgeY = Math.round(box.y0 + (box.y1 - box.y0) * 0.62);
  // 真实右缘：从 x1+40 往左扫，第一个与背景差 >6 的点
  const bgY = lum(px(ctx, 1040, edgeY));
  let edgeX = box.x1;
  for (let x = Math.min(W - 1, box.x1 + 40); x > box.x1 - 40; x -= 1) {
    if (Math.abs(lum(px(ctx, x, edgeY)) - bgY) > 6) {
      edgeX = x;
      break;
    }
  }
  const edgeProf = rowProfile(ctx, edgeY, edgeX - 34, edgeX + 6, 1);

  return {
    packBox: box,
    packCx: Math.round(cx),
    shadow: {
      bgL: Math.round(bgL),
      profile: prof,
      core: prof[0][1],
      at60: (prof.find((p) => p[0] >= 60) || [0, 0])[1],
      x0: sx0,
      x1: sx1,
      cx: sx0 >= 0 ? Math.round((sx0 + sx1) / 2) : -1,
      offsetFromPack: sx0 >= 0 ? Math.round((sx0 + sx1) / 2 - cx) : -1,
    },
    face: {
      leftMean: Math.round(leftMean),
      rightMean: Math.round(rightMean),
      dL: Math.round(leftMean - rightMean),
      midMean: Math.round(midMean),
      specPeakX: peak[0],
      specPeakL: peak[1],
      specBandWidth: band,
      specGain: Math.round(peak[1] - midMean),
      specBandPx: band,
      profile: prof2,
    },
    rightEdge: edgeProf,
  };
}

function meanL(ctx, x0, x1, y0, y1) {
  const img = ctx.getImageData(x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0)).data;
  let s = 0;
  let n = 0;
  for (let i = 0; i < img.length; i += 4) {
    s += 0.3 * img[i] + 0.59 * img[i + 1] + 0.11 * img[i + 2];
    n += 1;
  }
  return n ? s / n : 0;
}

function measureTear() {
  const cv = frame(1250);
  const ctx = cv.getContext('2d');
  const box = packBox(ctx);
  // 撕口带：包体上方 1/3（撕开的上半片会翻起，内腔露在这里）
  const y0 = Math.round(box.y0 + (box.y1 - box.y0) * 0.1);
  const y1 = Math.round(box.y0 + (box.y1 - box.y0) * 0.42);
  const img = ctx.getImageData(box.x0, y0, box.x1 - box.x0, y1 - y0).data;
  let dark = 0;
  let minL = 999;
  let sum = 0;
  let n = 0;
  const hist = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < img.length; i += 4) {
    const l = 0.3 * img[i] + 0.59 * img[i + 1] + 0.11 * img[i + 2];
    sum += l;
    n += 1;
    if (l < minL) minL = l;
    if (l < 45) dark += 1;
    const b = Math.min(5, Math.floor(l / 52));
    hist[b] += 1;
  }
  return {
    box,
    band: { y0, y1 },
    meanL: Math.round(sum / n),
    minL: Math.round(minL),
    darkPx: dark,
    darkRatio: +((dark / n) * 100).toFixed(2),
    hist,
  };
}

function measureFan() {
  const cv = frame(6300);
  const ctx = cv.getContext('2d');
  const y = 1150;
  const prof = rowProfile(ctx, y, 60, W - 60, 6);
  // 相邻卡交界：找局部极小
  const dips = [];
  for (let i = 2; i < prof.length - 2; i += 1) {
    if (prof[i][1] < prof[i - 2][1] - 5 && prof[i][1] < prof[i + 2][1] - 5) dips.push(prof[i]);
  }
  return { y, dips: dips.slice(0, 8), profile: prof };
}

function measureFreeze() {
  const cv = frame(9000);
  const ctx = cv.getContext('2d');
  // 主角卡 ROI：定格帧卡片居中，取中间一块（不含标题）
  const roi = { x0: 300, y0: 560, x1: 780, y1: 1300 };
  const img = ctx.getImageData(roi.x0, roi.y0, roi.x1 - roi.x0, roi.y1 - roi.y0).data;
  let hi = 0;
  let n = 0;
  for (let i = 0; i < img.length; i += 4) {
    const l = 0.3 * img[i] + 0.59 * img[i + 1] + 0.11 * img[i + 2];
    if (l >= 250) hi += 1;
    n += 1;
  }
  return { roi, overexposedPct: +((hi / n) * 100).toFixed(2), samples: n };
}

/** 翻开阶段（t=1.98s）的内腔窗口：撕口线以上、封口条右侧露出的袋内区域 */
function measureCavity() {
  const cv = frame(1980);
  const ctx = cv.getContext('2d');
  const win = { x0: 640, y0: 446, x1: 860, y1: 560 };
  const img = ctx.getImageData(win.x0, win.y0, win.x1 - win.x0, win.y1 - win.y0).data;
  let sum = 0;
  let minL = 999;
  let dark = 0;
  let n = 0;
  const hist = [0, 0, 0, 0, 0];
  for (let i = 0; i < img.length; i += 4) {
    const l = 0.3 * img[i] + 0.59 * img[i + 1] + 0.11 * img[i + 2];
    sum += l;
    n += 1;
    if (l < minL) minL = l;
    if (l < 45) dark += 1;
    hist[Math.min(4, Math.floor(l / 52))] += 1;
  }
  return { win, meanL: Math.round(sum / n), minL: Math.round(minL), darkPct: +((dark / n) * 100).toFixed(1), hist };
}

const result = {
  rest: measureRest(),
  tear: measureTear(),
  fan: measureFan(),
  freeze: measureFreeze(),
  cavity: measureCavity(),
};
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'measure.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
