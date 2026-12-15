/** Canvas 2D 绘图基元：路径、星形与文字排版。
 *
 *  本文件只服务于「离屏材质烘焙」（art.ts / packMaterial.ts）与少量 3D 光栅基元
 *  （particles3d 的星形、scene 的纹理投影）。这里不包含任何可直接上屏的
 *  卡包 / 卡牌 / 卡背精灵画法 —— 拆卡画面只走 engine/three 的 3D 光栅路径
 *  （tools/check-3d-only.mjs 会拦住重新引入的 2D 兜底）。 */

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
