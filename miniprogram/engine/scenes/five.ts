import { Timeline } from '../timeline';
import { clamp01, lerp, outBack } from '../easing';
import { ParticlePool } from '../particles';
import { CutGesture } from '../gesture';
import { FIVE, fiveDealProgress, fiveFlipStart, fiveTotal } from '../choreography';
import {
  drawCardBack,
  drawCardFront,
  drawGlow,
  drawPack,
  drawSheen,
  drawStripedFace,
  drawTrail,
  type Rect,
} from '../draw';
import { styleOf } from '../rarity-style';
import { flipState } from '../flip';
import type { QualityTier } from '../quality';
import type { Scene, SceneOptions } from '../events';

export function createFiveScene(opts: SceneOptions): Scene {
  const { ctx, width: W, height: H, cards, onEvent } = opts;
  const fast = !!opts.fast;
  const total = fiveTotal(fast);
  const flipDur = fast ? FIVE.flipFast : FIVE.flip;
  const holdDur = fast ? FIVE.holdFast : FIVE.hold;

  const packW = Math.min(W * 0.5, H * 0.26);
  const packH = packW * (4 / 3);
  const pack: Rect = { x: (W - packW) / 2, y: H * 0.42 - packH / 2, w: packW, h: packH };

  const cw = Math.min(W * 0.26, H * 0.19);
  const ch = cw * 1.4;
  const gapX = W * 0.035;
  const gapY = H * 0.02;
  const row1Y = H * 0.28 - ch / 2;
  const row2Y = row1Y + ch + gapY;

  const slots: Rect[] = [];
  for (let i = 0; i < FIVE.count; i++) {
    let x = 0;
    let y = 0;
    if (i < 3) {
      x = W / 2 + (i - 1) * (cw + gapX);
      y = row1Y;
    } else {
      x = W / 2 + (i - 3 - 0.5) * (cw + gapX);
      y = row2Y;
    }
    slots.push({ x: x - cw / 2, y, w: cw, h: ch });
  }

  const gesture = new CutGesture();
  gesture.setPackRect(packW, packH, pack.y);
  const particles = new ParticlePool(72);

  let timeline = build();
  let committed = false;
  let finished = false;
  let enabled = true;
  let speed = 1;
  let hintT = 0;
  let emitted = 0;
  let tier: QualityTier = 'L1';

  function emit(type: any, extra?: any): void {
    onEvent({ type, ...(extra || {}) });
  }

  function build(): Timeline {
    const tl = new Timeline();
    tl.add({
      name: 'burst',
      start: 0,
      dur: FIVE.burst,
      onEnter: () => {
        emit('phase', { name: 'burst', durationMs: FIVE.burst });
        emit('opened');
        particles.spawnBurst(pack.x + pack.w / 2, pack.y + pack.h * 0.3, 36, '#FDE68A', 250);
      },
    });
    tl.add({
      name: 'deal',
      start: FIVE.dealStart,
      dur: 320 + (FIVE.count - 1) * (fast ? FIVE.staggerFast : FIVE.stagger),
      onEnter: () => emit('phase', { name: 'deal', durationMs: 600 }),
    });
    for (let i = 0; i < FIVE.count; i++) {
      tl.add({
        name: 'flip-' + i,
        start: fiveFlipStart(i, fast),
        dur: flipDur,
        onEnter: () => emit('phase', { name: 'reveal', durationMs: flipDur + holdDur, index: i }),
      });
    }
    tl.add({
      name: 'summary',
      start: total - FIVE.summary,
      dur: FIVE.summary,
      onEnter: () => emit('phase', { name: 'summary', durationMs: FIVE.summary }),
    });
    tl.onEnd = () => {
      finished = true;
      emit('allRevealed');
      emit('done');
    };
    return tl;
  }

  function commit(): void {
    if (committed) return;
    committed = true;
    timeline.speed = speed;
    emit('committed', { progress: 1 });
  }

  function revealedIndex(t: number): number {
    let idx = -1;
    for (let i = 0; i < FIVE.count; i++) {
      if (t >= fiveFlipStart(i, fast) + flipDur) idx = i;
    }
    return idx;
  }

  function drawIdle(): void {
    drawPack(ctx, pack, packW * 0.08, {
      gap: gesture.progress * 0.6,
      sealGlow: 0.5 + 0.5 * Math.sin(hintT / 420),
      label: 'CET',
    });
    drawTrail(ctx, gesture.trail, '#FDE68A');
    const loop = 1600;
    const phase = (hintT % loop) / loop;
    const p = phase < 0.56 ? phase / 0.56 : 1;
    const x = pack.x + packW * 0.1 + packW * 0.8 * p;
    const y = pack.y + packH * 0.3;
    drawGlow(ctx, x, y, packW * 0.16, '#FDE68A', 0.55 * (1 - Math.max(0, phase - 0.56) / 0.44));
  }

  function drawOne(index: number, t: number): void {
    const card = cards[index];
    const style = styleOf(card.rarity);
    const slot = slots[index];
    const dp = clamp01(fiveDealProgress(t, index, fast));
    const rise = outBack(dp);
    const cx = lerp(pack.x + pack.w / 2, slot.x + slot.w / 2, rise);
    const cy = lerp(pack.y + pack.h * 0.42, slot.y + slot.h / 2, rise);
    const scale = lerp(0.5, 1, rise);
    const flipStart = fiveFlipStart(index, fast);
    const fp = t < flipStart ? 0 : clamp01((t - flipStart) / flipDur);
    const fs = flipState(fp);
    const summaryP = clamp01((t - (total - FIVE.summary)) / FIVE.summary);
    const bonus = summaryP > 0 && card.rarity === 'SSR' ? 1 + 0.06 * summaryP : 1;

    const r: Rect = {
      x: cx - (slot.w * scale * bonus) / 2,
      y: cy - (slot.h * scale * bonus) / 2,
      w: slot.w * scale * bonus,
      h: slot.h * scale * bonus,
    };

    const glow = fp >= 1 ? 0.7 + 0.3 * Math.sin(t / 380 + index) : 0;
    if (glow > 0) drawGlow(ctx, cx, cy, r.w * 1.1, style.main, style.bloom * glow * 0.7);

    ctx.save();
    ctx.globalAlpha = Math.max(0.05, dp) * fs.shade;
    const ccx = r.x + r.w / 2;
    const ccy = r.y + r.h / 2;
    if (tier === 'L0' && fp > 0.001 && fp < 0.999) {
      drawStripedFace(ctx, r, r.w * 0.08, fp, 18, (c, rr) => {
        if (fs.side === 'back') drawCardBack(c, rr, rr.w * 0.08);
        else drawCardFront(c, rr, rr.w * 0.08, card, style);
      });
    } else {
      ctx.translate(ccx, ccy);
      ctx.scale(tier === 'L2' ? 1 : fs.scaleX, 1);
      ctx.translate(-ccx, -ccy);
      if (fp <= 0.001 || fs.side === 'back') drawCardBack(ctx, r, r.w * 0.08);
      else drawCardFront(ctx, r, r.w * 0.08, card, style);
    }
    ctx.restore();

    if (glow > 0 && fp < 1) {
      const sheenP = clamp01((t - flipStart - flipDur) / 500);
      if (sheenP > 0) drawSheen(ctx, r, r.w * 0.08, sheenP, '#FFFFFF');
    }
  }

  const scene: Scene = {
    update(dt: number) {
      if (!enabled) return;
      if (!committed) {
        hintT += dt;
        return;
      }
      timeline.update(dt);
      particles.update(dt);
      const idx = revealedIndex(timeline.t);
      while (emitted <= idx) {
        emit('cardRevealed', { index: emitted });
        emitted += 1;
      }
    },
    draw(context: any, quality: QualityTier) {
      tier = quality;
      if (!committed) {
        drawIdle();
        return;
      }
      const t = timeline.t;
      if (t < 760) {
        const alpha = Math.max(0, 1 - clamp01((t - 400) / 320));
        ctx.save();
        ctx.globalAlpha = alpha;
        drawPack(ctx, pack, packW * 0.08, { gap: clamp01(t / 160), sealGlow: 1, label: 'CET' });
        ctx.restore();
      }
      for (let i = 0; i < FIVE.count; i++) drawOne(i, t);
      particles.draw(ctx);
    },
    touchStart(x: number, y: number) {
      if (!enabled || committed) return;
      gesture.touchStart(x, y);
      emit('interactionStart');
      emit('tick', { progress: 0 });
    },
    touchMove(x: number, y: number) {
      if (!enabled || committed) return;
      const done = gesture.touchMove(x, y);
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
    /** 点击推进到下一张 */
    advance() {
      if (!committed) {
        commit();
        return;
      }
      const t = timeline.t;
      for (let i = 0; i < FIVE.count - 1; i++) {
        const holdStart = fiveFlipStart(i, fast) + flipDur;
        const nextStart = fiveFlipStart(i + 1, fast);
        if (t >= holdStart && t < nextStart) {
          timeline.t = nextStart;
          return;
        }
      }
    },
    skipToEnd() {
      if (!committed) commit();
      if (finished) return;
      // 先补发未展示的卡片事件，再走时间轴终态（终态会发 allRevealed / done）
      while (emitted < FIVE.count) {
        emit('cardRevealed', { index: emitted, skipped: true });
        emitted += 1;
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
      emitted = 0;
      hintT = 0;
      gesture.reset();
      particles.clear();
    },
    destroy() {
      particles.clear();
    },
    onQualityChange() {},
    get finished() {
      return finished;
    },
  };

  return scene;
}
