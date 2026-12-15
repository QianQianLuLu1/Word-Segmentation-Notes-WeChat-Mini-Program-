/**
 * 拼对比图（开发期工具）：把修前 / 修后 / 参考同阶段切成 2 联或 3 联，
 * 只保留「能判读的那一块」并放大，避免整屏缩略图看不出差异。
 *
 *   node compose-quality.mjs
 */
import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..', '..');
const BEFORE = join(REPO, 'docs/visual-3d-quality/before');
const AFTER = join(REPO, 'docs/visual-3d-quality/after');
const OUT = join(REPO, 'docs/visual-3d-quality/compare');
const REF = process.env.REF_DIR || '/trae/shared/agv2_13f21635f3f2ea7fb9420ff1217f7ebabc7efc4b/handoff-20261215-audit/reference-3d/frames';
mkdirSync(OUT, { recursive: true });

for (const [f, fam] of [
  ['/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', 'Noto Sans CJK SC'],
  ['/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc', 'Noto Sans CJK SC'],
]) {
  if (existsSync(f)) {
    try {
      GlobalFonts.registerFromPath(f, fam);
    } catch (e) {
      /* ignore */
    }
  }
}

/** 从 (x,y,w,h) 裁一块并缩放到 target 宽 */
async function crop(file, x, y, w, h, tw) {
  const img = await loadImage(file);
  const th = Math.round((h / w) * tw);
  const c = createCanvas(tw, th);
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, x, y, w, h, 0, 0, tw, th);
  return c;
}

/** 两联/三联：左边=x0 原图，右边…，上方标题条 */
function stack(panels, labels, title) {
  const pad = 14;
  const barH = 54;
  const w = panels.reduce((s, p) => s + p.width, 0) + pad * (panels.length + 1);
  const h = Math.max(...panels.map((p) => p.height)) + barH + pad * 2;
  const c = createCanvas(w, h);
  const g = c.getContext('2d');
  g.fillStyle = '#0f1220';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#e8ecff';
  g.font = 'bold 26px "Noto Sans CJK SC"';
  g.fillText(title, pad, 36);
  let x = pad;
  for (let i = 0; i < panels.length; i += 1) {
    const p = panels[i];
    g.drawImage(p, x, barH);
    g.fillStyle = 'rgba(8,10,24,.72)';
    g.fillRect(x, barH, p.width, 34);
    g.fillStyle = '#cfd8ff';
    g.font = 'bold 22px "Noto Sans CJK SC"';
    g.fillText(labels[i], x + 10, barH + 25);
    x += p.width + pad;
  }
  return c;
}

async function pair(name, title, spec) {
  const panels = [];
  const labels = [];
  for (const s of spec) {
    panels.push(await crop(s.file, s.x, s.y, s.w, s.h, s.tw || 560));
    labels.push(s.label);
  }
  const c = stack(panels, labels, title);
  writeFileSync(join(OUT, name), c.toBuffer('image/png'));
  console.log('saved', name, c.width + 'x' + c.height);
}

// 1) P0-1 阴影：卡包底部 + 下方 260px
await pair('p0-1-shadow.png', 'P0-1 阴影：硬边灰带（偏左 50px） → 几何接触阴影（右下 · 软衰减 · 冷紫）', [
  { file: join(BEFORE, '01-rest.png'), x: 180, y: 1040, w: 720, h: 400, label: '修前 · t=0.7s' },
  { file: join(AFTER, '01-rest.png'), x: 180, y: 1040, w: 720, h: 400, label: '修后 · t=0.7s' },
]);

// 2) P0-2 内腔：撕口带
await pair('p0-2-cavity.png', 'P0-2 撕口内腔：7739px 近黑破洞 → 后壁+纸叠层+齿根 AO（内腔亮、有深度）', [
  { file: join(BEFORE, '02-tear.png'), x: 240, y: 470, w: 640, h: 330, label: '修前 · t=1.25s' },
  { file: join(AFTER, '02-tear.png'), x: 240, y: 470, w: 640, h: 330, label: '修后 · t=1.25s' },
]);

// 2b) 内腔在「翻开」阶段的对比（t=1.98s，封口条已翻起，内腔露出）
await pair('p0-2-cavity-open.png', 'P0-2 内腔（翻开阶段）：黑腔透出背景 → 亮后壁+纸叠层+撕口投影线', [
  { file: join(BEFORE, '03-burst.png'), x: 430, y: 430, w: 460, h: 360, tw: 420, label: '修前 · t=1.98s' },
  { file: join(AFTER, '03-burst.png'), x: 430, y: 430, w: 460, h: 360, tw: 420, label: '修后 · t=1.98s' },
]);

// 3) P0-3 厚度：右缘 120px 放大
await pair('p0-3-thickness.png', 'P0-3 厚度：右缘 1–2px 暗边 → 亮倒角/侧壁/暗背 三段 · 11px', [
  { file: join(BEFORE, '01-rest.png'), x: 740, y: 780, w: 150, h: 300, tw: 300, label: '修前 · 右缘' },
  { file: join(AFTER, '01-rest.png'), x: 740, y: 780, w: 150, h: 300, tw: 300, label: '修后 · 右缘' },
  { file: join(AFTER, '07-freeze.png'), x: 690, y: 700, w: 190, h: 420, tw: 300, label: '修后 · 主角卡缘' },
]);

// 4) P1-1/2 材质：前脸 + 星箔
await pair('p1-material.png', 'P1-1/2 材质分层：平涂渐变 → 方向光梯度 + 窄镜面带 + 星箔连续 + 压纹对比', [
  { file: join(BEFORE, '01-rest.png'), x: 260, y: 480, w: 560, h: 840, tw: 380, label: '修前' },
  { file: join(AFTER, '01-rest.png'), x: 260, y: 480, w: 560, h: 840, tw: 380, label: '修后' },
]);

// 5) P1-3/4 空间与卡牌：扇面 + 定格
await pair('p1-space.png', 'P1-3/4 空间与卡牌：半透明磨砂扇面 → 有厚度/卡间投影/落位弹簧', [
  { file: join(BEFORE, '06-fan.png'), x: 60, y: 760, w: 960, h: 700, tw: 470, label: '修前 · 扇面' },
  { file: join(AFTER, '06-fan.png'), x: 60, y: 760, w: 960, h: 700, tw: 470, label: '修后 · 扇面' },
]);
await pair('p1-freeze.png', 'P1-3 定格：白光过曝 41% → 14%，主角卡缘/投影/光晕层次', [
  { file: join(BEFORE, '07-freeze.png'), x: 140, y: 420, w: 800, h: 1180, tw: 420, label: '修前 · 定格' },
  { file: join(AFTER, '07-freeze.png'), x: 140, y: 420, w: 800, h: 1180, tw: 420, label: '修后 · 定格' },
]);

// 6) 与参考同阶段
await pair('ref-rest.png', '与参考同阶段 · 静置：参考的包体无厚度、阴影缺失、前脸平涂', [
  { file: join(REF, '01-01_t1.00_rest.jpg'), x: 180, y: 420, w: 720, h: 1000, tw: 420, label: '参考 · 静置' },
  { file: join(AFTER, '01-rest.png'), x: 180, y: 420, w: 720, h: 1000, tw: 420, label: '本版 · 静置' },
]);
await pair('ref-open.png', '与参考同阶段 · 撕开峰值：参考内腔亮但无纸叠层/无齿根 AO', [
  { file: join(REF, '03-03_t3.75_open-peak.jpg'), x: 220, y: 400, w: 660, h: 620, tw: 420, label: '参考 · open peak' },
  { file: join(AFTER, '03-burst.png'), x: 200, y: 430, w: 680, h: 620, tw: 420, label: '本版 · burst' },
]);
await pair('ref-freeze.png', '与参考同阶段 · 定格：参考最终卡是 2D 卡面，无卡缘厚度', [
  { file: join(REF, '06-01_t9.00_card-closeup.jpg'), x: 140, y: 420, w: 800, h: 1180, tw: 420, label: '参考 · 9.0s' },
  { file: join(AFTER, '07-freeze.png'), x: 140, y: 420, w: 800, h: 1180, tw: 420, label: '本版 · 定格' },
]);

console.log('done');
