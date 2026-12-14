/* Deterministic, closed-form particle systems (scrubbable: position is a function of t). */
window.FX = (function () {
  const rnd = U.mulberry32(90210);
  const confetti = [];
  const sparks = [];
  const dust = [];
  const ribbons = [];
  const motes = [];

  for (let i = 0; i < 220; i++) {
    const a = -Math.PI / 2 + (rnd() - 0.5) * 2.5;
    const sp = 560 + rnd() * 1150;
    confetti.push({
      x: 0, y: 0,
      vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
      w: 6 + rnd() * 7, h: 13 + rnd() * 9,
      rot: rnd() * Math.PI * 2, vr: (rnd() - 0.5) * 14,
      col: PAL.confetti[(rnd() * PAL.confetti.length) | 0],
      ph: rnd() * Math.PI * 2, wf: 3 + rnd() * 5,
      delay: rnd() * 0.18,
    });
  }
  for (let i = 0; i < 46; i++) {
    const a = -Math.PI / 2 + (rnd() - 0.5) * 2.2;
    const sp = 500 + rnd() * 1300;
    sparks.push({
      vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
      r: 3 + rnd() * 7, rot: rnd() * 6,
      vr: (rnd() - 0.5) * 9, delay: rnd() * 0.16,
      col: rnd() > 0.45 ? '#ffffff' : '#ffe6a8',
    });
  }
  for (let i = 0; i < 34; i++) {
    dust.push({
      x: 60 + rnd() * 960, y: 300 + rnd() * 1300,
      r: 1 + rnd() * 2.4, ph: rnd() * 6.28, sp: 0.15 + rnd() * 0.4,
      amp: 12 + rnd() * 34, col: rnd() > 0.5 ? 'rgba(255,255,255,.75)' : 'rgba(255,225,170,.8)',
    });
  }
  for (let i = 0; i < 10; i++) {
    ribbons.push({
      ang: -Math.PI / 2 + (i - 4.5) * 0.17 + (rnd() - 0.5) * 0.09,
      len: 380 + rnd() * 210, bend: (rnd() - 0.5) * 240,
      col: PAL.rainbow[i % PAL.rainbow.length],
      w: 26 + rnd() * 11, delay: rnd() * 0.08,
      ph: rnd() * 6,
    });
  }
  for (let i = 0; i < 26; i++) {
    motes.push({
      x: 160 + rnd() * 760, y: 560 + rnd() * 900,
      r: 1.5 + rnd() * 3.2, ph: rnd() * 6.28, sp: 0.3 + rnd() * 0.7,
      col: rnd() > 0.4 ? 'rgba(255,236,190,.9)' : 'rgba(255,255,255,.9)',
    });
  }

  function drawConfetti(ctx, t, t0, ox, oy, gravity) {
    if (t < t0) return;
    gravity = gravity || 1250;
    ctx.save();
    for (const p of confetti) {
      const tau = t - t0 - p.delay;
      if (tau <= 0) continue;
      const k = 1.35;
      const f = (1 - Math.exp(-k * tau)) / k;
      const x = ox + p.vx * f;
      const y = oy + p.vy * f + 0.5 * gravity * tau * tau;
      if (y > 2050) continue;
      const alpha = tau < 0.1 ? tau / 0.1 : tau > 2.9 ? U.clamp(1 - (tau - 2.9) / 0.9, 0, 1) : 1;
      if (alpha <= 0.01) continue;
      const fl = 0.35 + 0.65 * Math.abs(Math.sin(tau * p.wf + p.ph));
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(p.rot + p.vr * tau);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.col;
      ctx.fillRect(-p.w / 2, (-p.h / 2) * fl, p.w, p.h * fl);
      ctx.restore();
    }
    ctx.restore();
  }

  function drawSparks(ctx, t, t0, ox, oy, gravity) {
    if (t < t0) return;
    gravity = gravity || 900;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const p of sparks) {
      const tau = t - t0 - p.delay;
      if (tau <= 0) continue;
      const k = 1.6;
      const f = (1 - Math.exp(-k * tau)) / k;
      const x = ox + p.vx * f;
      const y = oy + p.vy * f + 0.5 * gravity * tau * tau;
      const alpha = U.clamp(1 - tau / 2.2, 0, 1);
      if (alpha <= 0.01) continue;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.col;
      U.star4(ctx, x, y, p.r * (1 + Math.sin(tau * 8 + p.rot) * 0.15), 0.18, p.rot + p.vr * tau);
      ctx.fill();
    }
    ctx.restore();
  }

  function ribbonPath(ctx, x0, y0, ang, len, bend, prog) {
    const ex = x0 + Math.cos(ang) * len;
    const ey = y0 + Math.sin(ang) * len;
    const mx = x0 + Math.cos(ang) * len * 0.5 - Math.sin(ang) * bend;
    const my = y0 + Math.sin(ang) * len * 0.5 + Math.cos(ang) * bend;
    const N = 26;
    const pts = [];
    for (let i = 0; i <= N; i++) {
      const u = (i / N) * prog;
      const iu = 1 - u;
      pts.push([
        iu * iu * x0 + 2 * iu * u * mx + u * u * ex,
        iu * iu * y0 + 2 * iu * u * my + u * u * ey,
        u,
      ]);
    }
    return pts;
  }

  function drawRibbons(ctx, t, t0, ox, oy) {
    if (t < t0) return;
    ctx.save();
    for (const r of ribbons) {
      const tau = t - t0 - r.delay;
      if (tau <= 0) continue;
      const grow = U.easeOutExpo(U.inv(0, 0.55, tau));
      const fade = U.clamp(1 - U.inv(1.15, 1.7, tau), 0, 1);
      if (fade <= 0.01) continue;
      const wob = Math.sin(tau * 2.2 + r.ph) * 0.06;
      const ang = r.ang + wob;
      const pts = ribbonPath(ctx, ox, oy, ang, r.len, r.bend, grow);
      if (pts.length < 2) continue;

      ctx.globalAlpha = fade;
      // outer ribbon body
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const [x, y, u] = pts[i];
        const w = (r.w * (1 - u * 0.32) * (0.42 + 0.58 * Math.abs(Math.cos(u * 9 + r.ph)))) / 2;
        const dx = i < pts.length - 1 ? pts[i + 1][0] - x : x - pts[i - 1][0];
        const dy = i < pts.length - 1 ? pts[i + 1][1] - y : y - pts[i - 1][1];
        const l = Math.hypot(dx, dy) || 1;
        const nx = -dy / l, ny = dx / l;
        if (i === 0) ctx.moveTo(x + nx * w, y + ny * w);
        else ctx.lineTo(x + nx * w, y + ny * w);
      }
      for (let i = pts.length - 1; i >= 0; i--) {
        const [x, y, u] = pts[i];
        const w = (r.w * (1 - u * 0.32) * (0.42 + 0.58 * Math.abs(Math.cos(u * 9 + r.ph)))) / 2;
        const dx = i < pts.length - 1 ? pts[i + 1][0] - x : x - pts[i - 1][0];
        const dy = i < pts.length - 1 ? pts[i + 1][1] - y : y - pts[i - 1][1];
        const l = Math.hypot(dx, dy) || 1;
        const nx = -dy / l, ny = dx / l;
        ctx.lineTo(x - nx * w, y - ny * w);
      }
      ctx.closePath();
      ctx.fillStyle = r.col;
      ctx.fill();

      // specular core
      ctx.globalAlpha = fade * 0.4;
      ctx.strokeStyle = 'rgba(255,255,255,.9)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const [x, y] = pts[i];
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawDust(ctx, t, alpha) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const d of dust) {
      const x = d.x + Math.sin(t * d.sp + d.ph) * d.amp;
      const y = d.y - ((t * 26 * d.sp) % 420);
      const a = alpha * (0.35 + 0.65 * Math.pow(Math.abs(Math.sin(t * d.sp * 1.7 + d.ph)), 2));
      ctx.globalAlpha = a;
      ctx.fillStyle = d.col;
      ctx.beginPath();
      ctx.arc(x, y, d.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawMotes(ctx, t, alpha, cx, cy) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const m of motes) {
      const x = m.x + Math.sin(t * m.sp + m.ph) * 30;
      const y = m.y + Math.cos(t * m.sp * 0.8 + m.ph) * 22;
      const tw = 0.4 + 0.6 * Math.pow(Math.abs(Math.sin(t * m.sp * 2.4 + m.ph)), 3);
      ctx.globalAlpha = alpha * tw;
      ctx.fillStyle = m.col;
      U.star4(ctx, x, y, m.r * 1.6, 0.2, m.ph);
      ctx.fill();
    }
    ctx.restore();
  }

  return { drawConfetti, drawSparks, drawRibbons, drawDust, drawMotes };
})();
