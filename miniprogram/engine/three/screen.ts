/**
 * 设计坐标（1080×1920）→ 画布坐标的适配。
 *
 * 规则（第 4 批更新：全尺寸适配）：
 * 1. 竖屏（9:16 / 9:19.5 等 h/w ≥ 1.5）：等比内接，设计稿整体居中。
 *    和 9:16 完全一致，保证已验收的画面不被改动。
 * 2. 3:4 / 1:1 这类比设计稿更宽的比例：改为「内容带内接」——
 *    只要求卡包、卡牌、标题、提示所在的内容带（y∈[180,1460]）完整落进画布并留 40px 安全边，
 *    不再把 1920 高的整幅设计稿硬塞进去，因此 3:4 / 1:1 下内容明显更大、构图更满，
 *    但没有任何裁切（内容带之外只有背景装饰）。
 * 3. 横屏（w/h > 1.15，如 iPad 横向）：3D 舞台靠右一栏，文案改左对齐放左栏，
 *    而不是把竖屏构图缩成一条细带。
 *
 * 任何比例下 scale 都是等比的（x/y 同倍），所以不会变形。
 * 纯数学，可直接 Node 测试。
 */
export const DESIGN_W = 1080;
export const DESIGN_H = 1920;

/**
 * 内容带：标题基线 236 往上一个字高 ≈ 174；主角卡定格底边（投影后）≈ 1558。
 * 取 [168,1580]，留一点余量 —— 卡包 / 卡牌 / 文案都必须完整落在带内。
 */
export const CONTENT_TOP = 168;
export const CONTENT_BOTTOM = 1580;
const CONTENT_H = CONTENT_BOTTOM - CONTENT_TOP;
/** 画面安全边（逻辑 px） */
export const SAFE = 40;

export type FitMode = 'portrait' | 'tablet' | 'square' | 'landscape';

export interface Fit {
  scale: number;
  ox: number;
  oy: number;
  w: number;
  h: number;
  mode: FitMode;
  /** 标题左边界（设计坐标；居中模式下是中轴） */
  textX: number;
  /** 标题基线 y（设计坐标） */
  textY: number;
  /** 标题字号（设计坐标 px） */
  textFont: number;
  /** 副标题基线 y 与字号（设计坐标） */
  subY: number;
  subFont: number;
  textAlign: 'center' | 'left';
}

function blank(w: number, h: number): Fit {
  return {
    scale: 1,
    ox: 0,
    oy: 0,
    w,
    h,
    mode: 'portrait',
    textX: DESIGN_W / 2,
    textY: 236,
    textFont: 62,
    subY: 280,
    subFont: 25,
    textAlign: 'center',
  };
}

export function fitFor(w: number, h: number, out?: Fit): Fit {
  const cw = w > 0 ? w : DESIGN_W;
  const ch = h > 0 ? h : DESIGN_H;
  const res: Fit = out || blank(cw, ch);

  const contain = Math.min(cw / DESIGN_W, ch / DESIGN_H);
  const band = Math.min((cw - SAFE * 2) / DESIGN_W, (ch - SAFE * 2) / CONTENT_H);
  const useBand = band > contain + 1e-6;
  const s = useBand ? band : contain;
  const ratio = cw / ch;

  res.scale = s;
  res.w = cw;
  res.h = ch;
  res.mode = ratio > 1.15 ? 'landscape' : ratio > 0.95 ? 'square' : ratio > 0.65 ? 'tablet' : 'portrait';

  res.ox = (cw - DESIGN_W * s) * 0.5;
  res.oy = useBand ? (ch - CONTENT_H * s) * 0.5 - CONTENT_TOP * s : (ch - DESIGN_H * s) * 0.5;
  if (res.mode === 'landscape') {
    // 舞台靠右，给左栏文案留出 34%~42% 宽度
    const stageW = DESIGN_W * s;
    const leftCol = Math.max(200, Math.min(cw * 0.36, 520));
    const right = cw - stageW - SAFE * 1.2;
    res.ox = Math.max(leftCol + 24, Math.min(right, cw - stageW - SAFE));
  }

  // 文案
  res.textAlign = 'center';
  res.textX = DESIGN_W / 2;
  res.textY = 236;
  res.textFont = 62;
  res.subY = 280;
  res.subFont = 25;
  if (res.mode === 'landscape') {
    const colW = Math.max(150, res.ox - SAFE * 1.2 - 24);
    // 最长标题 9 字（含间距）：字宽 ≈ 字号 × 1.05
    const fontScreen = Math.max(28, Math.min(56, colW / 9.6));
    res.textAlign = 'left';
    res.textX = (SAFE * 1.2 - res.ox) / s;
    res.textFont = fontScreen / s;
    res.textY = (ch * 0.36 - res.oy) / s;
    res.subFont = (fontScreen * 0.42) / s;
    res.subY = res.textY + res.textFont * 0.86;
  }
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

/** 设计坐标矩形是否落在安全边内（>= SAFE 的边距） */
export function rectInsideSafe(fit: Fit, x: number, y: number, w: number, h: number): boolean {
  const l = designToScreenX(fit, x);
  const t = designToScreenY(fit, y);
  const r = designToScreenX(fit, x + w);
  const b = designToScreenY(fit, y + h);
  return l >= SAFE - 0.5 && t >= SAFE - 0.5 && r <= fit.w - SAFE + 0.5 && b <= fit.h - SAFE + 0.5;
}
