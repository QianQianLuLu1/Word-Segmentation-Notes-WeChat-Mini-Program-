/**
 * 设计坐标（1080×1920）→ 画布坐标的等比适配。
 *
 * 规则：s = min(W/1080, H/1920)，设计稿整体居中，四周留边由背景铺满。
 * 之所以不用「按宽度铺满」，是因为 3:4 / 1:1 这类比设计稿更宽的比例下
 * 按宽度铺满会把上下两端（标题、卡包底部）裁掉；等比内接能保证
 * 卡包 / 卡牌 / 文案永远完整落在画布里。
 *
 * 纯数学，可直接 Node 测试。
 */
export const DESIGN_W = 1080;
export const DESIGN_H = 1920;

export interface Fit {
  scale: number;
  ox: number;
  oy: number;
  w: number;
  h: number;
}

export function fitFor(w: number, h: number, out?: Fit): Fit {
  const cw = w > 0 ? w : DESIGN_W;
  const ch = h > 0 ? h : DESIGN_H;
  const scale = Math.min(cw / DESIGN_W, ch / DESIGN_H);
  const res: Fit = out || { scale: 1, ox: 0, oy: 0, w: cw, h: ch };
  res.scale = scale;
  res.ox = (cw - DESIGN_W * scale) * 0.5;
  res.oy = (ch - DESIGN_H * scale) * 0.5;
  res.w = cw;
  res.h = ch;
  return res;
}

export function designToScreenX(fit: Fit, x: number): number {
  return fit.ox + x * fit.scale;
}

export function designToScreenY(fit: Fit, y: number): number {
  return fit.oy + y * fit.scale;
}

export function screenToDesignX(fit: Fit, x: number): number {
  return (x - fit.ox) / fit.scale;
}

export function screenToDesignY(fit: Fit, y: number): number {
  return (y - fit.oy) / fit.scale;
}

/** 设计坐标矩形是否完整落在画布内（给适配测试与断言用） */
export function rectInsideCanvas(fit: Fit, x: number, y: number, w: number, h: number): boolean {
  const l = designToScreenX(fit, x);
  const t = designToScreenY(fit, y);
  const r = designToScreenX(fit, x + w);
  const b = designToScreenY(fit, y + h);
  return l >= -0.51 && t >= -0.51 && r <= fit.w + 0.51 && b <= fit.h + 0.51;
}
