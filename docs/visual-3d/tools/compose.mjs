import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';
import { existsSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, '..');
const FONT = 'Noto Sans CJK SC';
for (const f of [
  '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
  '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc',
]) {
  if (existsSync(f)) {
    try { GlobalFonts.registerFromPath(f, FONT); } catch (e) { console.log('font fail', f, e.message); }
  }
}

const img = async (p) => loadImage(join(OUT, p));

function cell(ctx, image, x, y, w, h) {
  ctx.drawImage(image, x, y, w, h);
}
function bar(ctx, x, y, text, size = 20, pad = 10) {
  ctx.font = `700 ${size}px ${FONT}`;
  const tw = ctx.measureText(text).width;
  ctx.fillStyle = 'rgba(24,24,34,.74)';
  const bh = size + pad * 2 - 4;
  ctx.beginPath();
  const r = 8;
  const bx = x + 10;
  const by = y + 10;
  const bw = tw + pad * 2;
  ctx.moveTo(bx + r, by);
  ctx.arcTo(bx + bw, by, bx + bw, by + bh, r);
  ctx.arcTo(bx + bw, by + bh, bx, by + bh, r);
  ctx.arcTo(bx, by + bh, bx, by, r);
  ctx.arcTo(bx, by, bx + bw, by, r);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, bx + pad, by + bh / 2 + 1);
}

async function sheet() {
  const W = 1728;
  const H = 1536;
  const cw = 432;
  const ch = 768;
  const c = createCanvas(W, H);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#0f0f16';
  ctx.fillRect(0, 0, W, H);
  const items = [
    ['01-rest', '① 静止 · 卡包待撕'],
    ['02-tear', '② 撕口 · 封口条 3D 翻起'],
    ['03-burst', '③ 爆开 · 纸屑喷出'],
    ['04-rise', '④ 升起 · 卡片出包'],
    ['05-flip', '⑤ 翻转 · 整圈 3D 自转'],
    ['06-fan', '⑥ 五连扇面 · 3D 排布'],
    ['07-freeze', '⑦ 定格 · 主角卡'],
    ['08-ssr', '⑧ SSR 光效 · billboard + 光环'],
  ];
  for (let i = 0; i < items.length; i++) {
    const [name, label] = items[i];
    const x = (i % 4) * cw;
    const y = Math.floor(i / 4) * ch;
    cell(ctx, await img(`frames/${name}.png`), x, y, cw, ch);
    bar(ctx, x, y, label, 19);
  }
  writeFileSync(join(OUT, 'sheet-3d.png'), c.toBuffer('image/png'));
  console.log('sheet-3d.png');
}

async function compare2d() {
  const W = 864;
  const H = 3072;
  const cw = 432;
  const ch = 768;
  const c = createCanvas(W, H);
  const ctx = c.getContext('2d');
  const rows = [
    ['01-rest', '静止'],
    ['05-flip', '翻转'],
    ['06-fan', '扇面'],
    ['07-freeze', '定格'],
  ];
  for (let i = 0; i < rows.length; i++) {
    const [name, label] = rows[i];
    const y = i * ch;
    cell(ctx, await img(`frames-2d/${name}.png`), 0, y, cw, ch);
    cell(ctx, await img(`frames/${name}.png`), cw, y, cw, ch);
    bar(ctx, 0, y, `2D 基线 · ${label}`, 19);
    bar(ctx, cw, y, `3D 新演出 · ${label}`, 19);
  }
  writeFileSync(join(OUT, 'compare-2d-3d.png'), c.toBuffer('image/png'));
  console.log('compare-2d-3d.png');
}

async function compareRef() {
  const W = 864;
  const H = 768;
  const cw = 432;
  const ch = 768;
  const c = createCanvas(W, H);
  const ctx = c.getContext('2d');
  cell(ctx, await img('ref/ref-fan.png'), 0, 0, cw, ch);
  cell(ctx, await img('frames/06-fan.png'), cw, 0, cw, ch);
  bar(ctx, 0, 0, '参考视频 6.2s（手机样机内的 2D 卡面排布）', 16, 8);
  bar(ctx, cw, 0, '本轮 3D · 五连扇面（真几何 + 透视相机）', 16, 8);
  writeFileSync(join(OUT, 'compare-reference.png'), c.toBuffer('image/png'));
  console.log('compare-reference.png');
}

async function ratios() {
  const cells = [
    ['freeze-9x16.png', '9x16 1080x1920'],
    ['freeze-9x19.5.png', '9x19.5 1080x2340'],
    ['freeze-3x4.png', '3x4 1080x1440'],
    ['freeze-1x1.png', '1x1 1080x1080'],
  ];
  const cw = 610;
  const ch = 930;
  const c = createCanvas(cw * 4, ch);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f7f7fb';
  ctx.fillRect(0, 0, cw * 4, ch);
  for (let i = 0; i < cells.length; i++) {
    const [name, label] = cells[i];
    const im = await img(`frames-ratios/${name}`);
    const maxW = cw - 24;
    const maxH = ch - 78;
    const s = Math.min(maxW / im.width, maxH / im.height);
    const w = im.width * s;
    const h = im.height * s;
    const x = i * cw + (cw - w) / 2;
    ctx.drawImage(im, x, 62, w, h);
    ctx.fillStyle = '#1c1c26';
    ctx.font = `700 22px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, i * cw + cw / 2, 30);
  }
  writeFileSync(join(OUT, 'adapt-ratios.png'), c.toBuffer('image/png'));
  console.log('adapt-ratios.png');
}

const which = process.argv[2] || 'all';
if (which === 'all' || which === 'sheet') await sheet();
if (which === 'all' || which === 'cmp') await compare2d();
if (which === 'all' || which === 'ref') await compareRef();
if (which === 'all' || which === 'ratios') await ratios();
