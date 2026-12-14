import { Timeline } from '../timeline';
import { clamp01, lerp } from '../easing';
import { ParticlePool } from '../particles';
import { CutGesture } from '../gesture';
import { SINGLE, singleStateAt } from '../choreography';
import {
  drawCardBack,
  drawCardFront,
  drawGlow,
  drawPack,
  drawSheen,
  drawStripedFace,
  drawTrail,
  fillRound,
  hexToRgba,
  roundRect,
  type Rect,
} from '../draw';
import { styleOf } from '../rarity-style';
import { flipState } from '../flip';
import type { QualityTier } from '../quality';
import type { Scene, SceneOptions } from '../events';

export function createSingleScene(opts: SceneOptions): Scene {
  const { ctx, width: W, height: H, cards, onEvent } = opts;
  const card = cards[0];
  const style = styleOf(card.rarity);

  const packW = Math.min(W * 0.56, H * 0.34);
  const packH = packW * (4 / 3);
  const pack: Rect = { x: (W - packW) / 2, y: H * 0.5 - packH / 2 - H * 0.02, w: packW, h: packH };

  const cardW = Math.min(packW * 0.78, W * 0.62);
  const cardH = Math.min(cardW * 1.4, H * 0.52);
  const rest: Rect = { x: (W - cardW) / 2, y: H * 0.44 - cardH / 2, w: cardW, h: cardH };

  const gesture = new CutGesture();
  gesture.setPackRect(packW, packH, pack.y);

  const particles = new ParticlePool(64);
  let timeline = build();
  let committed = false;
  let finished = false;
  let enabled = true;
  let speed = 1;
  let hintT = 0;
  let lastTick = 0;
  let tier: QualityTier = 'L1';

  function emit(type: any, extra?: any): void {
    onEvent({ type, ...(extra || {}) });
  }

  function build(): Timeline {
    const tl = new Timeline();
    tl.add({
      name: 'burst',
      start: 0,
      dur: SINGLE.burst,
      onEnter: () => {
        emit('phase', { name: 'burst', durationMs: SINGLE.burst });
        emit('opened');
        particles.spawnBurst(pack.x + pack.w / 2, pack.y + pack.h * 0.3, 32, style.spark, 240);
      },
    });
    tl.add({
      name: 'rise',
      start: SINGLE.riseStart,
      dur: SINGLE.riseEnd - SINGLE.riseStart,
      onEnter: () => emit('phase', { name: 'rise', durationMs: 480 }),
    });
    tl.add({
      name: 'flip',
      start: SINGLE.flipStart,
      dur: SINGLE.flipEnd - SINGLE.flipStart,
      onEnter: () => emit('phase', { name: 'flip', durationMs: 360 }),
    });
    tl.add({
      name: 'impact',
      start: 840,
      dur: 0,
      onEnter: () => {
        emit('phase', { name: 'impact', durationMs: 0 });
        emit('impact');
      },
    });
    tl.add({
      name: 'land',
      start: SINGLE.flipEnd,
      dur: SINGLE.landEnd - SINGLE.flipEnd,
      onEnter: () => emit('phase', { name: 'land', durationMs: 160 }),
    });
    tl.add({
      name: 'hold',
      start: SINGLE.landEnd,
      dur: SINGLE.holdEnd - SINGLE.landEnd,
      onEnter: () => {
        emit('phase', { name: 'hold', durationMs: 440 });
        emit('revealed');
      },
    });
    tl.add({
      name: 'end',
      start: SINGLE.holdEnd,
      dur: SINGLE.total - SINGLE.holdEnd,
      onEnter: () => emit('phase', { name: 'end', durationMs: 110 }),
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
    timeline.speed = speed;
    emit('committed', { progress: 1 });
  }

  function drawIdle(): void {
    drawPack(ctx, pack, packW * 0.08, {
      gap: gesture.progress * 0.6,
      sealGlow: 0.5 + 0.5 * Math.sin(hintT / 420),
      label: card.level,
    });
    drawTrail(ctx, gesture.trail, '#FDE68A');

    // 提示彗星：沿封口线来回
    const loop = 1600;
    const phase = (hintT % loop) / loop;
    const p = phase < 0.56 ? phase / 0.56 : 1;
    const x = pack.x + packW * 0.1 + packW * 0.8 * p;
    const y = pack.y + packH * 0.3;
    drawGlow(ctx, x, y, packW * 0.16, '#FDE68A', 0.55 * (1 - Math.max(0, phase - 0.56) / 0.44));
    ctx.save();
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = '#FFFBEB';
    ctx.beginPath();
    ctx.arc(x, y, Math.max(2, packW * 0.012), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawLid(alpha: number, dx: number, dy: number, rot: number): void {
    if (alpha <= 0.02) return;
    const lidH = pack.h * 0.26;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(pack.x + pack.w / 2 + dx, pack.y + lidH / 2 + dy);
    ctx.rotate(rot);
    const r: Rect = { x: -pack.w / 2, y: -lidH / 2, w: pack.w, h: lidH };
    const grad = ctx.createLinearGradient(r.x, r.y, r.x + r.w, r.y + r.h);
    grad.addColorStop(0, '#4C1D95');
    grad.addColorStop(1, '#312E81');
    fillRound(ctx, r, packW * 0.08, grad);
    ctx.strokeStyle = hexToRgba('#FDE68A', 0.8);
    ctx.lineWidth = Math.max(1.5, packW * 0.012);
    ctx.beginPath();
    ctx.moveTo(r.x + r.w * 0.06, r.y + r.h * 0.86);
    ctx.lineTo(r.x + r.w * 0.94, r.y + r.h * 0.86);
    ctx.stroke();
    ctx.restore();
  }

  function drawCard(rect: Rect, flip: number, alpha: number, glow: number, sheen: number): void {
    if (alpha <= 0.01) return;
    const fs = flipState(flip);
    const cx = rect.x + rect.w / 2;
    const cy = rect.y + rect.h / 2;

    // 光效画在卡牌下层，避免把卡面洗白
    if (glow > 0) {
      drawGlow(ctx, cx, cy, rect.w * 1.15, style.main, style.bloom * glow);
      drawGlow(ctx, cx, cy, rect.w * 1.6, style.alt, style.halo * glow);
    }

    ctx.save();
    ctx.globalAlpha = alpha * fs.shade;
    if (tier === 'L0' && flip > 0.001 && flip < 0.999) {
      drawStripedFace(ctx, rect, rect.w * 0.08, flip, 24, (c, r) => {
        if (fs.side === 'back') drawCardBack(c, r, rect.w * 0.08);
        else drawCardFront(c, r, rect.w * 0.08, card, style);
      });
    } else {
      ctx.translate(cx, cy);
      ctx.scale(tier === 'L2' ? 1 : fs.scaleX, 1);
      ctx.translate(-cx, -cy);
      if (flip <= 0.001 || fs.side === 'back') drawCardBack(ctx, rect, rect.w * 0.08);
      else drawCardFront(ctx, rect, rect.w * 0.08, card, style);
    }
    ctx.restore();

    if (fs.stripe > 0) {
      ctx.save();
      roundRect(ctx, rect, rect.w * 0.08);
      ctx.clip();
      ctx.fillStyle = `rgba(15,15,40,${fs.stripe})`;
      ctx.fillRect(rect.x + rect.w * 0.46, rect.y, rect.w * 0.08, rect.h);
      ctx.restore();
    }

    if (glow > 0 && sheen > 0) drawSheen(ctx, rect, rect.w * 0.08, sheen, '#FFFFFF');
  }

  function drawCommitted(): void {
    const t = timeline.t;
    const st = singleStateAt(t);
    const style2 = style;

    // 卡牌升起过程中的位置/尺寸插值
    const startCx = pack.x + pack.w / 2;
    const startCy = pack.y + pack.h * 0.46;
    const rise = clamp01(st.cardRise);
    const cx = lerp(startCx, rest.x + rest.w / 2, rise);
    const cy = lerp(startCy, rest.y + rest.h / 2, rise);
    const scale = lerp(0.86, 1, rise);
    const r: Rect = {
      x: cx - (rest.w * scale) / 2,
      y: cy - (rest.h * scale * st.cardSquash) / 2,
      w: rest.w * scale,
      h: rest.h * scale * st.cardSquash,
    };

    if (st.packAlpha > 0.02) {
      ctx.save();
      ctx.globalAlpha = st.packAlpha;
      drawPack(ctx, pack, packW * 0.08, { gap: st.gap, sealGlow: 1, label: card.level });
      ctx.restore();
      drawLid(st.lidAlpha, st.lidX * pack.w, st.lidY * pack.h, st.lidRot);
    }

    drawCard(r, st.cardFlip, 1, st.glow, st.sheen);
    particles.draw(ctx);

    // 落位冲击环
    if (t > SINGLE.flipEnd && t < SINGLE.flipEnd + 220) {
      const p = (t - SINGLE.flipEnd) / 220;
      ctx.save();
      ctx.globalAlpha = (1 - p) * 0.6;
      ctx.strokeStyle = style2.spark;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, r.w * (0.5 + p * 0.5), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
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
    },
    draw(context: any, quality: QualityTier) {
      tier = quality;
      const target = committed ? 'committed' : 'idle';
      if (target === 'idle') drawIdle();
      else drawCommitted();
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
      if (gesture.progress - lastTick >= 0.08) {
        lastTick = gesture.progress;
        emit('tick', { progress: gesture.progress });
      }
      if (done) {
        commit();
        emit('tick', { progress: 1 });
      }
    },
    touchEnd() {
      if (!enabled || committed) return;
      if (gesture.canCommit()) commit();
      else {
        gesture.reset();
        lastTick = 0;
        emit('retracted');
      }
    },
    autoSlice() {
      commit();
    },
    skipToEnd() {
      if (!committed) commit();
      timeline.skipToEnd();
      if (!finished) {
        finished = true;
        emit('done');
      }
    },
    advance() {
      scene.skipToEnd();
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
      lastTick = 0;
      hintT = 0;
      gesture.reset();
      particles.clear();
    },
    destroy() {
      particles.clear();
    },
    onQualityChange() {
      // 画质变化只影响绘制分支，无需重建
    },
    get finished() {
      return finished;
    },
  };

  return scene;
}
