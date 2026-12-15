/** Canvas 2D 绘制基元：路径、星形、精灵贴图与无精灵时的兜底画法。
 *  不依赖任何图片文件；所有材质要么是程序化离屏精灵（art.ts），要么是这里的矢量兜底。 */
import type { FaceSpec } from './art';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const FONT_STACK = '"PingFang SC","Noto Sans CJK SC","HarmonyOS Sans SC",sans-serif';

/**
 * 音标专用字体链。
 *
 * IPA 的重音符（ˈ ˌ）、央元音（ə ɜ ʌ ɒ）、齿间音（θ ð）、龈后音（ʃ ʒ）在中文字体里
 * 常常缺字，直接跟着 FONT_STACK 走会渲染成 tofu 方块。这里把带完整 IPA 覆盖的西文字体
 * 放在最前：DejaVu Sans（Linux/离屏）→ Noto Sans（Android 系统字体）→ PingFang SC（iOS）。
 * 浏览器/小程序 Canvas 会逐字形回退，前面的字体缺哪个字形就往后找。
 */
export const IPA_FONT_STACK =
  '"DejaVu Sans","Noto Sans","Noto Sans CJK SC","PingFang SC","HarmonyOS Sans SC",sans-serif';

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
  roundRect(ctx, r, radius);
  ctx.fillStyle = fill;
  ctx.fill();
}

/** 四角星（拆词记的母题），inner 为内半径比例 */
export function star4(ctx: any, cx: number, cy: number, R: number, inner: number, rot: number): void {
  const k = inner === undefined ? 0.24 : inner;
  ctx.beginPath();
  for (let i = 0; i < 8; i += 1) {
    const ang = rot - Math.PI / 2 + (i * Math.PI) / 4;
    const rad = i % 2 === 0 ? R : R * k;
    const x = cx + Math.cos(ang) * rad;
    const y = cy + Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

export function fitFont(ctx: any, text: string, maxWidth: number, start: number, weight: number): number {
  let size = start;
  do {
    ctx.font = `${weight} ${size}px ${FONT_STACK}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    size -= 1;
  } while (size > 7);
  return size;
}

export function measureSpaced(ctx: any, text: string, spacing: number): number {
  let w = 0;
  for (const ch of text) w += ctx.measureText(ch).width + spacing;
  return w - spacing;
}

export function spacedText(ctx: any, text: string, x: number, y: number, spacing: number): number {
  let cx = x;
  for (const ch of text) {
    ctx.fillText(ch, cx, y);
    cx += ctx.measureText(ch).width + spacing;
  }
  return cx - spacing;
}

/** 画一张预烘精灵；缺失时静默跳过（低端机或测试环境） */
export function drawSprite(ctx: any, sprite: any, x: number, y: number, w: number, h: number, alpha = 1): void {
  if (!sprite || !(sprite.width > 0)) return;
  const prev = ctx.globalAlpha;
  ctx.globalAlpha = prev * alpha;
  ctx.drawImage(sprite, x, y, w, h);
  ctx.globalAlpha = prev;
}

/* ------------------------------------------------------------------ *
 * 无离屏精灵时的矢量兜底（测试 / 极低端机）。比例与精灵版一致，只是没有纹理细节。
 * ------------------------------------------------------------------ */

export function drawPackFallback(ctx: any, r: Rect, label: string, tearP: number): void {
  const grad = ctx.createLinearGradient(r.x, r.y, r.x + r.w, r.y + r.h);
  grad.addColorStop(0, '#3d51f6');
  grad.addColorStop(0.55, '#2034dc');
  grad.addColorStop(1, '#1826b6');
  fillRound(ctx, r, 8, grad);

  ctx.save();
  roundRect(ctx, r, 8);
  ctx.clip();
  ctx.fillStyle = 'rgba(90,108,255,.9)';
  ctx.fillRect(r.x, r.y, r.w, r.h * 0.12);
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 ${Math.round(r.w * 0.08)}px ${FONT_STACK}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('拆词记', r.x + r.w * 0.08, r.y + r.h * 0.035);
  ctx.fillStyle = 'rgba(255,255,255,.6)';
  ctx.font = `500 ${Math.round(r.w * 0.03)}px ${FONT_STACK}`;
  ctx.fillText(label, r.x + r.w * 0.08, r.y + r.h * 0.09);
  ctx.strokeStyle = 'rgba(247,249,255,.9)';
  ctx.lineWidth = Math.max(1.5, r.w * 0.012);
  ctx.beginPath();
  ctx.moveTo(r.x, r.y + r.h * 0.11);
  ctx.lineTo(r.x + r.w * (1 - tearP), r.y + r.h * 0.11);
  ctx.stroke();
  ctx.restore();
}

export function drawCardFaceFallback(ctx: any, r: Rect, face: FaceSpec, accent: string, head: string): void {
  fillRound(ctx, r, r.w * 0.065, head);
  ctx.fillStyle = 'rgba(255,255,255,.92)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#14141d';
  fitFont(ctx, face.word, r.w * 0.82, r.w * 0.14, 700);
  ctx.fillText(face.word, r.x + r.w / 2, r.y + r.h * 0.62);
  ctx.fillStyle = accent;
  ctx.font = `600 ${Math.round(r.w * 0.055)}px ${FONT_STACK}`;
  ctx.fillText(face.rarity, r.x + r.w / 2, r.y + r.h * 0.78);
  ctx.strokeStyle = 'rgba(255,255,255,.85)';
  ctx.lineWidth = Math.max(1, r.w * 0.012);
  roundRect(ctx, r, r.w * 0.065);
  ctx.stroke();
}

export function drawCardBackFallback(ctx: any, r: Rect): void {
  const grad = ctx.createLinearGradient(r.x, r.y, r.x + r.w, r.y + r.h);
  grad.addColorStop(0, '#5a6fff');
  grad.addColorStop(1, '#1d2cc4');
  fillRound(ctx, r, r.w * 0.065, grad);
  ctx.strokeStyle = 'rgba(255,255,255,.8)';
  ctx.lineWidth = Math.max(1, r.w * 0.012);
  star4(ctx, r.x + r.w / 2, r.y + r.h * 0.46, r.w * 0.22, 0.24, 0);
  ctx.stroke();
  roundRect(ctx, { x: r.x + 1, y: r.y + 1, w: r.w - 2, h: r.h - 2 }, r.w * 0.06);
  ctx.stroke();
}
