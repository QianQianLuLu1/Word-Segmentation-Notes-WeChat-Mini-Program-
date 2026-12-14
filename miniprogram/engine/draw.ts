/** Canvas 2D 绘制基元：卡包、卡背、卡面、光晕、扫光、切口轨迹。全部代码绘制，无图片。 */
import type { WordCard } from '../models/word';
import type { RarityStyle } from './rarity-style';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const FONT_STACK = '-apple-system, "PingFang SC", "HarmonyOS Sans SC", sans-serif';

export function hexToRgba(hex: string, alpha: number): string {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const num = parseInt(full, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r},${g},${b},${alpha})`;
}

export function roundRect(ctx: any, r: Rect, radius: number): void {
  const rad = Math.max(0, Math.min(radius, Math.min(r.w, r.h) / 2));
  ctx.beginPath();
  ctx.moveTo(r.x + rad, r.y);
  ctx.lineTo(r.x + r.w - rad, r.y);
  ctx.arcTo(r.x + r.w, r.y, r.x + r.w, r.y + rad, rad);
  ctx.lineTo(r.x + r.w, r.y + r.h - rad);
  ctx.arcTo(r.x + r.w, r.y + r.h, r.x + r.w - rad, r.y + r.h, rad);
  ctx.lineTo(r.x + rad, r.y + r.h);
  ctx.arcTo(r.x, r.y + r.h, r.x, r.y + r.h - rad, rad);
  ctx.lineTo(r.x, r.y + rad);
  ctx.arcTo(r.x, r.y, r.x + rad, r.y, rad);
  ctx.closePath();
}

export function fillRound(ctx: any, r: Rect, radius: number, fill: string | any): void {
  ctx.save();
  roundRect(ctx, r, radius);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.restore();
}

function fitFont(ctx: any, text: string, maxWidth: number, start: number, weight: number): number {
  let size = start;
  do {
    ctx.font = `${weight} ${size}px ${FONT_STACK}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    size -= 1;
  } while (size > 8);
  return size;
}

export interface PackOptions {
  /** 0-1，封口被划开后的开口高度占比 */
  gap: number;
  /** 封口线发光强度 0-1 */
  sealGlow: number;
  label: string;
}

export function drawPack(ctx: any, r: Rect, radius: number, opt: PackOptions): void {
  const grad = ctx.createLinearGradient(r.x, r.y, r.x + r.w, r.y + r.h);
  grad.addColorStop(0, '#4338CA');
  grad.addColorStop(0.5, '#6D28D9');
  grad.addColorStop(1, '#312E81');
  fillRound(ctx, r, radius, grad);

  ctx.save();
  roundRect(ctx, r, radius);
  ctx.clip();
  ctx.globalAlpha = 0.18;
  ctx.strokeStyle = '#C4B5FD';
  ctx.lineWidth = Math.max(1, r.w * 0.012);
  for (let i = -2; i < 6; i++) {
    const x = r.x + (i * r.w) / 4;
    ctx.beginPath();
    ctx.moveTo(x, r.y);
    ctx.lineTo(x + r.h * 0.35, r.y + r.h);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // 封口线
  const sealY = r.y + r.h * 0.3;
  ctx.strokeStyle = hexToRgba('#FDE68A', 0.55 + opt.sealGlow * 0.45);
  ctx.lineWidth = Math.max(1.5, r.w * 0.012);
  ctx.setLineDash([r.w * 0.06, r.w * 0.035]);
  ctx.beginPath();
  ctx.moveTo(r.x + r.w * 0.06, sealY);
  ctx.lineTo(r.x + r.w * 0.94, sealY);
  ctx.stroke();
  ctx.setLineDash([]);

  // 已划开：露出内层
  if (opt.gap > 0) {
    const g = r.h * 0.06 * opt.gap;
    ctx.fillStyle = 'rgba(15, 15, 40, 0.85)';
    ctx.fillRect(r.x, sealY - g / 2, r.w, g);
  }

  ctx.fillStyle = '#E0E7FF';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  fitFont(ctx, opt.label, r.w * 0.5, r.w * 0.1, 700);
  ctx.fillText(opt.label, r.x + r.w * 0.1, r.y + r.h * 0.08);

  ctx.globalAlpha = 0.5;
  ctx.textAlign = 'right';
  fitFont(ctx, 'CET', r.w * 0.2, r.w * 0.075, 600);
  ctx.fillText('CET', r.x + r.w * 0.9, r.y + r.h * 0.08);
  ctx.globalAlpha = 1;
  ctx.restore();
}

export function drawCardBack(ctx: any, r: Rect, radius: number): void {
  const grad = ctx.createLinearGradient(r.x, r.y, r.x + r.w, r.y + r.h);
  grad.addColorStop(0, '#1E1B4B');
  grad.addColorStop(1, '#312E81');
  fillRound(ctx, r, radius, grad);

  ctx.save();
  roundRect(ctx, r, radius);
  ctx.clip();
  ctx.strokeStyle = 'rgba(199, 210, 254, 0.35)';
  ctx.lineWidth = Math.max(1, r.w * 0.008);
  roundRect(ctx, { x: r.x + r.w * 0.08, y: r.y + r.h * 0.06, w: r.w * 0.84, h: r.h * 0.88 }, radius * 0.7);
  ctx.stroke();

  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const size = Math.min(r.w, r.h) * 0.16;
  ctx.strokeStyle = 'rgba(224, 231, 255, 0.75)';
  ctx.lineWidth = Math.max(1.5, r.w * 0.01);
  ctx.beginPath();
  ctx.moveTo(cx, cy - size);
  ctx.lineTo(cx + size * 0.7, cy);
  ctx.lineTo(cx, cy + size);
  ctx.lineTo(cx - size * 0.7, cy);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

export function drawCardFront(
  ctx: any,
  r: Rect,
  radius: number,
  card: WordCard,
  style: RarityStyle,
): void {
  const grad = ctx.createLinearGradient(r.x, r.y, r.x + r.w, r.y + r.h);
  grad.addColorStop(0, style.main);
  grad.addColorStop(1, style.alt);
  fillRound(ctx, r, radius, grad);

  ctx.save();
  roundRect(ctx, r, radius);
  ctx.clip();

  ctx.fillStyle = 'rgba(255,255,255,0.86)';
  ctx.fillRect(r.x + r.w * 0.07, r.y + r.h * 0.12, r.w * 0.86, r.h * 0.62);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#1E1B4B';
  fitFont(ctx, card.word, r.w * 0.76, r.w * 0.16, 700);
  ctx.fillText(card.word, r.x + r.w / 2, r.y + r.h * 0.33);

  ctx.fillStyle = '#475569';
  fitFont(ctx, card.phonetic, r.w * 0.78, r.w * 0.085, 400);
  ctx.fillText(card.phonetic, r.x + r.w / 2, r.y + r.h * 0.45);

  ctx.fillStyle = 'rgba(30,27,75,0.55)';
  fitFont(ctx, card.pos + ' ' + card.level, r.w * 0.8, r.w * 0.07, 500);
  ctx.fillText(card.pos + ' ' + card.level, r.x + r.w / 2, r.y + r.h * 0.55);

  // 稀有度徽标
  const badgeW = r.w * 0.26;
  const badgeH = r.h * 0.055;
  const badge: Rect = { x: r.x + r.w - badgeW - r.w * 0.08, y: r.y + r.h * 0.76, w: badgeW, h: badgeH };
  fillRound(ctx, badge, badgeH / 2, style.main);
  ctx.fillStyle = '#FFFFFF';
  fitFont(ctx, card.rarity, badgeW * 0.7, badgeH * 0.62, 700);
  ctx.fillText(card.rarity, badge.x + badge.w / 2, badge.y + badge.h / 2);

  // 底部装饰线
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = Math.max(1, r.w * 0.008);
  ctx.beginPath();
  ctx.moveTo(r.x + r.w * 0.08, r.y + r.h * 0.88);
  ctx.lineTo(r.x + r.w * 0.92, r.y + r.h * 0.88);
  ctx.stroke();
  ctx.restore();
}

export function drawGlow(ctx: any, cx: number, cy: number, radius: number, color: string, alpha: number): void {
  if (alpha <= 0 || radius <= 0) return;
  const grad = ctx.createRadialGradient(cx, cy, radius * 0.12, cx, cy, radius);
  grad.addColorStop(0, hexToRgba(color, alpha));
  grad.addColorStop(0.55, hexToRgba(color, alpha * 0.32));
  grad.addColorStop(1, hexToRgba(color, 0));
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function drawSheen(ctx: any, r: Rect, radius: number, p: number, color: string): void {
  if (p <= 0 || p >= 1) return;
  ctx.save();
  roundRect(ctx, r, radius);
  ctx.clip();
  const x = r.x - r.w * 0.4 + (r.w * 1.8) * p;
  const grad = ctx.createLinearGradient(x - r.w * 0.18, r.y, x + r.w * 0.18, r.y + r.h);
  grad.addColorStop(0, hexToRgba(color, 0));
  grad.addColorStop(0.5, hexToRgba(color, 0.5));
  grad.addColorStop(1, hexToRgba(color, 0));
  ctx.fillStyle = grad;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.restore();
}

export function drawTrail(ctx: any, points: Array<{ x: number; y: number }>, color: string): void {
  if (points.length < 2) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = hexToRgba(color, 0.9);
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  ctx.stroke();
  ctx.strokeStyle = hexToRgba('#FFFFFF', 0.9);
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.restore();
}

/** L0：竖条透视翻转（方案 6.4）。切 24 条逐条缩放，制造透视错觉。 */
export function drawStripedFace(
  ctx: any,
  r: Rect,
  radius: number,
  p: number,
  stripes: number,
  paint: (ctx: any, rect: Rect) => void,
): void {
  const t = Math.min(1, Math.max(0, p));
  ctx.save();
  roundRect(ctx, r, radius);
  ctx.clip();
  const stripW = r.w / stripes;
  for (let i = 0; i < stripes; i++) {
    const center = (i + 0.5) / stripes - 0.5;
    const offset = Math.sin(t * Math.PI) * center * r.w * 0.22;
    const s = Math.max(0.02, Math.abs(Math.cos(t * Math.PI + Math.abs(center) * 0.35)));
    const sx = r.x + i * stripW + offset;
    const sw = stripW * s;
    paint(ctx, { x: sx, y: r.y, w: Math.max(0.5, sw), h: r.h });
  }
  ctx.restore();
}
