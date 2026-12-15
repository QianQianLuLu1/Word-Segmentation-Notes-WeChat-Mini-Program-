/**
 * 拆卡演出渲染器：把 docs/visual-prototype 的五阶段演出落到小程序 Canvas 2D。
 *
 * 设计要点：
 * 1) 所有几何都在 1080×1920 设计坐标系里算，再按画布宽度整体缩放；
 * 2) 卡包 / 卡面 / 卡背 / 光晕全部是启动时烘好的离屏精灵（art.ts），每帧只做 drawImage；
 * 3) 时间轴与镜头是 t 的纯函数（ceremony.ts），因此拖动、跳过、逐帧都可复现；
 * 4) T1/T2/T3 三级降级只改「画多少」：竖切片数、粒子条数、镜头/尘埃是否启用。
 */
import { Timeline } from '../timeline';
import { clamp01, inv, outBack, outExpo } from '../easing';
import { buildArt } from '../art';
import { TEAR_JAG } from '../packMaterial';
import type { Art, FaceSpec } from '../art';
import { RARITY_PALETTE } from '../art';
import {
  DESIGN,
  LAYOUT,
  budgetFor,
  cameraAt,
  cardStateAt,
  cueFor,
  easeInOutCubic,
  flipStartAt,
  heroSlotOf,
  paintOrderOf,
  progressIn,
  stagesFor,
} from '../ceremony';
import type { Cue, FxBudget, SceneMode, Tier } from '../ceremony';
import { createFx, drawConfetti, drawDust, drawMotes, drawRibbons, drawSparks } from '../particles';
import type { FxSets } from '../particles';
import {
  FONT_STACK,
  drawCardBackFallback,
  drawCardFaceFallback,
  drawPackFallback,
  drawSprite,
  hexToRgba,
  roundRect,
  spacedText,
  star4,
} from '../draw';
import { flipState } from '../flip';
import { mulberry32 } from '../rng';
import { CutGesture } from '../gesture';
import type { Scene, SceneOptions, StageEventType } from '../events';
import type { WordCard } from '../../models/word';
import type { Rarity } from '../../models/word';

const RANK: Record<Rarity, number> = { N: 0, R: 1, SR: 2, SSR: 3 };

export function createCeremonyScene(opts: SceneOptions, mode: SceneMode): Scene {
  const { ctx, width: W, height: H, onEvent } = opts;
  const fast = !!opts.fast;
  const cue: Cue = cueFor(mode, fast);
  const cards: WordCard[] = (opts.cards || []).slice(0, mode === 'five' ? 5 : 1);
  const count = Math.max(1, cards.length);
  const hero = heroSlotOf(count);
  // 主角 = 稀有度最高的那张；放进视觉中心槽位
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

  const fx: FxSets = createFx();
  const order = paintOrderOf(count);
  const stages = stagesFor(cue, count);
  const gesture = new CutGesture();
  gesture.setPackRect(LAYOUT.packW, LAYOUT.packH, LAYOUT.packY - LAYOUT.packH / 2);
  // 撕口锯齿由 packMaterial 统一导出：烘焙的撕裂截面与运行时裁剪必须同源
  const jag: number[] = TEAR_JAG;

  let art: Art | null = null;
  let artTried = false;
  let baseGrad: any = null;

  let timeline = build();
  let committed = false;
  let finished = false;
  let enabled = true;
  let speed = 1;
  let hintT = 0;
  let revealed: boolean[] = new Array(count).fill(false);
  let allRevealedSent = false;
  let tier: Tier = 'L1';

  function emit(type: StageEventType, extra?: any): void {
    onEvent({ type, ...(extra || {}) });
  }

  function ensureArt(): void {
    if (artTried) return;
    artTried = true;
    art = buildArt(opts.createCanvas, specs, heroIndex, packLabel, tier);
  }

  /** 屏幕 CSS 坐标 → 1080×1920 设计坐标 */
  function toDesign(x: number, y: number): { x: number; y: number } {
    const s = W / DESIGN.w;
    const oy = (H - DESIGN.h * s) / 2;
    return { x: x / s, y: (y - oy) / s };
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
        onEnter: () =>
          emit('phase', { name: 'reveal', durationMs: Math.round(cue.flipDur), index: slotToCard[s] }),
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

  /* ---------------- 绘制工具 ---------------- */

  function glow(color: string, cx: number, cy: number, r: number, alpha: number): void {
    if (alpha <= 0.005 || r <= 0) return;
    const g = ctx.createRadialGradient(cx, cy, r * 0.05, cx, cy, r);
    g.addColorStop(0, hexToRgba(color, alpha));
    g.addColorStop(0.45, hexToRgba(color, alpha * 0.3));
    g.addColorStop(1, hexToRgba(color, 0));
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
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

  /* ---------------- 卡包 ---------------- */

  function drawPack(t: number): void {
    const fade0 = cue.burst + 780;
    const fade1 = cue.burst + 1480;
    const hide = cue.burst + 1630;
    if (t > hide) return;
    const inP = outBack(inv(cue.packIn.a, cue.packIn.b, t));
    let alpha = 1;
    let y = LAYOUT.packY + (1 - inP) * 180;
    let sc = 0.94 + 0.06 * inP;
    if (t > fade0) {
      const p = inv(fade0, fade1, t);
      alpha = 1 - p;
      y = LAYOUT.packY + p * 90;
      sc = 1 - p * 0.12;
    }
    if (t < 40) alpha = t / 40;
    if (alpha <= 0.01) return;

    const pw = LAYOUT.packW;
    const ph = LAYOUT.packH;
    const x = LAYOUT.cx;
    const top = y - ph / 2;

    ctx.save();
    ctx.globalAlpha = 0.5 * alpha;
    drawSprite(ctx, art ? art.shadow : null, x - 300, y + ph * 0.46, 600, 200);
    ctx.restore();

    let tearP = 0;
    let peelP = 0;
    if (t >= cue.tear.a) tearP = easeInOutCubic(progressIn(cue.tear, t));
    if (t >= cue.peel.a) peelP = 1 - Math.pow(1 - progressIn(cue.peel, t), 3);

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    ctx.scale(sc, sc);
    ctx.rotate(-0.012);

    const left = -pw / 2;
    const topL = -ph / 2;
    const tearY = LAYOUT.tearY;

    if (art && art.pack) {
      // 主体：只画锯齿线以下。锯齿数组与烘焙撕裂截面共用 TEAR_JAG，两者不会错位。
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(left, topL + tearY);
      for (let i = 0; i <= 64; i += 1) ctx.lineTo(left + (i / 64) * pw, topL + tearY + jag[i]);
      ctx.lineTo(left + pw, topL + ph);
      ctx.lineTo(left, topL + ph);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(art.pack, left, topL, pw, ph);

      // 覆膜扫光：预烘的一条亮带按时间平移，仍在包体裁剪内，逐帧只多一次 drawImage
      if (art.packSheen && tier !== 'L2') {
        const sweep = ((t - 260) % 2400) / 1350;
        if (sweep > 0 && sweep < 1) {
          const bw = pw * 1.15;
          const bx = left - bw * 0.6 + sweep * (pw + bw * 1.2);
          ctx.save();
          ctx.translate(bx, topL);
          ctx.rotate(0.42);
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = alpha * 0.55;
          ctx.drawImage(art.packSheen, 0, 0, bw, ph * 1.2);
          ctx.restore();
        }
      }
      ctx.restore();

      const cutX = left + pw * (1 - tearP);
      // 封口条：撕下来之后它是「包口后面」的那片，所以先画，后面白口压住它的锯齿
      if (tearP > 0.02 && peelP < 1 && art.seal) {
        const fp = Math.max(peelP, tearP * 0.45);
        const fw = pw * tearP;
        // 撕开的封口条要「立刻翘起来」：抬升用 easeOut 起步快，
        // 否则撕口已经开完、条子还贴在包口上，读起来像盖子而不是撕下来的条。
        const lift = 64 * outExpo(Math.min(1, fp * 2));
        ctx.save();
        // 撕裂线以下属于包体正面，条子不能盖上去，否则锯齿会从白口里钻出来
        ctx.beginPath();
        ctx.rect(left - pw, topL - 260, pw * 3, 260 + tearY - 10);
        ctx.clip();
        ctx.globalAlpha = alpha * (1 - fp * 0.55);
        ctx.translate(cutX, topL + tearY);
        ctx.rotate(-lift * 0.0155);
        ctx.translate(0, -lift);
        // 取精灵右侧对应的那一段，纹理密度才不会随撕开进度被拉伸
        const sh = art.seal.height;
        const sw = art.seal.width * tearP;
        ctx.drawImage(art.seal, art.seal.width - sw, 0, sw, sh, 0, -78, fw, 88);
        ctx.restore();
      }
      // 撕开的截面：口腔暗部 + 白口，都只出现在已经撕开的那一段
      if (tearP > 0.004) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(cutX, topL + tearY - 2, pw * tearP, 60);
        ctx.clip();
        if (art.tearShade) {
          ctx.globalAlpha = alpha * Math.min(1, tearP * 2.2);
          ctx.drawImage(art.tearShade, cutX, topL + tearY + 5, pw * tearP, 26);
          ctx.globalAlpha = alpha;
        }
        if (art.lip) ctx.drawImage(art.lip, left, topL + tearY - 11, pw, 24);
        ctx.restore();
      }

    } else {
      drawPackFallback(ctx, { x: left, y: topL, w: pw, h: ph }, packLabel, tearP);
    }

    ctx.restore();

    // 撕口碎屑
    if (tearP > 0 && t < cue.burst + 380) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 16; i += 1) {
        const ph = i * 2.399;
        const sp = 40 + ((i * 37) % 90);
        const tau = Math.max(0, (t - (cue.tear.a + (i / 16) * 360)) / 1000);
        const px = x + pw / 2 - tearP * pw + Math.sin(ph) * 20;
        const py = y - ph / 2 + tearY + Math.sin(tau * 7 + ph) * 6 - tau * sp * 2.2;
        const a = clamp01(1 - tau / 0.55) * 0.9;
        if (a <= 0.01) continue;
        ctx.globalAlpha = a;
        ctx.fillStyle = i % 3 === 0 ? '#ffe6a8' : i % 3 === 1 ? '#b9d4ff' : '#ffb7d6';
        star4(ctx, px, py, 3 + (i % 4), 0.2, ph + tau * 3);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  /* ---------------- 卡牌 ---------------- */

  function drawCard3D(slot: number, face: any, st: { x: number; y: number; rot: number; scale: number }, angle: number, alpha: number, slices: number): void {
    const w = LAYOUT.cardW;
    const h = LAYOUT.cardH;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const D = 1450;
    const src = cos >= 0 ? face : art ? art.back : null;
    if (!src) return;
    const sw = src.width / slices;
    const base = ctx.globalAlpha;

    ctx.save();
    ctx.globalAlpha = base * alpha;
    ctx.translate(st.x, st.y);
    ctx.rotate(st.rot);
    ctx.scale(st.scale, st.scale);

    const stripW = w / slices;
    for (let k = 0; k < slices; k += 1) {
      const u = (k + 0.5) / slices - 0.5;
      const xl = u * w;
      const Z = xl * sin;
      const persp = D / (D + Z);
      const X = xl * cos * persp;
      const dw = stripW * Math.abs(cos) * persp + 0.7;
      const dh = h * persp;
      ctx.drawImage(src, k * sw, 0, sw, src.height, X - dw / 2, -dh / 2, dw, dh);
    }

    const shade = Math.abs(sin) * 0.34;
    if (shade > 0.01) {
      ctx.globalAlpha = base * alpha * shade;
      ctx.fillStyle = '#0a0a1a';
      const cw = w * Math.abs(cos);
      ctx.fillRect(-cw / 2, -h / 2, cw, h);
    }
    if (Math.abs(cos) < 0.16) {
      ctx.globalAlpha = base * alpha * (1 - Math.abs(cos) / 0.16) * 0.9;
      ctx.strokeStyle = '#dfe6ff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -h / 2 + 2);
      ctx.lineTo(0, h / 2 - 2);
      ctx.stroke();
    }
    ctx.restore();
    void slot;
  }

  function drawCardFlat(slot: number, t: number, fraw: number, budget: FxBudget): void {
    const pose = cardStateAt(slot, count, t, cue);
    if (!pose) return;
    const ci = slotToCard[slot];
    const face = art ? art.faces[ci] : null;
    const spec = specs[ci];
    const pal = RARITY_PALETTE[spec.rarity] || RARITY_PALETTE.N;

    const base: { x: number; y: number; rot: number; scale: number } = {
      x: pose.x,
      y: pose.y - Math.sin(Math.PI * fraw) * 24,
      rot: pose.rot,
      scale: pose.scale * (1 + 0.03 * Math.sin(Math.PI * fraw)),
    };

    if (budget.slices > 0 && art && face) {
      drawCard3D(slot, face, base, Math.PI * 2 * easeInOutCubic(fraw), pose.alpha, budget.slices);
    } else {
      const fs = flipState(fraw);
      const sx = tier === 'L2' ? 1 : fs.scaleX;
      const alpha = pose.alpha * (tier === 'L2' ? 0.35 + 0.65 * Math.abs(Math.cos(fraw * Math.PI)) : fs.shade);
      if (alpha > 0.01) {
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(base.x, base.y);
        ctx.rotate(base.rot);
        ctx.scale(base.scale * sx, base.scale);
        const r = { x: -LAYOUT.cardW / 2, y: -LAYOUT.cardH / 2, w: LAYOUT.cardW, h: LAYOUT.cardH };
        const backSide = fraw <= 0.001 || fs.side === 'back';
        if (backSide) {
          if (art && art.back) ctx.drawImage(art.back, r.x, r.y, r.w, r.h);
          else drawCardBackFallback(ctx, r);
        } else if (face) {
          ctx.drawImage(face, r.x, r.y, r.w, r.h);
        } else {
          drawCardFaceFallback(ctx, r, spec, pal.accent, pal.head[1]);
        }
        ctx.restore();
      }
    }

    // 稀有度光晕：卡后柔光，避免洗白卡面
    if (fraw >= 1) {
      const pulse = 0.7 + 0.3 * Math.sin(t / 380 + slot);
      glow(pal.a, pose.x, pose.y, LAYOUT.cardW * 1.05 * pose.scale, pal.stars >= 3 ? 0.3 : 0.16 * budget.bloom * pulse);
    }

    // 扫光：翻面完成后 420ms
    const st2 = flipStartAt(slot, count, cue) + cue.flipDur;
    const sp = inv(st2, st2 + 420, t);
    if (sp > 0 && sp < 1) {
      ctx.save();
      ctx.translate(pose.x, pose.y);
      ctx.rotate(pose.rot);
      ctx.scale(pose.scale, pose.scale);
      ctx.beginPath();
      roundRect(ctx, { x: -LAYOUT.cardW / 2, y: -LAYOUT.cardH / 2, w: LAYOUT.cardW, h: LAYOUT.cardH }, 20);
      ctx.clip();
      ctx.globalCompositeOperation = 'lighter';
      const x = -LAYOUT.cardW * 1.1 + sp * LAYOUT.cardW * 2.3;
      const g = ctx.createLinearGradient(x, 0, x + 120, LAYOUT.cardH);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(0.5, 'rgba(255,255,255,.42)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(-LAYOUT.cardW, -LAYOUT.cardH, LAYOUT.cardW * 2, LAYOUT.cardH * 2);
      ctx.restore();
    }
  }

  /* ---------------- 特效 ---------------- */

  function drawBurstFlash(t: number): void {
    if (t < cue.burst - 20 || t > cue.burst + 400) return;
    const fl = Math.max(0, 1 - inv(cue.burst, cue.burst + 300, t));
    if (fl <= 0) return;
    ctx.save();
    ctx.globalAlpha = fl * 0.9;
    ctx.globalCompositeOperation = 'lighter';
    if (art && art.glowWhite) ctx.drawImage(art.glowWhite, 540 - 420, LAYOUT.openY - 420, 840, 840);
    ctx.globalAlpha = fl * 0.35;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, DESIGN.w, DESIGN.h);
    ctx.restore();
  }

  function drawBurstFront(t: number, budget: FxBudget): void {
    if (t < cue.burst - 20) return;
    const fade = 1 - inv(cue.burst + 2180, cue.burst + 2880, t);
    if (fade > 0.01) {
      ctx.save();
      ctx.globalAlpha = fade;
      drawRibbons(ctx, fx, t, cue.burst, LAYOUT.cx, LAYOUT.openY, budget.ribbons);
      ctx.restore();
    }
    drawSparks(ctx, fx, t, cue.burst + 20, LAYOUT.cx, LAYOUT.openY, budget.sparks);
    drawConfetti(ctx, fx, t, cue.burst + 20, LAYOUT.cx, LAYOUT.openY, budget.confetti, 1150);
  }

  function drawHalo(t: number, budget: FxBudget): void {
    if (t < cue.freeze) return;
    const p = inv(cue.freeze, cue.freeze + 900, t);
    if (p <= 0) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.45 * p * budget.bloom;
    if (art && art.glowGold) ctx.drawImage(art.glowGold, LAYOUT.cx - 640, LAYOUT.heroY - 640, 1280, 1280);
    ctx.restore();

    for (let k = 0; k < 3; k += 1) {
      const ph = (((t - cue.freeze) / 2200 + k / 3) % 1 + 1) % 1;
      const r = 320 + ph * 430;
      const al = (1 - ph) * 0.5 * p;
      if (al <= 0.01) continue;
      ctx.save();
      ctx.strokeStyle = hexToRgba(heroPal.a, al);
      ctx.lineWidth = 1.4 + (1 - ph) * 2.2;
      ctx.beginPath();
      ctx.arc(LAYOUT.cx, LAYOUT.heroY, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = hexToRgba('#fff3c4', al * 0.7);
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.arc(LAYOUT.cx, LAYOUT.heroY, r - 2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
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

  function drawFreezeFlourish(t: number, budget: FxBudget): void {
    if (t < cue.freeze) return;
    const a = inv(cue.freeze, cue.freeze + 500, t);
    drawMotes(ctx, fx, t / 1000, a * 0.85 * budget.bloom, budget.motes);
    drawDust(ctx, fx, t / 1000, a * 0.5 * budget.bloom, budget.dust);

    // 主角卡镜面高光
    const sp = inv(cue.freeze + 50, cue.freeze + 900, t);
    if (sp > 0 && sp < 1) {
      const cw = LAYOUT.cardW * LAYOUT.heroScale;
      const ch = LAYOUT.cardH * LAYOUT.heroScale;
      ctx.save();
      ctx.beginPath();
      roundRect(ctx, { x: LAYOUT.cx - cw / 2, y: LAYOUT.heroY - ch / 2, w: cw, h: ch }, 34);
      ctx.clip();
      ctx.globalCompositeOperation = 'lighter';
      const x = LAYOUT.cx - cw * 0.9 + sp * cw * 2.0;
      const g = ctx.createLinearGradient(x, LAYOUT.heroY - ch / 2, x + 160, LAYOUT.heroY + ch / 2);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(0.5, 'rgba(255,247,220,.5)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(LAYOUT.cx - cw, LAYOUT.heroY - ch, cw * 2, ch * 2);
      ctx.restore();
    }
  }

  /* ---------------- 文案 ---------------- */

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
    ctx.font = `700 62px ${FONT_STACK}`;
    const track = 62 * 0.045;
    const gap = 62 * 0.1;
    const widths = info.parts.map(([txt]) => {
      let w = 0;
      for (const ch of txt) w += ctx.measureText(ch).width + track;
      return w - track;
    });
    const total = widths.reduce((a, b) => a + b, 0) + gap * (info.parts.length - 1);
    let x = DESIGN.w / 2 - total / 2;
    info.parts.forEach(([txt, col], i) => {
      ctx.fillStyle = col === 'blue' ? '#223eeb' : col === 'gold' ? '#d98a1f' : '#12121a';
      spacedText(ctx, txt, x, 236, track);
      x += widths[i] + gap;
    });

    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(26,26,38,.56)';
    ctx.font = `400 25px ${FONT_STACK}`;
    ctx.fillText(info.sub, DESIGN.w / 2, 280);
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

  function drawEnd(t: number): void {
    if (t < cue.end.a) return;
    const p = inv(cue.end.a, cue.end.a + 220, t);
    if (p <= 0) return;
    const g = ctx.createRadialGradient(DESIGN.w * 0.5, DESIGN.h * 0.36, 60, DESIGN.w * 0.5, DESIGN.h * 0.45, 1200);
    g.addColorStop(0, '#3049ff');
    g.addColorStop(0.42, '#223ee9');
    g.addColorStop(1, '#141d86');
    ctx.save();
    ctx.globalAlpha = p;
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, DESIGN.w, DESIGN.h);

    ctx.fillStyle = 'rgba(255,255,255,.10)';
    for (let y = 14; y < DESIGN.h; y += 26) {
      for (let x = 14; x < DESIGN.w; x += 26) {
        ctx.beginPath();
        ctx.arc(x, y, 1.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    const rnd = mulberry32(313);
    for (let i = 0; i < 90; i += 1) {
      ctx.fillStyle = 'rgba(255,255,255,' + (0.04 + rnd() * 0.12) + ')';
      ctx.beginPath();
      ctx.arc(rnd() * DESIGN.w, rnd() * DESIGN.h, 0.6 + rnd() * 1.6, 0, Math.PI * 2);
      ctx.fill();
    }

    const pf = Math.sin((t - cue.end.a) / 1000 * 1.2) * 8;
    const pw = 250;
    const phh = (pw * LAYOUT.spriteH) / LAYOUT.spriteW;
    if (art && art.shadow) ctx.drawImage(art.shadow, DESIGN.w / 2 - pw * 0.8, 300 + phh + pf, pw * 1.6, 90);
    if (art && art.pack) ctx.drawImage(art.pack, DESIGN.w / 2 - pw / 2, 300 + pf, pw, phh);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 108px ${FONT_STACK}`;
    ctx.fillText('拆词记', DESIGN.w / 2, 880);
    ctx.font = `400 40px ${FONT_STACK}`;
    ctx.fillStyle = 'rgba(255,255,255,.92)';
    ctx.fillText('拆一包，记住几个词', DESIGN.w / 2, 956);
    ctx.font = `400 22px ${FONT_STACK}`;
    ctx.fillStyle = 'rgba(255,255,255,.45)';
    ctx.fillText('Canvas 2D · 离线 · 五阶段演出', DESIGN.w / 2, 1030);
    ctx.restore();
  }

  /* ---------------- 主绘制 ---------------- */

  function render(t: number, idle: boolean, budget: FxBudget): void {
    const cam = cameraAt(t, cue, tier);
    const zoom = budget.camera ? cam.zoom : 1;

    // 画布底色（比设计稿更高或更宽时补边，避免黑边）
    if (!baseGrad) {
      baseGrad = ctx.createLinearGradient(0, 0, 0, H);
      baseGrad.addColorStop(0, '#cde8fb');
      baseGrad.addColorStop(0.55, '#f8f0ea');
      baseGrad.addColorStop(1, '#f9d0e0');
    }
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, W, H);

    const s = W / DESIGN.w;
    const oy = (H - DESIGN.h * s) / 2;
    ctx.save();
    ctx.translate(0, oy);
    ctx.scale(s, s);

    // 背景层：比镜头慢一点，形成景深视差
    const bgScale = 1 + (zoom - 1) * (1 - cam.lag);
    ctx.save();
    ctx.translate(LAYOUT.cx, DESIGN.h / 2);
    ctx.scale(bgScale, bgScale);
    ctx.translate(-LAYOUT.cx, -DESIGN.h / 2);
    drawSprite(ctx, art ? art.bg : null, 0, 0, DESIGN.w, DESIGN.h);
    if (!art || !art.bg) {
      ctx.fillStyle = 'rgba(255,255,255,.2)';
      ctx.fillRect(0, 0, DESIGN.w, DESIGN.h);
    }
    ctx.restore();

    const endMix = inv(cue.end.a, cue.end.a + 800, t);

    ctx.save();
    if (budget.camera) {
      ctx.translate(LAYOUT.cx, 1000);
      ctx.scale(zoom, zoom);
      ctx.translate(-LAYOUT.cx, -1000);
      ctx.translate(cam.shakeX, cam.shakeY);
    }

    // 舞台光柱
    const beam = ctx.createRadialGradient(540, 760, 40, 540, 760, 620);
    beam.addColorStop(0, 'rgba(255,255,255,.30)');
    beam.addColorStop(0.55, 'rgba(255,255,255,.10)');
    beam.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = beam;
    ctx.fillRect(0, 140, DESIGN.w, 1240);

    if (endMix < 1) {
      ctx.save();
      drawHalo(t, budget);
      drawPack(t);

      for (const slot of order) {
        const pose = cardStateAt(slot, count, t, cue);
        if (!pose) continue;
        ctx.save();
        ctx.globalAlpha = 0.5 * pose.alpha;
        drawSprite(
          ctx,
          art ? art.shadow : null,
          pose.x - (LAYOUT.cardW * 1.1 * pose.scale) / 2,
          pose.y + LAYOUT.cardH * pose.scale * 0.46,
          LAYOUT.cardW * 1.1 * pose.scale,
          LAYOUT.cardH * 0.3 * pose.scale,
        );
        ctx.restore();
      }

      drawBurstFlash(t);

      for (const slot of order) {
        if (slot === hero) continue;
        const fs = flipStartAt(slot, count, cue);
        drawCardFlat(slot, t, inv(fs, fs + cue.flipDur, t), budget);
      }

      // 主角压轴：先压暗背景卡片墙，再画主角
      const heroMix = inv(cue.hero.a + 120, cue.hero.b, t);
      if (heroMix > 0.001) {
        ctx.save();
        ctx.globalAlpha = heroMix;
        const sg = ctx.createRadialGradient(LAYOUT.cx, LAYOUT.heroY, 120, LAYOUT.cx, LAYOUT.heroY, 940);
        sg.addColorStop(0, 'rgba(58,48,92,0)');
        sg.addColorStop(0.45, 'rgba(58,48,92,.10)');
        sg.addColorStop(1, 'rgba(58,48,92,.34)');
        ctx.fillStyle = sg;
        ctx.fillRect(0, 0, DESIGN.w, DESIGN.h);
        ctx.restore();
      }

      const hfs = flipStartAt(hero, count, cue);
      drawCardFlat(hero, t, inv(hfs, hfs + cue.flipDur, t), budget);

      drawBurstFront(t, budget);
      drawFreezeFlourish(t, budget);
      drawBanner(t);
      ctx.restore();

      drawHeadline(t);
      drawHint(t, idle);
      drawTrail();
    }

    ctx.restore();

    if (endMix > 0) drawEnd(t);
    drawSprite(ctx, art ? art.vignette : null, 0, 0, DESIGN.w, DESIGN.h);
    ctx.restore();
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
      const budget = budgetFor(tier);
      const idle = !committed;
      const t = idle ? 420 + ((hintT % 2600) / 2600) * 1160 : timeline.t;
      render(t, idle, budget);
    },
    touchStart(x: number, y: number) {
      if (!enabled || committed) return;
      const p = toDesign(x, y);
      gesture.touchStart(p.x, p.y);
      emit('interactionStart');
      emit('tick', { progress: 0 });
    },
    touchMove(x: number, y: number) {
      if (!enabled || committed) return;
      const p = toDesign(x, y);
      const done = gesture.touchMove(p.x, p.y);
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
      for (const slot of order) {
        if (!revealed[slot]) {
          revealed[slot] = true;
          emit('cardRevealed', { index: slotToCard[slot], skipped: true });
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
    },
    get finished() {
      return finished;
    },
  };

  return scene;
}
