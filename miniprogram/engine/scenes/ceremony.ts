/**
 * 拆卡演出渲染器（真 3D）：软件光栅的透视相机 + 有厚度的卡包 / 卡牌 + 逐面光照 + 地面投影。
 *
 * 结构：
 *   - 相机：camera.ts（FOV 38°，推近 + 环绕 + 俯仰 + 震动）
 *   - 几何：geometry.ts（轮廓 / 倒角 / 撕口拆分）、pack.ts（卡包实体）、card.ts（卡牌薄板）
 *   - 光照：light.ts（主光 + 补光 + 轮廓光，Lambert + Blinn-Phong，预烘色板）
 *   - 纹理：texture.ts（透视误差自适应的纹理四边形，Canvas 2D 仿射近似）
 *   - 粒子：particles3d.ts（3D 速度 + 深度排序 + 尺寸随距离衰减）
 *   - 阴影：shadow.ts（沿主光投到地面的几何投影 + 接触 AO）
 *   - 排序：drawlist.ts（远到近，零分配）
 *
 * 时间轴、事件、命令与 2D 版完全一致：本文件只替换「怎么画」。
 */
import { Timeline } from '../timeline';
import { clamp01, inv, outBack, outExpo } from '../easing';
import { buildArt } from '../art';
import type { Art, FaceSpec } from '../art';
import { RARITY_PALETTE } from '../art';
import {
  DESIGN,
  LAYOUT,
  budgetFor,
  cameraRigAt,
  cardPoseAt,
  cueFor,
  easeInOutCubic,
  flipStartAt,
  flipYawAt,
  heroSlotOf,
  paintOrderOf,
  packTiltAt,
  progressIn,
  stagesFor,
  worldY,
} from '../ceremony';
import type { Cue, FxBudget, SceneMode, Tier } from '../ceremony';
import { clamp } from '../easing';
import { createView, defaultRig, updateView, project, depthOf, sizeAt } from '../three/camera';
import { mat4Point } from '../three/math3d';
import type { CameraView } from '../three/camera';
import { createLights } from '../three/light';
import type { LightRig, Palette } from '../three/light';
import { buildPalette, sheenAt } from '../three/light';
import { createPackRender, drawPack3D } from '../three/pack';
import type { PackRender } from '../three/pack';
import { createCardRender, drawCardSlab } from '../three/card';
import type { CardRender } from '../three/card';
import { createFx3D, emitFx3D, setFxBatch, setFxFrame } from '../three/particles3d';
import type { Fx3D } from '../three/particles3d';
import { DrawList } from '../three/drawlist';
import { projectShadowQuad, fillShadowQuad, addShadowBounds } from '../three/shadow';
import type { BBox } from '../three/shadow';
import { fitFor, screenToDesignX, screenToDesignY } from '../three/screen';
import type { Fit } from '../three/screen';
import { mat4, mat4FromEuler, mat4Dir } from '../three/math3d';
import type { Mat4 } from '../three/math3d';
import { FONT_STACK, hexToRgba, roundRect, spacedText, star4 } from '../draw';
import { mulberry32 } from '../rng';
import { CutGesture } from '../gesture';
import type { Scene, SceneOptions, StageEventType } from '../events';
import type { WordCard, Rarity } from '../../models/word';

const RANK: Record<Rarity, number> = { N: 0, R: 1, SR: 2, SSR: 3 };

/** 稀有度光效强度：N 只留一点微光，SSR 是全场最强 */
const HALO: Record<Rarity, { scale: number; alpha: number; rings: number; color: string }> = {
  N: { scale: 0.9, alpha: 0.1, rings: 0, color: '#c9ccb4' },
  R: { scale: 1.0, alpha: 0.2, rings: 1, color: '#6fb4ff' },
  SR: { scale: 1.06, alpha: 0.24, rings: 2, color: '#b985ff' },
  SSR: { scale: 1.12, alpha: 0.3, rings: 3, color: '#ffb03a' },
};

interface CardSlot {
  m: Mat4;
  x: number;
  y: number;
  z: number;
  alpha: number;
  face: any;
  scale: number;
  depth: number;
  cr: CardRender;
}

export function createCeremonyScene(opts: SceneOptions, mode: SceneMode): Scene {
  const { ctx, width: W, height: H, onEvent } = opts;
  const fast = !!opts.fast;
  const cue: Cue = cueFor(mode, fast);
  const cards: WordCard[] = (opts.cards || []).slice(0, mode === 'five' ? 5 : 1);
  const count = Math.max(1, cards.length);
  const hero = heroSlotOf(count);
  let heroIndex = 0;
  for (let i = 1; i < cards.length; i += 1) {
    if (RANK[cards[i].rarity] > RANK[cards[heroIndex].rarity]) heroIndex = i;
  }
  const slotToCard: number[] = new Array(count).fill(0);
  slotToCard[hero] = heroIndex;
  let pick = 0;
  for (let s = 0; s < count; s += 1) {
    if (s === hero) continue;
    while (pick === heroIndex) pick += 1;
    slotToCard[s] = Math.min(pick, cards.length - 1);
    pick += 1;
  }

  const specs: FaceSpec[] = cards.map((c) => ({
    id: c.id,
    word: c.word,
    phonetic: c.phonetic,
    zh: c.zh,
    pos: c.pos,
    level: c.level,
    rarity: c.rarity,
  }));

  const heroRarity: Rarity = cards[heroIndex] ? cards[heroIndex].rarity : 'N';
  const heroPal = RARITY_PALETTE[heroRarity];
  const packLabel = count === 1 ? (cards[0] ? cards[0].level : 'CET') : 'CET4 / CET6';

  /* ---------------- 3D 运行时 ---------------- */
  const view: CameraView = createView();
  const rig = defaultRig();
  const lights: LightRig = createLights();
  const list = new DrawList(1500);
  const fx: Fx3D = createFx3D();
  /** 纸屑批绘的分带边界缓冲（卡牌 + 包体，最多 7 个） */
  const OCC_MAX = 7;
  const occBuf = new Float32Array(OCC_MAX);
  const fit: Fit = fitFor(W, H);
  const texPal: Palette = buildPalette(40, 52, 132);
  const edgePal: Palette = buildPalette(232, 236, 250);
  /** 卡包侧壁：深一档的蓝（参考右缘剖面 #0E1A74），和亮倒角形成三段 */
  const sidePal: Palette = buildPalette(150, 168, 235);
  const cardEdgePal: Palette = buildPalette(245, 247, 255);
  const packSheen = { u: 0, v: 0, a: 0 };
  const sheenNrm = { x: 0, y: 0, z: 0 };
  const sheenU = { x: 0, y: 0, z: 0 };
  const sheenV = { x: 0, y: 0, z: 0 };

  let packR: PackRender | null = null;
  let geomTier: Tier | null = null;
  const slots: CardSlot[] = [];
  for (let i = 0; i < count; i += 1) {
    slots.push({
      m: mat4(),
      x: 0,
      y: 0,
      z: 0,
      alpha: 1,
      face: null,
      scale: 1,
      depth: 0,
      cr: createCardRender(LAYOUT.cardW, LAYOUT.cardH, LAYOUT.cardDepth),
    });
  }

  const order = paintOrderOf(count);
  const stages = stagesFor(cue, count);
  /** 标题每段的分段字宽缓存（measureText 结果不随帧变化） */
  const headWidths: Record<number, number[]> = {};
  const gesture = new CutGesture();
  gesture.setPackRect(LAYOUT.packW, LAYOUT.packH, LAYOUT.packY - LAYOUT.packH / 2);

  let art: Art | null = null;
  let artTried = false;
  let baseGrad: any = null;
  let gradH = 0;
  let bgFull: any = null;
  let bgCtx: any = null;
  let bgTried = false;
  /** 地面暖光并入底图后的位置签名（移动超过阈值才重烘） */
  let glowX = 1e9;
  let glowY = 1e9;
  let glowR = 0;

  function ensureBgFull(): void {
    if (bgTried) return;
    bgTried = true;
    if (!opts.createCanvas || !art || !art.bg) return;
    const c = opts.createCanvas(DESIGN.w, DESIGN.h);
    if (!c) return;
    c.width = DESIGN.w;
    c.height = DESIGN.h;
    const g = c.getContext('2d');
    if (!g) return;
    g.drawImage(art.bg, 0, 0, DESIGN.w, DESIGN.h);
    bgFull = c;
    bgCtx = g;
  }

  /**
   * 地面暖光并入整屏底图（第 4 批）。
   *
   * 暖光是一张 1545×649 的加法混合贴图，每帧单画要 3.4ms（离屏实测），
   * 但它的位置只随相机推近缓慢移动（全片 < 60px）、半径变化 < 15%。
   * 这里把它烘进底图：只有中心移动 > 10px 或半径变化 > 4% 才重烘一次（全片约 10–20 次）。
   * cover ≠ 1 时按 fit.scale/cover 反向补偿，保证暖光落点与逐帧绘制完全一致。
   */
  function bakeGlowIntoBg(cover: number, budget: FxBudget): boolean {
    if (!bgFull || !bgCtx || !art || !art.glowGold) return false;
    const p = { x: 0, y: 0, z: 0 };
    if (!project(view, 0, LAYOUT.groundY, -120, p)) return false;
    const rad = sizeAt(view, budget.bloom > 0.5 ? 620 : 460, p.z);
    const moved = Math.abs(p.x - glowX) > 10 || Math.abs(p.y - glowY) > 10 || Math.abs(rad - glowR) > rad * 0.04;
    if (!moved) return true;
    glowX = p.x;
    glowY = p.y;
    glowR = rad;
    bgCtx.save();
    bgCtx.globalAlpha = 1;
    bgCtx.globalCompositeOperation = 'source-over';
    bgCtx.clearRect(0, 0, DESIGN.w, DESIGN.h);
    bgCtx.drawImage(art.bg, 0, 0, DESIGN.w, DESIGN.h);
    bgCtx.restore();
    const k = fit.scale / cover;
    bgCtx.save();
    bgCtx.translate(DESIGN.w / 2, DESIGN.h / 2);
    bgCtx.scale(k, k);
    bgCtx.translate(-DESIGN.w / 2, -DESIGN.h / 2);
    bgCtx.globalCompositeOperation = 'lighter';
    bgCtx.globalAlpha = 0.06;
    bgCtx.drawImage(art.glowGold, p.x - rad, p.y - rad * 0.42, rad * 2, rad * 0.84);
    bgCtx.restore();
    return true;
  }

  let timeline = build();
  let committed = false;
  let finished = false;
  let enabled = true;
  let speed = 1;
  let hintT = 0;
  let revealed: boolean[] = new Array(count).fill(false);
  let allRevealedSent = false;
  let tier: Tier = 'L1';

  // 粒子在爆开时的世界原点
  const burstY = worldY(LAYOUT.openY);
  const mouthY = worldY(LAYOUT.packY) + LAYOUT.packH / 2 - LAYOUT.tearY;

  function emit(type: StageEventType, extra?: any): void {
    onEvent({ type, ...(extra || {}) });
  }

  function ensureArt(): void {
    if (artTried) return;
    artTried = true;
    art = buildArt(opts.createCanvas, specs, heroIndex, packLabel, tier);
  }

  function ensureGeom(): void {
    if (!packR || geomTier !== tier) {
      geomTier = tier;
      const segs = tier === 'L0' ? 44 : tier === 'L1' ? 32 : 20;
      const bevel = tier === 'L2' ? 5 : 9;
      packR = createPackRender(segs, bevel, LAYOUT.packDepth, edgePal, sidePal);
      for (let i = 0; i < slots.length; i += 1) {
        slots[i].face = art ? art.faces[slotToCard[i]] : null;
      }
    }
  }

  function build(): Timeline {
    const tl = new Timeline();
    tl.add({
      name: 'tear',
      start: 0,
      dur: cue.tear.b,
      onEnter: () => emit('phase', { name: 'tear', durationMs: cue.tear.b }),
    });
    tl.add({
      name: 'burst',
      start: cue.burst,
      dur: 0,
      onEnter: () => {
        emit('phase', { name: 'burst', durationMs: 0 });
        emit('opened');
        emit('impact');
      },
    });
    tl.add({
      name: 'deal',
      start: cue.apex.a,
      dur: Math.max(1, cue.fan.b - cue.apex.a),
      onEnter: () => emit('phase', { name: 'deal', durationMs: Math.round(cue.fan.b - cue.apex.a) }),
    });
    for (let s = 0; s < count; s += 1) {
      const st = flipStartAt(s, count, cue);
      tl.add({
        name: 'flip-' + s,
        start: st,
        dur: cue.flipDur,
        onEnter: () => emit('phase', { name: 'reveal', durationMs: Math.round(cue.flipDur), index: slotToCard[s] }),
      });
    }
    tl.add({
      name: 'hero',
      start: cue.hero.a,
      dur: 0,
      onEnter: () => emit('phase', { name: 'hero', durationMs: Math.round(cue.hero.b - cue.hero.a) }),
    });
    tl.add({
      name: 'freeze',
      start: cue.freeze,
      dur: 0,
      onEnter: () => {
        emit('phase', { name: 'freeze', durationMs: Math.round(cue.end.a - cue.freeze) });
        if (count === 1) emit('revealed');
      },
    });
    tl.add({
      name: 'end',
      start: cue.end.a,
      dur: Math.max(1, cue.dur - cue.end.a),
      onEnter: () => emit('phase', { name: 'end', durationMs: Math.round(cue.dur - cue.end.a) }),
    });
    tl.onEnd = () => {
      finished = true;
      emit('done');
    };
    return tl;
  }

  function commit(): void {
    if (committed) return;
    committed = true;
    timeline.t = Math.min(200, cue.packIn.b);
    timeline.speed = speed;
    emit('committed', { progress: 1 });
  }

  function checkReveals(t: number): void {
    let all = true;
    for (let s = 0; s < count; s += 1) {
      if (!revealed[s]) {
        if (t >= flipStartAt(s, count, cue) + cue.flipDur) {
          revealed[s] = true;
          emit('cardRevealed', { index: slotToCard[s] });
        } else {
          all = false;
        }
      }
    }
    if (all && !allRevealedSent) {
      allRevealedSent = true;
      emit('allRevealed');
    }
  }

  /* ---------------- 光照 / 光效工具 ---------------- */

  /* ---------------- 径向光斑 1:1 贴图缓存（第 5 批） ---------------- */

  /**
   * 稀有度光晕 / 爆闪光斑都是一张 256px 的径向精灵，每帧放大到 ~840–900px。
   * 离屏实测：放大贴一次 3.2–4.0ms，而「同尺寸 1:1 贴」只要 0.8ms —— 慢的完全是重采样。
   * 这里按「相对尺寸量化到 1/240」把它烘进一张缓存画布，之后整数平移 1:1 贴：
   * 尺寸误差 <0.4%、位置取整 ≤0.5px，都落在软光渐变里（A/B mean ≤0.02，见 docs）。
   * 只在量化档变化时重烘（光晕脉动 2.6s 一周期，全片约 20 次）。
   */
  const glowCache = { c: null as any, ctx: null as any, size: 0 };

  function blitGlow(sprite: any, cx: number, cy: number, size: number, alpha: number): boolean {
    if (!sprite || !(size > 2) || alpha <= 0.004) return false;
    const s = Math.max(2, Math.round(size));
    const x = Math.round(cx - s / 2);
    const y = Math.round(cy - s / 2);
    if (!glowCache.c || glowCache.size !== s) {
      if (!opts.createCanvas) return false;
      const c = opts.createCanvas(s, s);
      const g = c && c.getContext('2d');
      if (!c || !g) return false;
      g.drawImage(sprite, 0, 0, s, s);
      glowCache.c = c;
      glowCache.ctx = g;
      glowCache.size = s;
    }
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha;
    ctx.drawImage(glowCache.c, 0, 0, s, s, x, y, s, s);
    ctx.restore();
    return true;
  }

  /** 爆闪结束后把这块离屏内存还回去（只服务于 burst 前后 ~400ms） */
  function releaseGlowCache(): void {
    glowCache.c = null;
    glowCache.ctx = null;
    glowCache.size = 0;
  }

  function glowBillboard(t: number, budget: FxBudget, rar: Rarity, depthBase: number): void {
    const ir = HALO[rar];
    const pulse = 0.82 + 0.18 * Math.sin(t / 420);
    const depth = depthBase + 60;
    list.push(depth, (c: any) => {
      const sprite = rar === 'SSR' ? art && art.glowGold : rar === 'R' ? art && art.glowBlue : art && art.glowWhite;
      if (!sprite) return;
      const world = LAYOUT.cardW * LAYOUT.heroScale * ir.scale * 1.25;
      const s = sizeAt(view, world, depth) * pulse;
      if (s < 4) return;
      const p = { x: 0, y: 0, z: 0 };
      if (!project(view, 0, worldY(LAYOUT.heroY), 0, p)) return;
      c.save();
      c.globalCompositeOperation = 'lighter';
      c.globalAlpha = ir.alpha * budget.bloom * pulse;
      c.drawImage(sprite, p.x - s / 2, p.y - s / 2, s, s);
      c.restore();
    });
  }

  /** 稀有度光环：卡牌平面上的 3D 圆环，随卡牌一起朝向相机 */
  function glowRings(t: number, budget: FxBudget, rar: Rarity, depthBase: number): void {
    const ir = HALO[rar];
    if (ir.rings <= 0 || budget.bloom <= 0.2) return;
    const n = ir.rings;
    for (let k = 0; k < n; k += 1) {
      const ph = (((t - cue.freeze) / 2400 + k / n) % 1 + 1) % 1;
      const r = (LAYOUT.cardW * 0.62 + ph * LAYOUT.cardW * 1.35) * LAYOUT.heroScale * 0.5;
      const alpha = (1 - ph) * 0.55 * budget.bloom;
      if (alpha <= 0.02) continue;
      const cy = worldY(LAYOUT.heroY);
      list.push(depthBase + 40, (c: any) => {
        c.save();
        c.globalCompositeOperation = 'lighter';
        c.strokeStyle = hexToRgba(ir.color, alpha);
        c.lineWidth = 2.4 * (1 - ph) + 1.2;
        c.beginPath();
        const seg = 44;
        let started = false;
        for (let i = 0; i <= seg; i += 1) {
          const a = (i / seg) * Math.PI * 2;
          const p = { x: 0, y: 0, z: 0 };
          if (!project(view, Math.cos(a) * r, cy + Math.sin(a) * r, 0, p)) {
            started = false;
            continue;
          }
          if (!started) {
            c.moveTo(p.x, p.y);
            started = true;
          } else {
            c.lineTo(p.x, p.y);
          }
        }
        c.stroke();
        c.restore();
      });
    }
  }

  /* ---------------- 卡包 ---------------- */

  function drawPack(t: number, budget: FxBudget): void {
    if (!packState.visible || !packR) return;
    const alpha = packState.alpha;
    const tearP = packState.tearP;
    const peelP = packState.peelP;

    // 视角相关高光：主光在包面上的镜面反射位置（随倾角/相机一起动）
    mat4Dir(packState.m, 0, 0, 1, sheenNrm);
    mat4Dir(packState.m, 1, 0, 0, sheenU);
    mat4Dir(packState.m, 0, 1, 0, sheenV);
    sheenAt(
      lights,
      view,
      sheenNrm.x,
      sheenNrm.y,
      sheenNrm.z,
      packState.dx,
      packState.dy,
      packState.dz,
      sheenU.x,
      sheenU.y,
      sheenU.z,
      sheenV.x,
      sheenV.y,
      sheenV.z,
      packSheen,
    );

    list.push(packState.depth, (c: any) => {
      drawPack3D(c, view, lights, packR as PackRender, {
        tex: art ? art.pack : null,
        tearP,
        peelP,
        alpha,
        maxN: budget.mesh,
        groups: budget.groups,
        cavity: budget.cavity,
        tiltY: packState.tiltY,
        tiltX: packState.tiltX,
        dx: packState.dx,
        dy: packState.dy,
        dz: packState.dz,
        cavityTex: art ? art.cavity : null,
        sheenTex: art ? art.packSheen : null,
        // 包体淡出（alpha<0.85，爆开后半段）时不再叠扫光：肉眼无差，省一次全脸贴图
        sheenA: budget.bloom > 0.2 && alpha > 0.85 ? packSheen.a : 0,
        sheenU: packSheen.u,
      });
    });

    // 撕口碎屑：沿锯齿线的 3D 点，参与深度排序
    if (tearP > 0 && t < cue.burst + 420 && budget.confetti > 0) {
      const n2 = tier === 'L0' ? 16 : tier === 'L1' ? 10 : 5;
      for (let i = 0; i < n2; i += 1) {
        const ph = i * 2.399;
        const tau = Math.max(0, (t - (cue.tear.a + (i / n2) * 360)) / 1000);
        if (tau <= 0) continue;
        const a = clamp01(1 - tau / 0.55) * 0.9;
        if (a <= 0.02) continue;
        const wx = packState.dx + (0.5 - tearP) * LAYOUT.packW + Math.sin(ph) * 26 + Math.cos(ph * 1.7) * 40 * tau;
        const wy = packState.dy + LAYOUT.packH / 2 - LAYOUT.tearY + Math.sin(tau * 7 + ph) * 8 + tau * 120;
        const wz = packState.dz + Math.cos(ph) * 30 + 24;
        const col = i % 3 === 0 ? '#ffe6a8' : i % 3 === 1 ? '#b9d4ff' : '#ffb7d6';
        const dep = depthOf(view, wx, wy, wz);
        list.push(dep, (c: any) => {
          const p = { x: 0, y: 0, z: 0 };
          if (!project(view, wx, wy, wz, p)) return;
          const r = sizeAt(view, 7 + (i % 4), p.z);
          c.save();
          c.globalCompositeOperation = 'lighter';
          c.globalAlpha = a;
          c.fillStyle = col;
          star4(c, p.x, p.y, r, 0.2, ph + tau * 3);
          c.fill();
          c.restore();
        });
      }
    }
  }

  /* ---------------- 卡牌 ---------------- */

  function drawCards(t: number, budget: FxBudget, glowOnly: boolean): void {
    if (!glowOnly) {
      for (let k = 0; k < order.length; k += 1) {
        const s = order[k];
        const slot = slots[s];
        if (slot.alpha <= 0.004 || slot.depth < view.near) continue;
        const face = slot.face;
        list.push(slot.depth, (c: any) => {
          drawCardSlab(c, view, lights, slot.cr, slot.m, {
            faceTex: face,
            backTex: art ? art.back : null,
            edgePal: cardEdgePal,
            maxN: budget.mesh,
            alpha: slot.alpha,
            edges: budget.cavity,
            cast: budget.shadow > 0 ? 1 : 0,
            sheenTex: null,
          });
        });
      }
    }

    // 主角定格光效
    if (t > cue.freeze) {
      const h = slots[hero];
      if (h) glowBillboard(t, budget, heroRarity, h.depth);
      if (h) glowRings(t, budget, heroRarity, h.depth);
    }
  }

  /* ---------------- 定格卡层缓存（第 4 批） ---------------- */

  /**
   * 定格阶段（freeze 之后 4s，占全片 1/3）卡牌几乎不动：
   * 主角只做 0.7% 呼吸、手持漂移 < 0.1px/帧，五张卡的纹理光栅却要 ~11ms/帧。
   * 这里把「卡层」整体烘到一张离屏图上（只烘卡牌包围盒，不是整屏），
   * 每 8 帧刷一次（姿态误差 < 0.8px），其余帧做 1:1 blit（离屏实测 11.5ms → ~1.2ms）。
   * 只缓存卡牌本身：光环/圆环仍逐帧画（在卡后面且持续脉动/扩散），尘埃逐帧画在卡层之下。
   */
  const CARD_CACHE_AGE = 8;
  const MAX_CACHE_EDGE = 2048;
  let cacheC: any = null;
  let cacheCtx: any = null;
  let cacheTried = false;
  let cacheAge = CARD_CACHE_AGE;
  let cacheTier: Tier | null = null;
  let cacheX = 0;
  let cacheY = 0;
  let cacheW = 0;
  let cacheH = 0;

  function ensureCardCache(): boolean {
    if (cacheTried) return !!cacheCtx;
    cacheTried = true;
    if (!opts.createCanvas) return false;
    const dpr = opts.dpr || 1;
    const cw = Math.ceil(W * dpr);
    const ch = Math.ceil(H * dpr);
    // 微信 Canvas 2D 单边上限 1365；超过就退回逐帧绘制（stage.ts 已把主画布限在同一上限）
    if (cw > MAX_CACHE_EDGE || ch > MAX_CACHE_EDGE) return false;
    const c = opts.createCanvas(cw, ch);
    if (!c) return false;
    const g = c.getContext('2d');
    if (!g) return false;
    cacheC = c;
    cacheCtx = g;
    cacheW = cw;
    cacheH = ch;
    return true;
  }

  /** 卡牌在屏幕上的包围盒（逻辑 px，向外取 32px 网格，避免呼吸/漂移导致反复重烘） */
  function cardBBox(): { x: number; y: number; w: number; h: number } {
    let x0 = 1e9;
    let y0 = 1e9;
    let x1 = -1e9;
    let y1 = -1e9;
    const p = { x: 0, y: 0, z: 0, w: 0 };
    const WP = { x: 0, y: 0, z: 0 };
    for (let s = 0; s < count; s += 1) {
      const slot = slots[s];
      if (slot.alpha <= 0.004 || slot.depth < view.near) continue;
      const m = slot.m;
      const hx = LAYOUT.cardW / 2;
      const hy = LAYOUT.cardH / 2;
      for (let k = 0; k < 4; k += 1) {
        const sx = k === 0 || k === 3 ? -hx : hx;
        const sy = k < 2 ? -hy : hy;
        mat4Point(m, sx, sy, 0, WP);
        project(view, WP.x, WP.y, WP.z, p);
        const px = fit.ox + p.x * fit.scale;
        const py = fit.oy + p.y * fit.scale;
        if (px < x0) x0 = px;
        if (px > x1) x1 = px;
        if (py < y0) y0 = py;
        if (py > y1) y1 = py;
      }
    }
    if (x1 < x0) return { x: 0, y: 0, w: 0, h: 0 };
    const grid = 32;
    const pad = 48;
    const gx0 = Math.max(0, Math.floor((x0 - pad) / grid) * grid);
    const gy0 = Math.max(0, Math.floor((y0 - pad) / grid) * grid);
    const gx1 = Math.min(W, Math.ceil((x1 + pad) / grid) * grid);
    const gy1 = Math.min(H, Math.ceil((y1 + pad) / grid) * grid);
    return { x: gx0, y: gy0, w: Math.max(0, gx1 - gx0), h: Math.max(0, gy1 - gy0) };
  }

  /** 把当前帧的卡层画进缓存（按相机深度从远到近，和 DrawList 的顺序一致） */
  function renderCardCache(budget: FxBudget, bbox: { x: number; y: number; w: number; h: number }): void {
    const g = cacheCtx;
    const dpr = opts.dpr || 1;
    cacheX = bbox.x;
    cacheY = bbox.y;
    cacheW = Math.max(1, bbox.w);
    cacheH = Math.max(1, bbox.h);
    const pw = Math.max(1, Math.ceil(cacheW * dpr));
    const ph = Math.max(1, Math.ceil(cacheH * dpr));
    if (cacheC.width !== pw || cacheC.height !== ph) {
      cacheC.width = pw;
      cacheC.height = ph;
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, pw, ph);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.translate(fit.ox - cacheX, fit.oy - cacheY);
    g.scale(fit.scale, fit.scale);
    const idx: number[] = [];
    for (let s = 0; s < count; s += 1) {
      const slot = slots[s];
      if (slot.alpha <= 0.004 || slot.depth < view.near) continue;
      idx.push(s);
    }
    idx.sort((a, b) => slots[b].depth - slots[a].depth);
    for (let k = 0; k < idx.length; k += 1) {
      const slot = slots[idx[k]];
      drawCardSlab(g, view, lights, slot.cr, slot.m, {
        faceTex: slot.face,
        backTex: art ? art.back : null,
        edgePal: cardEdgePal,
        maxN: budget.mesh,
        alpha: slot.alpha,
        edges: budget.cavity,
        cast: budget.shadow > 0 ? 1 : 0,
        sheenTex: null,
      });
    }
    cacheAge = 0;
    cacheTier = tier;
  }

  /** 贴缓存：与绘图层同分辨率、整数偏移、1:1，不走重采样 */
  function blitCardCache(): void {
    const dpr = opts.dpr || 1;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.drawImage(cacheC, cacheX, cacheY, cacheW, cacheH);
    ctx.restore();
  }

  function invalidateCardCache(): void {
    cacheAge = CARD_CACHE_AGE;
  }

  /* ---------------- 特效 ---------------- */

  function drawBurstFlash(t: number): void {
    if (t < cue.burst - 20 || t > cue.burst + 400) return;
    const fl = Math.max(0, 1 - inv(cue.burst, cue.burst + 300, t));
    if (fl <= 0) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // 840px 光斑同样走 1:1 缓存贴（放大贴单帧 ~4.5ms，是爆开尾帧的主要来源之一）
    if (art && art.glowWhite) blitGlow(art.glowWhite, 540, 840, 840, fl * 0.55);
    ctx.globalAlpha = fl * 0.22;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, DESIGN.w, DESIGN.h);
    ctx.restore();
    if (t > cue.burst + 260) releaseGlowCache();
  }

  function drawTrail(): void {
    const pts = gesture.trail;
    if (pts.length < 2) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(253,230,138,.9)';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,.85)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();
  }

  /* ---------------- 文案（2D 覆盖层，位置与 2D 版一致） ---------------- */

  function titleFor(idx: number): { parts: Array<[string, string]>; sub: string } {
    const label = heroPal.label;
    if (idx === 0) return { parts: [['按住卡包，向右', 'ink'], ['一撕', 'blue']], sub: '像拆真的卡包一样，解压' };
    if (idx === 1) return { parts: [['撕开的', 'ink'], ['一瞬间', 'blue']], sub: '彩带、纸屑与卡片同时喷出' };
    if (idx === 2) {
      return {
        parts: [['一包 ', 'ink'], [String(count), 'blue'], [' 张单词卡', 'ink']],
        sub: '每一包都是盲盒',
      };
    }
    if (idx === 3) return { parts: [['每一张，都是', 'ink'], ['盲盒', 'blue']], sub: '卡面由单词本身生成，张张不重样' };
    return { parts: [['抽中', 'ink'], ['「' + label + '」', 'gold'], ['的那一刻', 'ink']], sub: '按电影字幕词频加权，越常用越常见' };
  }

  function drawHeadline(t: number): void {
    let idx = -1;
    for (let i = 0; i < stages.length; i += 1) {
      if (t >= stages[i].t0 - 1 && t < stages[i].t1) {
        idx = i;
        break;
      }
    }
    if (idx < 0) return;
    const st = stages[idx];
    const alpha = Math.min(inv(st.t0, st.t0 + 220, t), 1 - inv(st.t1 - 160, st.t1, t));
    if (alpha <= 0.01) return;
    const info = titleFor(idx);

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    const font = Math.round(fit.textFont);
    ctx.font = `700 ${font}px ${FONT_STACK}`;
    const track = font * 0.045;
    const gap = font * 0.1;
    // 字宽只跟字体/字号/文案有关，逐帧 measureText 是纯浪费（实测 0.22ms/帧）——按「阶段+字号」缓存
    const wKey = idx * 100 + font;
    let widths = headWidths[wKey];
    if (!widths) {
      widths = info.parts.map(([txt]) => {
        let w = 0;
        for (const ch of txt) w += ctx.measureText(ch).width + track;
        return w - track;
      });
      headWidths[wKey] = widths;
    }
    const total = widths.reduce((a, b) => a + b, 0) + gap * (info.parts.length - 1);
    let x = fit.textAlign === 'left' ? fit.textX : fit.textX - total / 2;
    info.parts.forEach(([txt, col], i) => {
      ctx.fillStyle = col === 'blue' ? '#223eeb' : col === 'gold' ? '#d98a1f' : '#12121a';
      spacedText(ctx, txt, x, fit.textY, track);
      x += widths[i] + gap;
    });

    ctx.textAlign = fit.textAlign;
    ctx.fillStyle = 'rgba(26,26,38,.56)';
    ctx.font = `400 ${Math.round(fit.subFont)}px ${FONT_STACK}`;
    ctx.fillText(info.sub, fit.textAlign === 'left' ? fit.textX : fit.textX, fit.subY);
    ctx.restore();
  }

  function drawHint(t: number, idle: boolean): void {
    let a: number;
    if (idle) {
      a = inv(420, 700, t) * (1 - inv(1500, 1720, t));
    } else {
      if (t > cue.tear.b + 30) return;
      a = 1 - inv(cue.tear.b - 220, cue.tear.b, t);
    }
    if (a <= 0.01) return;
    const pulse = 0.6 + 0.4 * Math.sin(t * 0.0052);
    const p = easeInOutCubic(inv(550, 1250, t));

    ctx.save();
    ctx.globalAlpha = a;
    const px = 690 + (763 - 690) * p;
    const py = 1150 + (764 - 1150) * p;
    ctx.strokeStyle = 'rgba(255,255,255,.95)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(px, py, 30, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(34,62,235,.5)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(px, py, 30, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(34,62,235,' + (0.1 + pulse * 0.12) + ')';
    ctx.beginPath();
    ctx.arc(px, py, 30, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(34,62,235,' + (0.45 + pulse * 0.4) + ')';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(660, 1453);
    ctx.lineTo(760, 1453);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(742, 1442);
    ctx.lineTo(762, 1453);
    ctx.lineTo(742, 1464);
    ctx.stroke();

    ctx.fillStyle = 'rgba(30,30,44,.78)';
    ctx.font = `400 30px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.fillText('按住卡包，向右拖动撕开', DESIGN.w / 2, 1516);
    ctx.fillStyle = 'rgba(30,30,44,.42)';
    ctx.font = `400 23px ${FONT_STACK}`;
    ctx.fillText(count + ' 张待拆 · 离线词库 · 无需联网', DESIGN.w / 2, 1556);
    ctx.restore();
  }

  function heroBannerText(): { text: string; a: string; b: string } {
    if (heroRarity === 'SSR') return { text: '传说 · 卡池里最稀有', a: '#ffb03a', b: '#ff5e8a' };
    if (heroRarity === 'SR') return { text: '史诗 · 本次最佳', a: '#b985ff', b: '#7b3cff' };
    if (heroRarity === 'R') return { text: '稀有 · 本次最佳', a: '#6fb4ff', b: '#2f6bff' };
    return { text: '常见 · 下次更欧', a: '#c9ccb4', b: '#8f947c' };
  }

  function drawBanner(t: number): void {
    if (t < cue.freeze) return;
    const p = outBack(inv(cue.freeze + 80, cue.freeze + 500, t));
    if (p <= 0) return;
    const info = heroBannerText();
    const bw = 556;
    const bh = 62;
    const y = 606 - (1 - p) * 60;
    const x = DESIGN.w / 2 - bw / 2;
    ctx.save();
    ctx.globalAlpha = Math.min(1, p);
    const g = ctx.createLinearGradient(x, y, x + bw, y + bh);
    g.addColorStop(0, info.a);
    g.addColorStop(0.55, info.b);
    g.addColorStop(1, info.b);
    ctx.fillStyle = g;
    roundRect(ctx, { x, y, w: bw, h: bh }, 31);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255,255,255,.55)';
    ctx.lineWidth = 1.2;
    roundRect(ctx, { x: x + 1, y: y + 1, w: bw - 2, h: bh - 2 }, 30);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = `700 27px ${FONT_STACK}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    star4(ctx, x + 44, y + bh / 2, 13, 0.24, 0);
    ctx.fill();
    ctx.fillText(info.text, x + 70, y + bh / 2 + 1);
    ctx.restore();
  }

  /** 片尾底图（渐变 + 网点 + 星尘）烘一次，避免每帧画 2600 个圆点 */
  let endBg: any = null;
  let endBgTried = false;
  function ensureEndBg(): void {
    if (endBgTried) return;
    endBgTried = true;
    if (!opts.createCanvas) return;
    const c = opts.createCanvas(360, 640);
    if (!c) return;
    c.width = 360;
    c.height = 640;
    const g = c.getContext('2d');
    if (!g) return;
    g.scale(1 / 3, 1 / 3);
    const rg = g.createRadialGradient(DESIGN.w * 0.5, DESIGN.h * 0.36, 60, DESIGN.w * 0.5, DESIGN.h * 0.45, 1200);
    rg.addColorStop(0, '#3049ff');
    rg.addColorStop(0.42, '#223ee9');
    rg.addColorStop(1, '#141d86');
    g.fillStyle = rg;
    g.fillRect(0, 0, DESIGN.w, DESIGN.h);

    g.fillStyle = 'rgba(255,255,255,.10)';
    g.beginPath();
    for (let y = 14; y < DESIGN.h; y += 26) {
      for (let x = 14; x < DESIGN.w; x += 26) {
        g.moveTo(x + 1.2, y);
        g.arc(x, y, 1.2, 0, Math.PI * 2);
      }
    }
    g.fill();
    const rnd = mulberry32(313);
    for (let i = 0; i < 90; i += 1) {
      g.fillStyle = 'rgba(255,255,255,' + (0.04 + rnd() * 0.12) + ')';
      g.beginPath();
      g.arc(rnd() * DESIGN.w, rnd() * DESIGN.h, 0.6 + rnd() * 1.6, 0, Math.PI * 2);
      g.fill();
    }
    endBg = c;
  }

  function drawEnd(t: number): void {
    if (t < cue.end.a) return;
    const p = inv(cue.end.a, cue.end.a + 220, t);
    if (p <= 0) return;
    ensureEndBg();
    ctx.save();
    ctx.globalAlpha = p;
    if (endBg) {
      ctx.drawImage(endBg, 0, 0, DESIGN.w, DESIGN.h);
    } else {
      const g = ctx.createRadialGradient(DESIGN.w * 0.5, DESIGN.h * 0.36, 60, DESIGN.w * 0.5, DESIGN.h * 0.45, 1200);
      g.addColorStop(0, '#3049ff');
      g.addColorStop(0.42, '#223ee9');
      g.addColorStop(1, '#141d86');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, DESIGN.w, DESIGN.h);
    }

    const pf = Math.sin(((t - cue.end.a) / 1000) * 1.2) * 8;
    // 片尾定格卡包：直接用 3D 实体渲染，不再贴 2D 卡包精灵 / 椭圆阴影贴图
    const pw = 250;
    const phh = (pw * LAYOUT.spriteH) / LAYOUT.spriteW;
    if (packR) {
      drawPack3D(ctx, view, lights, packR, {
        tex: art ? art.pack : null,
        tearP: 0,
        peelP: 0,
        alpha: 1,
        maxN: 4,
        groups: 6,
        cavity: false,
        tiltY: -0.18,
        tiltX: 0.05,
        dx: 0,
        dy: worldY(300 + phh / 2) - pf,
        dz: 0,
        scale: pw / LAYOUT.packW,
      });
    }

    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 108px ${FONT_STACK}`;
    ctx.fillText('拆词记', DESIGN.w / 2, 880);
    ctx.font = `400 40px ${FONT_STACK}`;
    ctx.fillStyle = 'rgba(255,255,255,.92)';
    ctx.fillText('拆一包，记住几个词', DESIGN.w / 2, 956);
    ctx.font = `400 22px ${FONT_STACK}`;
    ctx.fillStyle = 'rgba(255,255,255,.45)';
    ctx.fillText('Canvas 2D · 软件 3D · 五阶段演出', DESIGN.w / 2, 1030);
    ctx.restore();
  }

  /* ---------------- 主绘制 ---------------- */

  const packState = {
    visible: false,
    alpha: 1,
    tearP: 0,
    peelP: 0,
    dx: 0,
    dy: 0,
    dz: 0,
    tiltY: 0,
    tiltX: 0,
    depth: 0,
    m: mat4(),
  };

  function updatePackState(t: number): void {
    packState.visible = false;
    const hide = cue.burst + 1500;
    if (t > hide) return;
    const tilt = packTiltAt(t, cue);
    const inP = outBack(inv(cue.packIn.a, cue.packIn.b, t));
    let alpha = 1;
    const dx = tilt.dx;
    let dy = tilt.dy + (1 - inP) * -60;
    const dz = tilt.dz;
    if (t > cue.burst + 700) {
      const p = inv(cue.burst + 700, hide, t);
      alpha = 1 - p;
      dy -= p * 60;
    }
    if (t < 40) alpha = t / 40;
    if (alpha <= 0.01) return;

    let tearP = 0;
    let peelP = 0;
    if (t >= cue.tear.a) tearP = easeInOutCubic(progressIn(cue.tear, t));
    if (t >= cue.peel.a) peelP = 1 - Math.pow(1 - progressIn(cue.peel, t), 3);

    packState.visible = true;
    packState.alpha = alpha;
    packState.tearP = tearP;
    packState.peelP = peelP;
    packState.dx = dx;
    packState.dy = dy;
    packState.dz = dz;
    packState.tiltY = tilt.yaw;
    packState.tiltX = tilt.pitch;
    packState.depth = depthOf(view, dx, dy, dz);
    mat4FromEuler(packState.m, dx, dy, dz, 0, tilt.yaw, tilt.pitch, 1, 1, 1);
  }

  function updateSlots(t: number): void {
    for (let s = 0; s < count; s += 1) {
      const slot = slots[s];
      slot.alpha = 0;
      const pose = cardPoseAt(s, count, t, cue);
      if (!pose) continue;
      const fs = flipStartAt(s, count, cue);
      const fraw = inv(fs, fs + cue.flipDur, t);
      const yaw = pose.yaw + flipYawAt(fraw);
      const sc = pose.scale;
      let yy = pose.y;
      // 落位震动：主角定格瞬间叠加一次阻尼下沉
      if (s === hero && t > cue.hero.b) {
        const dt = (t - cue.hero.b) / 1000;
        if (dt < 1.2) yy += Math.exp(-dt * 5.2) * Math.sin(dt * 26) * 7;
      }
      mat4FromEuler(slot.m, pose.x, yy, pose.z, pose.roll, yaw, pose.pitch, sc, sc, sc);
      slot.x = pose.x;
      slot.y = yy;
      slot.z = pose.z;
      slot.alpha = pose.alpha;
      slot.scale = sc;
      slot.depth = depthOf(view, pose.x, yy, pose.z);
    }
  }

  /** 阴影缓冲：1/3 分辨率画四边形，放大回屏时边缘自然变柔（比多层同心填充更省） */
  const SHADOW_K = 4;
  let shadowBuf: any = null;
  let shadowCtx: any = null;
  let shadowTried = false;
  const shadowBB: BBox = { x0: 0, y0: 0, x1: 0, y1: 0 };
  function ensureShadowBuf(): boolean {
    if (shadowTried) return !!shadowCtx;
    shadowTried = true;
    if (!opts.createCanvas) return false;
    const bw = Math.max(64, Math.ceil(W / SHADOW_K));
    const bh = Math.max(64, Math.ceil(H / SHADOW_K));
    const c = opts.createCanvas(bw, bh);
    if (!c) return false;
    c.width = bw;
    c.height = bh;
    const g = c.getContext('2d');
    if (!g) return false;
    shadowBuf = c;
    shadowCtx = g;
    return true;
  }

  /** 地面投影统一先画，避免卡牌阴影压到卡包上 */
  function shadowPass(budget: FxBudget): void {
    if (budget.shadow <= 0) return;
    // 卡包不可见（爆开后 / 定格阶段）时没有地面投影要画：跳过整块缓冲的清屏与回贴
    if (!packState.visible) return;
    // 拿不到离屏画布（极老基础库）就直接画在主画布上，只是少了放大柔边
    const soft = ensureShadowBuf();
    const g = soft ? shadowCtx : ctx;
    if (soft) {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, shadowBuf.width, shadowBuf.height);
      g.scale(1 / SHADOW_K, 1 / SHADOW_K);
    }
    shadowBB.x0 = 1e9;
    shadowBB.y0 = 1e9;
    shadowBB.x1 = -1e9;
    shadowBB.y1 = -1e9;
    let any = false;
    if (packState.visible) {
      const layers = budget.shadow > 1 ? 2 : 1;
      // 只投底部 22%：整片轮廓投到地面会拉成一条「托板」，见 shadow.ts 注释
      const bh = LAYOUT.packH * 0.60;
      if (
        projectShadowQuad(
          view,
          lights,
          packState.m,
          LAYOUT.packW,
          LAYOUT.packH,
          LAYOUT.groundY,
          -LAYOUT.packH / 2 + bh / 2,
          bh,
        )
      ) {
        fillShadowQuad(g, 0.40 * packState.alpha, layers, art ? art.shadowBlob : null);
        addShadowBounds(shadowBB, layers, 8);
        // 柔边核是纵向拉长的椭圆，比几何四边形高很多，回贴区域要一起放大
        if (art && art.shadowBlob) {
          shadowBB.y1 += 74;
          shadowBB.y0 -= 40;
        }
        any = true;
      }
    }
    if (soft && any) {
      // 只回贴阴影所在的横向条带，别做整屏合成
      const bx0 = Math.max(0, Math.floor(shadowBB.x0));
      const by0 = Math.max(0, Math.floor(shadowBB.y0));
      const bx1 = Math.min(W, Math.ceil(shadowBB.x1));
      const by1 = Math.min(H, Math.ceil(shadowBB.y1));
      if (bx1 > bx0 && by1 > by0) {
        ctx.drawImage(
          shadowBuf,
          bx0 / SHADOW_K,
          by0 / SHADOW_K,
          (bx1 - bx0) / SHADOW_K,
          (by1 - by0) / SHADOW_K,
          bx0,
          by0,
          bx1 - bx0,
          by1 - by0,
        );
      }
    }
  }

  function render(t: number, idle: boolean, budget: FxBudget): void {
    // 背景铺满整块画布（比设计稿更宽/更高时不留黑边）
    if (!baseGrad || gradH !== H) {
      gradH = H;
      baseGrad = ctx.createLinearGradient(0, 0, 0, H);
      baseGrad.addColorStop(0, '#cde8fb');
      baseGrad.addColorStop(0.55, '#f8f0ea');
      baseGrad.addColorStop(1, '#fbe7ee');
    }

    const r = cameraRigAt(t, cue, tier);
    rig.dist = r.dist;
    rig.yaw = r.yaw;
    rig.pitch = r.pitch;
    rig.roll = r.roll;
    rig.fovY = r.fovY;
    rig.targetX = r.targetX;
    rig.targetY = r.targetY;
    rig.targetZ = r.targetZ;
    rig.shakeX = r.shakeX;
    rig.shakeY = r.shakeY;
    updateView(view, rig, DESIGN.w, DESIGN.h);

    // 背景：整屏底图 1:1 blit + 轻微视差（只平移不缩放，避免全屏重采样）
    ensureBgFull();
    // 背景按 cover 铺满（比设计稿更宽/更高时也铺到边，不留色带）
    const cover = Math.max(W / DESIGN.w, H / DESIGN.h);
    // 地面暖光优先并入底图（省掉每帧一次 ~800k px 的加法混合）；没有离屏画布时退回逐帧绘制
    const glowBaked = budget.shadow > 0 ? bakeGlowIntoBg(cover, budget) : false;
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.scale(cover, cover);
    if (bgFull) ctx.drawImage(bgFull, -DESIGN.w / 2, -DESIGN.h / 2);
    else if (art && art.bg) ctx.drawImage(art.bg, -DESIGN.w / 2, -DESIGN.h / 2, DESIGN.w, DESIGN.h);
    ctx.restore();

    // 片尾淡入过半后就不再画 3D 场景（被蓝底整屏覆盖，省一次全屏重绘）
    const endMix = t > cue.end.a + 380 ? 1 : inv(cue.end.a, cue.end.a + 800, t);
    ensureGeom();
    updatePackState(t);
    updateSlots(t);

    ctx.save();
    ctx.translate(fit.ox, fit.oy);
    ctx.scale(fit.scale, fit.scale);

    if (endMix < 1) {
      list.reset();

      // 定格阶段（freeze + 480ms 之后）卡层走离屏缓存：3 帧一刷 + 其余帧 1:1 blit。
      // 姿态变化 < 0.5px / 3 帧（呼吸 0.7%/s、手持漂移 3.4px/2s），肉眼不可辨。
      // T3（低端档）本身已 70+fps，且设备内存紧张：不开卡层缓存
      const cacheable = tier !== 'L2' && t > cue.freeze + 480 && ensureCardCache();

      // 地面暖光：给「地面」一个落点（正常情况下已并入底图，见 bakeGlowIntoBg）
      if (budget.shadow > 0 && !glowBaked) {
        const p = { x: 0, y: 0, z: 0 };
        if (project(view, 0, LAYOUT.groundY, -120, p)) {
          const rad = sizeAt(view, budget.bloom > 0.5 ? 620 : 460, p.z);
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = 0.06;
          if (art && art.glowGold) ctx.drawImage(art.glowGold, p.x - rad, p.y - rad * 0.42, rad * 2, rad * 0.84);
          ctx.restore();
        }
      }

      // 低档位（L1/L2）允许把纸屑按同色同 alpha 合并批绘：省 ~36% 的 fill 次数，
      // 代价只是纸屑互相遮挡的前后关系被压平（L0 必须逐片画，A/B mean 0.32 > 0.15 门限）。
      setFxBatch(tier !== 'L0');
      shadowPass(budget);
      drawPack(t, budget);

      if (t >= cue.burst) {
        const fade = 1 - inv(cue.burst + 2500, cue.burst + 3200, t);
        fx.streak = clamp(fade, 0, 1);
        // 纸屑批绘的分带边界 = 本帧可见卡牌 + 包体的深度（远→近），保证纸屑与它们的遮挡关系不变
        let on = 0;
        if (packState.visible) occBuf[on++] = packState.depth;
        for (let s = 0; s < count && on < OCC_MAX; s += 1) {
          if (slots[s].alpha > 0.004 && slots[s].depth >= view.near) occBuf[on++] = slots[s].depth;
        }
        for (let i = 1; i < on; i += 1) {
          const v = occBuf[i];
          let j = i - 1;
          while (j >= 0 && occBuf[j] < v) {
            occBuf[j + 1] = occBuf[j];
            j -= 1;
          }
          occBuf[j + 1] = v;
        }
        setFxFrame(occBuf, on, W, H);
        emitFx3D(
          fx,
          list,
          view,
          lights,
          t,
          cue.burst + 20,
          0,
          burstY,
          70,
          budget.confetti,
          budget.sparks,
          budget.ribbons,
          // 定格缓存路径下，尘埃并入卡层缓存（画在卡后面），不再逐帧压到卡上
          cacheable ? 0 : budget.motes,
        );
      }

      // 定格阶段（freeze 后）卡层走离屏缓存：8 帧一刷 + 其余帧 1:1 blit。
      // 姿态变化 < 0.8px / 8 帧（呼吸 0.7%/s、手持漂移 3.4px/2s），肉眼不可辨。
      drawCards(t, budget, cacheable);
      list.flush(ctx);
      if (cacheable) {
        const bbox = cardBBox();
        const moved = bbox.w !== 0 && (bbox.x !== cacheX || bbox.y !== cacheY || bbox.w !== cacheW || bbox.h !== cacheH);
        if (cacheAge >= CARD_CACHE_AGE || cacheTier !== tier || moved) renderCardCache(budget, bbox);
        else cacheAge += 1;
        // 尘埃（星尘）逐帧画在卡层之下：缓存只包含卡牌，不把尘埃压到卡面上
        for (let i = 0; i < fx.motes.length; i += 1) fx.motes[i].fn(ctx);
        blitCardCache();
      } else {
        cacheAge = CARD_CACHE_AGE;
      }

      drawBurstFlash(t);
      drawBanner(t);
      drawHeadline(t);
      drawHint(t, idle);
      drawTrail();
    }
    ctx.restore();

    if (endMix > 0) {
      ctx.save();
      ctx.translate(fit.ox, fit.oy);
      ctx.scale(fit.scale, fit.scale);
      drawEnd(t);
      ctx.restore();
    }

  }

  /* ---------------- 手势 ---------------- */

  const scene: Scene = {
    update(dt: number) {
      if (!enabled) return;
      if (!committed) {
        hintT += dt;
        return;
      }
      timeline.update(dt);
      checkReveals(timeline.t);
    },
    draw(context: any, quality: Tier) {
      if (context && context !== ctx) {
        // 小程序每帧传同一个 ctx；这里仅为类型完整性保留
      }
      tier = quality;
      ensureArt();
      // 片尾底图在待机段就烘好，避免片尾第一帧出现一次性卡顿
      if (!committed) ensureEndBg();
      const budget = budgetFor(tier);
      const idle = !committed;
      const t = idle ? 420 + ((hintT % 2600) / 2600) * 1160 : timeline.t;
      render(t, idle, budget);
    },
    touchStart(x: number, y: number) {
      if (!enabled || committed) return;
      gesture.touchStart(screenToDesignX(fit, x), screenToDesignY(fit, y));
      emit('interactionStart');
      emit('tick', { progress: 0 });
    },
    touchMove(x: number, y: number) {
      if (!enabled || committed) return;
      const done = gesture.touchMove(screenToDesignX(fit, x), screenToDesignY(fit, y));
      emit('tick', { progress: gesture.progress });
      if (done) commit();
    },
    touchEnd() {
      if (!enabled || committed) return;
      if (gesture.canCommit()) commit();
      else {
        gesture.reset();
        emit('retracted');
      }
    },
    autoSlice() {
      commit();
    },
    advance() {
      if (!committed) {
        commit();
        return;
      }
      const t = timeline.t;
      for (let s = 0; s < count; s += 1) {
        const start = flipStartAt(s, count, cue);
        if (t < start) {
          timeline.t = start;
          return;
        }
      }
      scene.skipToEnd();
    },
    skipToEnd() {
      if (!committed) commit();
      if (finished) return;
      for (const s of order) {
        if (!revealed[s]) {
          revealed[s] = true;
          emit('cardRevealed', { index: slotToCard[s], skipped: true });
        }
      }
      if (!allRevealedSent) {
        allRevealedSent = true;
        emit('allRevealed');
      }
      timeline.skipToEnd();
    },
    setSpeed(v: number) {
      speed = v;
      timeline.setSpeed(v);
    },
    reset() {
      invalidateCardCache();
      timeline = build();
      timeline.setSpeed(speed);
      committed = false;
      finished = false;
      revealed = new Array(count).fill(false);
      allRevealedSent = false;
      hintT = 0;
      gesture.reset();
    },
    destroy() {
      gesture.reset();
    },
    onQualityChange(next: Tier) {
      tier = next;
      invalidateCardCache();
    },
    get finished() {
      return finished;
    },
  };

  return scene;
}
