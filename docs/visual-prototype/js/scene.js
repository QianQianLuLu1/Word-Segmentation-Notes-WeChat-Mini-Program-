/* Scene renderer: deterministic draw(t). All art is procedural. */
window.Scene = (function () {
  const W = 1080, H = 1920;
  const C = PAL, L = LAYOUT;

  const T = {
    packIn: [0.0, 0.62],
    tear: [1.00, 1.40],
    peel: [1.34, 1.74],
    burst: 1.72,
    rise: [1.82, 3.0],
    fan: [3.0, 4.55],
    tighten: [4.55, 5.02],
    flip0: 5.02,
    flipStagger: 0.20,
    flipDur: 0.66,
    hero: [6.50, 7.05],
    freeze: 7.05,
    end: [10.86, 12.4],
    dur: 12.4,
  };

  const SLOT_ORDER = [0, 4, 1, 3, 2];      // draw order
  const FLIP_ORDER = { 0: 0, 4: 1, 1: 2, 3: 3, 2: 4 };
  const FAN_ORDER = [2, 1, 0, 3, 4];       // slot index -> PAL.cards index? (we map below)
  // visual slot 0..4, hero at slot 2. card index mapping:
  const CARD_AT_SLOT = [2, 1, 0, 3, 4];    // harbor, gravity, serendipity(hero), mosaic, ember

  let bg, bgEnd, pack, seal, cardArt, glowWhite, glowGold, glowBlue, packShadow, vignette, grain;

  function buildPack() {
    const pw = 520, ph = 794, S = 2;
    const c = U.canvas(pw * S, ph * S);
    const g = c.getContext('2d');
    g.scale(S, S);
    g.save();
    U.rr(g, 0, 0, pw, ph, 8);
    g.clip();

    const base = g.createLinearGradient(40, 0, pw - 30, ph);
    base.addColorStop(0, '#3d51f6');
    base.addColorStop(0.28, '#2a41ee');
    base.addColorStop(0.62, '#2034dc');
    base.addColorStop(1, '#1826b6');
    g.fillStyle = base;
    g.fillRect(0, 0, pw, ph);

    // vertical foil sheen
    const sh = g.createLinearGradient(0, 0, pw, 0);
    sh.addColorStop(0, 'rgba(0,0,20,.20)');
    sh.addColorStop(0.12, 'rgba(255,255,255,.10)');
    sh.addColorStop(0.3, 'rgba(0,0,0,.06)');
    sh.addColorStop(0.48, 'rgba(255,255,255,.16)');
    sh.addColorStop(0.6, 'rgba(255,255,255,.03)');
    sh.addColorStop(0.82, 'rgba(0,0,30,.14)');
    sh.addColorStop(1, 'rgba(255,255,255,.08)');
    g.fillStyle = sh;
    g.fillRect(0, 0, pw, ph);

    // top crimp
    const crimp = g.createLinearGradient(0, 0, 0, 84);
    crimp.addColorStop(0, '#5a6cff');
    crimp.addColorStop(0.55, '#3a4ef4');
    crimp.addColorStop(1, '#2a3de0');
    g.fillStyle = crimp;
    g.fillRect(0, 0, pw, 84);
    for (let x = 0; x < pw; x += 7) {
      g.fillStyle = 'rgba(255,255,255,' + (x % 14 === 0 ? 0.13 : 0.06) + ')';
      g.fillRect(x, 6, 3, 72);
    }
    g.fillStyle = 'rgba(0,0,40,.28)';
    g.fillRect(0, 82, pw, 6);

    // wordmark
    g.fillStyle = '#ffffff';
    g.font = '700 34px "Noto Sans SC","Noto Sans CJK SC",sans-serif';
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    U.spacedText(g, 'WORD', 42, 142, 2.5);
    g.fillStyle = 'rgba(255,255,255,.55)';
    g.font = '500 11px "Noto Sans SC","Noto Sans CJK SC",sans-serif';
    U.spacedText(g, 'FREQUENCY SELECTED', 44, 162, 1.6);

    // star
    g.save();
    g.translate(pw * 0.5, 397);
    g.rotate(-0.03);
    const halo = g.createRadialGradient(0, 0, 20, 0, 0, 285);
    halo.addColorStop(0, 'rgba(255,255,255,.16)');
    halo.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = halo;
    g.fillRect(-300, -300, 600, 600);
    const sg = g.createLinearGradient(-110, -110, 110, 110);
    sg.addColorStop(0, '#ffffff');
    sg.addColorStop(0.35, '#eef2ff');
    sg.addColorStop(0.62, '#b9c7ff');
    sg.addColorStop(1, '#7f92ee');
    g.fillStyle = sg;
    g.shadowColor = 'rgba(255,255,255,.35)';
    g.shadowBlur = 30;
    U.star4(g, 0, 0, 124, 0.30, 0);
    g.fill();
    g.shadowBlur = 0;
    g.strokeStyle = 'rgba(255,255,255,.65)';
    g.lineWidth = 1.4;
    g.stroke();
    // inner diamond cut (original motif)
    g.globalAlpha = 0.45;
    U.star4(g, 0, 0, 24, 0.44, Math.PI / 4);
    g.fillStyle = '#6f84f0';
    g.fill();
    g.globalAlpha = 1;
    // sparkle specks
    const rnd = U.mulberry32(44);
    for (let i = 0; i < 38; i++) {
      const a = rnd() * Math.PI * 2, r = rnd() * 110;
      g.fillStyle = 'rgba(255,255,255,' + (0.25 + rnd() * 0.5) + ')';
      g.beginPath();
      g.arc(Math.cos(a) * r, Math.sin(a) * r, 0.5 + rnd() * 1.4, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();

    // bottom meta
    g.textAlign = 'center';
    g.fillStyle = 'rgba(255,255,255,.88)';
    g.font = '500 13px "Noto Sans SC","Noto Sans CJK SC",sans-serif';
    U.spacedText(g, 'CET4 × OpenSubtitles 2010', pw / 2 - U.measureSpaced(g, 'CET4 × OpenSubtitles 2010', 1.2) / 2, 700, 1.2);
    g.fillStyle = 'rgba(255,255,255,.45)';
    g.font = '400 9px "Noto Sans SC","Noto Sans CJK SC",sans-serif';
    g.fillText('frequency weighted', pw / 2, 722);

    // edge shading
    const eg = g.createLinearGradient(0, 0, 0, ph);
    eg.addColorStop(0, 'rgba(255,255,255,.10)');
    eg.addColorStop(0.12, 'rgba(0,0,0,0)');
    eg.addColorStop(0.9, 'rgba(0,0,0,0)');
    eg.addColorStop(1, 'rgba(0,0,30,.30)');
    g.fillStyle = eg;
    g.fillRect(0, 0, pw, ph);

    // noise
    g.globalAlpha = 0.06;
    g.globalCompositeOperation = 'overlay';
    g.fillStyle = U.noisePattern(g, 128, 0.5, 5);
    g.fillRect(0, 0, pw, ph);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;

    g.restore();

    U.rr(g, 0.8, 0.8, pw - 1.6, ph - 1.6, 7.5);
    g.strokeStyle = 'rgba(255,255,255,.30)';
    g.lineWidth = 1.2;
    g.stroke();
    return c;
  }

  function buildSeal() {
    // top strip used as the peeled flap: pack texture + jagged lower edge
    const pw = 520, sh = 96, S = 2;
    const c = U.canvas(pw * S, sh * S);
    const g = c.getContext('2d');
    g.scale(S, S);
    const base = g.createLinearGradient(0, 0, 0, sh);
    base.addColorStop(0, '#6072ff');
    base.addColorStop(0.45, '#3a4ef4');
    base.addColorStop(1, '#2b3ee2');
    g.fillStyle = base;
    g.fillRect(0, 0, pw, 86);
    for (let x = 0; x < pw; x += 7) {
      g.fillStyle = 'rgba(255,255,255,' + (x % 14 === 0 ? 0.14 : 0.05) + ')';
      g.fillRect(x, 4, 3, 74);
    }
    // jag edge
    const rnd = U.mulberry32(991);
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(pw, 0);
    g.lineTo(pw, 84);
    for (let x = pw; x >= 0; x -= 8) {
      g.lineTo(x, 84 + (rnd() - 0.5) * 9);
    }
    g.closePath();
    g.globalCompositeOperation = 'destination-in';
    g.fillStyle = '#ffffff';
    g.fill();
    g.globalCompositeOperation = 'source-over';
    // white inner liner
    g.strokeStyle = 'rgba(240,244,255,.85)';
    g.lineWidth = 3;
    g.beginPath();
    const rnd2 = U.mulberry32(991);
    g.moveTo(0, 84);
    for (let x = 0; x <= pw; x += 8) {
      g.lineTo(x, 84 + (rnd2() - 0.5) * 9);
    }
    g.stroke();
    return c;
  }

  function buildBg() {
    const c = U.canvas(W, H);
    const g = c.getContext('2d');

    const base = g.createLinearGradient(0, 0, W * 0.25, H);
    base.addColorStop(0, '#cde8fb');
    base.addColorStop(0.34, '#eef2f4');
    base.addColorStop(0.58, '#f8f0ea');
    base.addColorStop(0.82, '#fbd9e6');
    base.addColorStop(1, '#f9d0e0');
    g.fillStyle = base;
    g.fillRect(0, 0, W, H);

    // colour blooms
    const bloom = (x, y, r, col) => {
      const rg = g.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, col);
      rg.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = rg;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    };
    bloom(940, 260, 620, 'rgba(186,224,250,.55)');
    bloom(1080, 1180, 760, 'rgba(255,196,220,.50)');
    bloom(60, 1500, 700, 'rgba(255,236,198,.55)');
    bloom(140, 420, 520, 'rgba(205,232,250,.45)');

    // dot grid
    g.fillStyle = 'rgba(58,70,105,.055)';
    for (let y = 12; y < H; y += 24) {
      for (let x = 12; x < W; x += 24) {
        g.beginPath();
        g.arc(x, y, 1.5, 0, Math.PI * 2);
        g.fill();
      }
    }

    // bokeh
    const rnd = U.mulberry32(777);
    for (let i = 0; i < 16; i++) {
      const x = rnd() * W, y = rnd() * H, r = 40 + rnd() * 150;
      const rg = g.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, 'rgba(255,255,255,.16)');
      rg.addColorStop(0.6, 'rgba(255,255,255,.05)');
      rg.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = rg;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }

    // vignette
    const vg = g.createRadialGradient(W / 2, H * 0.46, 400, W / 2, H * 0.46, 1150);
    vg.addColorStop(0, 'rgba(255,255,255,0)');
    vg.addColorStop(1, 'rgba(120,110,140,.10)');
    g.fillStyle = vg;
    g.fillRect(0, 0, W, H);

    // grain
    g.globalAlpha = 0.035;
    g.globalCompositeOperation = 'overlay';
    g.fillStyle = U.noisePattern(g, 128, 0.5, 3);
    g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    return c;
  }

  function buildEndBg() {
    const c = U.canvas(W, H);
    const g = c.getContext('2d');
    const base = g.createRadialGradient(W * 0.5, H * 0.36, 60, W * 0.5, H * 0.45, 1200);
    base.addColorStop(0, '#3049ff');
    base.addColorStop(0.42, '#223ee9');
    base.addColorStop(1, '#141d86');
    g.fillStyle = base;
    g.fillRect(0, 0, W, H);

    g.fillStyle = 'rgba(255,255,255,.10)';
    for (let y = 14; y < H; y += 26) {
      for (let x = 14; x < W; x += 26) {
        g.beginPath();
        g.arc(x, y, 1.2, 0, Math.PI * 2);
        g.fill();
      }
    }
    const rnd = U.mulberry32(313);
    for (let i = 0; i < 90; i++) {
      g.fillStyle = 'rgba(255,255,255,' + (0.04 + rnd() * 0.12) + ')';
      g.beginPath();
      g.arc(rnd() * W, rnd() * H, 0.6 + rnd() * 1.6, 0, Math.PI * 2);
      g.fill();
    }
    return c;
  }

  function buildVignette() {
    const c = U.canvas(W, H);
    const g = c.getContext('2d');
    const vg = g.createRadialGradient(W / 2, H / 2, 420, W / 2, H / 2, 1180);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(60,40,80,.13)');
    g.fillStyle = vg;
    g.fillRect(0, 0, W, H);
    return c;
  }

  function init() {
    bg = buildBg();
    bgEnd = buildEndBg();
    pack = buildPack();
    seal = buildSeal();
    cardArt = Cards.build();
    glowWhite = U.radialSprite(512, [[0, 'rgba(255,255,255,.95)'], [0.25, 'rgba(255,255,255,.55)'], [0.6, 'rgba(255,255,255,.12)'], [1, 'rgba(255,255,255,0)']]);
    glowGold = U.radialSprite(512, [[0, 'rgba(255,232,170,.85)'], [0.35, 'rgba(255,206,110,.34)'], [0.7, 'rgba(255,190,90,.08)'], [1, 'rgba(255,190,90,0)']]);
    glowBlue = U.radialSprite(512, [[0, 'rgba(150,180,255,.7)'], [0.4, 'rgba(90,130,255,.22)'], [1, 'rgba(90,130,255,0)']]);
    packShadow = U.radialSprite(256, [[0, 'rgba(44,32,66,.4)'], [0.5, 'rgba(44,32,66,.15)'], [1, 'rgba(44,32,66,0)']]);
    vignette = buildVignette();
  }

  /* ---------- layout helpers ---------- */
  function fanSlot(i, t) {
    const dx = (i - 2) * 160;
    const dy = Math.abs(i - 2) * 18;
    const rot = (i - 2) * 0.088;
    const float = Math.sin(t * 1.6 + i * 1.1) * 5;
    return { x: L.cx + dx, y: L.fanY + dy + float, rot, scale: 1 };
  }

  function cardState(i, t) {
    const launch = 1.80 + i * 0.055;
    const fan = fanSlot(i, t);
    let x, y, rot, scale, alpha = 1;

    if (t < launch) return null;

    const apex = {
      x: L.cx + (i - 2) * 178,
      y: 505 - Math.abs(i - 2) * 26,
      rot: (i - 2) * 0.24,
      scale: 0.84,
    };
    const start = { x: L.cx + (i - 2) * 24, y: 782, rot: (i - 2) * 0.05, scale: 0.28 };

    if (t < 2.62) {
      const p = U.easeOutCubic(U.inv(launch, 2.62, t));
      x = U.lerp(start.x, apex.x, p);
      y = U.lerp(start.y, apex.y, p);
      rot = U.lerp(start.rot, apex.rot, p);
      scale = U.lerp(start.scale, apex.scale, p);
    } else if (t < 3.72) {
      const p = U.easeInOutCubic(U.inv(2.62, 3.72, t));
      x = U.lerp(apex.x, fan.x, p);
      y = U.lerp(apex.y, fan.y, p);
      rot = U.lerp(apex.rot, fan.rot, p);
      scale = U.lerp(apex.scale, 1, p);
    } else {
      x = fan.x; y = fan.y; rot = fan.rot; scale = 1;
    }

    // tighten before flip
    if (t > 4.55) {
      const p = U.easeInOutCubic(U.inv(4.55, 5.02, t));
      const tx = L.cx + (i - 2) * 146;
      const ty = L.fanY + Math.abs(i - 2) * 10 + 20;
      x = U.lerp(x, tx, p);
      y = U.lerp(y, ty, p);
      rot = U.lerp(rot, (i - 2) * 0.05, p);
    }

    // hero push
    if (t > T.hero[0]) {
      const p = U.easeInOutCubic(U.inv(T.hero[0], T.hero[1], t));
      if (i === 2) {
        scale = U.lerp(1, 1.95, p);
        x = U.lerp(x, L.cx, p);
        y = U.lerp(y, L.heroY, p);
        rot = U.lerp(rot, 0, p);
      } else {
        const dir = i < 2 ? -1 : 1;
        x = U.lerp(x, L.cx + dir * (420 + Math.abs(i - 2) * 60), p);
        y = U.lerp(y, L.fanY + 120 + Math.abs(i - 2) * 40, p);
        rot = U.lerp(rot, dir * 0.22, p);
        scale = U.lerp(1, 0.86, p);
        alpha = U.lerp(1, 0.26, p);
      }
    }
    if (i === 2 && t > T.hero[1]) {
      const b = t - T.hero[1];
      scale *= 1 + 0.007 * Math.sin(b * 1.5);
      y += Math.sin(b * 1.15) * 5;
    }
    return { x, y, rot, scale, alpha };
  }

  function drawCardShadow(ctx, x, y, w, h, scale, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.drawImage(packShadow, x - (w * 1.1 * scale) / 2, y + h * scale * 0.46, w * 1.1 * scale, h * 0.3 * scale);
    ctx.restore();
  }

  function drawCard3D(ctx, front, back, st, angle, alpha) {
    const w = L.cardW, h = L.cardH;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const D = 1450;
    const N = 26;
    const src = cos >= 0 ? front : back;
    const sw = src.width / N;
    const baseAlpha = ctx.globalAlpha;
    ctx.save();
    ctx.globalAlpha = baseAlpha * alpha;
    ctx.translate(st.x, st.y);
    ctx.rotate(st.rot);
    ctx.scale(st.scale, st.scale);

    const stripW = w / N;
    for (let k = 0; k < N; k++) {
      const u = (k + 0.5) / N - 0.5;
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
      ctx.globalAlpha = baseAlpha * alpha * shade;
      ctx.fillStyle = '#0a0a1a';
      const cw = w * Math.abs(cos);
      ctx.fillRect(-cw / 2, -h / 2, cw, h);
    }
    if (Math.abs(cos) < 0.16) {
      ctx.globalAlpha = baseAlpha * alpha * (1 - Math.abs(cos) / 0.16) * 0.9;
      ctx.strokeStyle = '#dfe6ff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -h / 2 + 2);
      ctx.lineTo(0, h / 2 - 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawPack(ctx, t) {
    const inP = U.easeOutBack(U.inv(T.packIn[0], T.packIn[1], t));
    if (t < 0 || t > 3.35) return;
    let alpha = 1;
    let y = L.packY + (1 - inP) * 180;
    let sc = 0.94 + 0.06 * inP;
    if (t > 2.5) {
      const p = U.inv(2.5, 3.2, t);
      alpha = 1 - p;
      y = L.packY + p * 90;
      sc = 1 - p * 0.12;
    }
    if (t < 0.04) alpha = t / 0.04;

    const pw = L.packW, ph = L.packH;
    const x = L.cx, top = y - ph / 2;

    // shadow
    ctx.save();
    ctx.globalAlpha = 0.5 * alpha;
    ctx.drawImage(packShadow, x - 300, y + ph * 0.46, 600, 200);
    ctx.restore();

    // tear state
    let tearP = 0, peelP = 0;
    if (t >= T.tear[0]) tearP = U.easeInOutCubic(U.inv(T.tear[0], T.tear[1], t));
    if (t >= T.peel[0]) peelP = U.easeOutCubic(U.inv(T.peel[0], T.peel[1], t));

    const tearY = 78;
    const rnd = U.mulberry32(4242);
    const jag = [];
    for (let i = 0; i <= 64; i++) jag.push((rnd() - 0.5) * 10);

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    ctx.scale(sc, sc);
    ctx.rotate(-0.012);

    const left = -pw / 2, topL = -ph / 2;
    // body clipped below the jagged tear line
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(left, topL + tearY);
    for (let i = 0; i <= 64; i++) {
      const xx = left + (i / 64) * pw;
      ctx.lineTo(xx, topL + tearY + jag[i]);
    }
    ctx.lineTo(left + pw, topL + ph);
    ctx.lineTo(left, topL + ph);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(pack, left, topL, pw, ph);
    // torn white liner — only along the opened section
    ctx.strokeStyle = 'rgba(246,248,255,.9)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    const i0 = Math.floor((1 - tearP) * 64);
    for (let i = i0; i <= 64; i++) {
      const xx = left + (i / 64) * pw;
      if (i === i0) ctx.moveTo(xx, topL + tearY + jag[i]);
      else ctx.lineTo(xx, topL + tearY + jag[i]);
    }
    ctx.stroke();
    ctx.restore();

    // unpeeled seal above the line (fades as the tear progresses)
    if (tearP < 1) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(left, topL);
      ctx.lineTo(left + pw * (1 - tearP), topL);
      ctx.lineTo(left + pw * (1 - tearP), topL + tearY + 8);
      ctx.lineTo(left, topL + tearY + 8);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(pack, left, topL, pw, ph);
      ctx.restore();
    }

    // peeled flap: curls up while the tear travels, then flies away
    if (tearP > 0.02 && peelP < 1) {
      const fp = Math.max(peelP, tearP * 0.45);
      const cutX = left + pw * (1 - tearP);
      const fw = pw * tearP;
      ctx.save();
      ctx.globalAlpha = alpha * (1 - fp * 0.8);
      ctx.translate(cutX, topL + tearY);
      ctx.rotate(-fp * 0.85);
      ctx.translate(0, -fp * 24);
      ctx.shadowColor = 'rgba(30,30,90,.3)';
      ctx.shadowBlur = 16;
      ctx.shadowOffsetY = 6;
      ctx.drawImage(seal, 0, 0, seal.width, seal.height, 0, -76, fw * 0.99, 76);
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      ctx.fillStyle = 'rgba(250,251,255,.9)';
      ctx.fillRect(0, -7, fw * 0.99, 6);
      ctx.strokeStyle = 'rgba(255,255,255,.45)';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(0, -76, fw * 0.99, 76);
      ctx.restore();
    }

    // rim light
    ctx.strokeStyle = 'rgba(255,255,255,.18)';
    ctx.lineWidth = 1.6;
    U.rr(ctx, left + 1, topL + 1, pw - 2, ph - 2, 8);
    ctx.stroke();

    ctx.restore();

    // tear sparks
    if (tearP > 0 && t < 2.1) {
      const n = 16;
      for (let i = 0; i < n; i++) {
        const ph = i * 2.399;
        const sp = 40 + ((i * 37) % 90);
        const tau = Math.max(0, t - (T.tear[0] + (i / n) * 0.36));
        const px = x + pw / 2 - tearP * pw + Math.sin(ph) * 20;
        const py = y - ph / 2 + tearY + Math.sin(tau * 7 + ph) * 6 - tau * sp * 2.2;
        const a = U.clamp(1 - tau / 0.55, 0, 1) * 0.9;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = a;
        ctx.fillStyle = i % 3 === 0 ? '#ffe6a8' : i % 3 === 1 ? '#b9d4ff' : '#ffb7d6';
        U.star4(ctx, px, py, 3 + (i % 4), 0.2, ph + tau * 3);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  /* ---------- text ---------- */
  const STAGES = [
    { n: '01', key: '划口', en: 'SEAL TEAR', t0: 0.0, t1: 1.72, title: [['按住卡包，向右', 'ink'], ['一撕', 'blue']], sub: '像拆真的卡包一样，解压' },
    { n: '02', key: '碎裂', en: 'BURST', t0: 1.72, t1: 3.05, title: [['撕开的', 'ink'], ['一瞬间', 'blue']], sub: '彩带、纸屑与卡片同时喷出' },
    { n: '03', key: '升起', en: 'RISE', t0: 3.05, t1: 4.95, title: [['一包 ', 'ink'], ['5', 'blue'], [' 张单词卡', 'ink']], sub: '每一包都是盲盒' },
    { n: '04', key: '翻转', en: 'FLIP', t0: 4.95, t1: 6.95, title: [['每一张，都是', 'ink'], ['盲盒', 'blue']], sub: '卡面由单词本身生成，张张不重样' },
    { n: '05', key: '定格', en: 'FREEZE', t0: 6.95, t1: 10.86, title: [['抽中', 'ink'], ['「传说」', 'gold'], ['的那一刻', 'ink']], sub: '按电影字幕词频加权，越常用越常见' },
  ];

  function drawRich(ctx, parts, cx, y, size, alpha) {
    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = '700 ' + size + 'px "Noto Sans SC","Noto Sans CJK SC",sans-serif';
    const track = size * 0.045;
    const gap = size * 0.1;
    const widths = parts.map(([txt]) => U.measureSpaced(ctx, txt, track));
    let total = widths.reduce((a, b) => a + b, 0) + gap * (parts.length - 1);
    let x = cx - total / 2;
    parts.forEach(([txt, col], i) => {
      if (col === 'blue') ctx.fillStyle = '#223eeb';
      else if (col === 'gold') ctx.fillStyle = '#d98a1f';
      else ctx.fillStyle = '#12121a';
      U.spacedText(ctx, txt, x, y, track);
      x += widths[i] + gap;
    });
    ctx.restore();
  }

  function drawHeadline(ctx, t) {
    let st = null, alpha = 0;
    for (const s of STAGES) {
      if (t >= s.t0 - 0.001 && t < s.t1) {
        st = s;
        const inA = U.inv(s.t0, s.t0 + 0.22, t);
        const outA = 1 - U.inv(s.t1 - 0.16, s.t1, t);
        alpha = Math.min(inA, outA);
        break;
      }
    }
    if (!st || alpha <= 0.01) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    drawRich(ctx, st.title, W / 2, 196, 62);
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(26,26,38,.56)';
    ctx.font = '400 25px "Noto Sans SC","Noto Sans CJK SC",sans-serif';
    ctx.fillText(st.sub, W / 2, 240);
    ctx.restore();
  }

  function drawHint(ctx, t) {
    if (t > 1.75) return;
    const a = Math.min(U.inv(0.42, 0.7, t), 1 - U.inv(1.5, 1.72, t));
    if (a <= 0.01) return;
    const pulse = 0.6 + 0.4 * Math.sin(t * 5.2);
    ctx.save();
    ctx.globalAlpha = a;

    // pointer ring travelling toward the seal
    const p = U.easeInOutCubic(U.inv(0.55, 1.25, t));
    const px = U.lerp(690, 763, p);
    const py = U.lerp(1150, 764, p);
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
    ctx.fillStyle = 'rgba(34,62,235,' + (0.10 + pulse * 0.12) + ')';
    ctx.beginPath();
    ctx.arc(px, py, 30, 0, Math.PI * 2);
    ctx.fill();

    // drag arrow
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
    ctx.font = '400 24px "Noto Sans SC","Noto Sans CJK SC",sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('按住卡包，向右拖动撕开', 540, 1513);
    ctx.fillStyle = 'rgba(30,30,44,.42)';
    ctx.font = '400 18px "Noto Sans SC","Noto Sans CJK SC",sans-serif';
    ctx.fillText('5 张待拆 · 正在学 0 · 已学过 0', 540, 1549);
    ctx.restore();
  }

  /* ---------- effects ---------- */
  function drawBurst(ctx, t) {
    if (t < T.burst - 0.02 || t > 3.6) return;
    // flash
    const fl = Math.max(0, 1 - U.inv(T.burst, T.burst + 0.30, t));
    if (fl > 0) {
      ctx.save();
      ctx.globalAlpha = fl * 0.9;
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(glowWhite, 540 - 420, 762 - 420, 840, 840);
      ctx.globalAlpha = fl * 0.35;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
  }

  function drawBurstFront(ctx, t) {
    if (t < T.burst - 0.02 || t > 4.8) return;
    const fade = 1 - U.inv(3.9, 4.6, t);
    ctx.save();
    ctx.globalAlpha = fade;
    FX.drawRibbons(ctx, t, T.burst, 540, 762);
    ctx.restore();
    FX.drawSparks(ctx, t, T.burst + 0.02, 540, 762);
    FX.drawConfetti(ctx, t, T.burst + 0.02, 540, 762, 1150);
  }

  function drawGoldHalo(ctx, t) {
    if (t < T.freeze) return;
    const p = U.inv(T.freeze, T.freeze + 0.9, t);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.45 * p;
    ctx.drawImage(glowGold, L.cx - 640, L.heroY - 640, 1280, 1280);
    ctx.restore();

    for (let k = 0; k < 3; k++) {
      const ph = ((t - T.freeze) / 2.2 + k / 3) % 1;
      const r = 320 + ph * 430;
      const al = (1 - ph) * 0.5 * p;
      if (al <= 0.01) continue;
      ctx.save();
      ctx.strokeStyle = 'rgba(212,158,62,' + al.toFixed(3) + ')';
      ctx.lineWidth = 1.4 + (1 - ph) * 2.2;
      ctx.beginPath();
      ctx.arc(L.cx, L.heroY, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,238,186,' + (al * 0.7).toFixed(3) + ')';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.arc(L.cx, L.heroY, r - 2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawBanner(ctx, t) {
    if (t < T.freeze) return;
    const p = U.easeOutBack(U.inv(T.freeze + 0.08, T.freeze + 0.5, t));
    if (p <= 0) return;
    const bw = 556, bh = 62;
    const y = 606 - (1 - p) * 60;
    const x = W / 2 - bw / 2;
    ctx.save();
    ctx.globalAlpha = Math.min(1, p);
    ctx.shadowColor = 'rgba(233,120,63,.35)';
    ctx.shadowBlur = 24;
    const g = ctx.createLinearGradient(x, y, x + bw, y + bh);
    g.addColorStop(0, '#ffb03a');
    g.addColorStop(0.55, '#ff8552');
    g.addColorStop(1, '#ff5e8a');
    ctx.fillStyle = g;
    U.rr(ctx, x, y, bw, bh, 31);
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.strokeStyle = 'rgba(255,255,255,.55)';
    ctx.lineWidth = 1.2;
    U.rr(ctx, x + 1, y + 1, bw - 2, bh - 2, 30);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 27px "Noto Sans SC","Noto Sans CJK SC",sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    U.star4(ctx, x + 44, y + bh / 2, 13, 0.24, 0);
    ctx.fill();
    ctx.fillText('传说 · 卡池里最稀有', x + 70, y + bh / 2 + 1);
    ctx.restore();
  }

  function drawFreezeFlourish(ctx, t) {
    if (t < T.freeze) return;
    const a = U.inv(T.freeze, T.freeze + 0.5, t);
    FX.drawMotes(ctx, t, a * 0.85, L.cx, L.heroY);
    FX.drawDust(ctx, t, a * 0.5);

    // sweep across hero face
    const sp = U.inv(T.freeze + 0.05, T.freeze + 0.9, t);
    if (sp > 0 && sp < 1) {
      const cw = L.cardW * 1.95, ch = L.cardH * 1.95;
      ctx.save();
      ctx.beginPath();
      U.rr(ctx, L.cx - cw / 2, L.heroY - ch / 2, cw, ch, 34);
      ctx.clip();
      ctx.globalCompositeOperation = 'lighter';
      const x = L.cx - cw * 0.9 + sp * cw * 2.0;
      const g = ctx.createLinearGradient(x, L.heroY - ch / 2, x + 160, L.heroY + ch / 2);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(0.5, 'rgba(255,247,220,.5)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(L.cx - cw, L.heroY - ch, cw * 2, ch * 2);
      ctx.restore();
    }
  }

  function drawStatusStrip(ctx, t) {
    const a = Math.min(U.inv(0.7, 1.05, t), 1 - U.inv(10.42, 10.86, t));
    if (a <= 0.01) return;
    const x = 80, y = 1636, w = 920, h = 110;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.fillStyle = 'rgba(255,255,255,.55)';
    U.rr(ctx, x, y, w, h, 30);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.82)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#1a1a26';
    ctx.font = '600 24px "Noto Sans SC","Noto Sans CJK SC",sans-serif';
    ctx.fillText('本包 5 张', 116, 1680);
    ctx.fillStyle = 'rgba(40,40,60,.55)';
    ctx.font = '400 18px "Noto Sans SC","Noto Sans CJK SC",sans-serif';
    ctx.fillText('传说 1 · 史诗 1 · 稀有 2 · 常见 1', 116, 1714);

    ctx.fillStyle = 'rgba(255,255,255,.95)';
    U.rr(ctx, 742, y + 25, 206, 60, 30);
    ctx.fill();
    ctx.fillStyle = '#223eeb';
    ctx.font = '600 21px "Noto Sans SC","Noto Sans CJK SC",sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('再开一包  ↻', 845, y + 64);
    ctx.restore();
  }

  /* ---------- end card ---------- */
    function drawEnd(ctx, t) {
    if (t < T.end[0]) return;
    const p = U.inv(T.end[0], T.end[0] + 0.22, t);
    ctx.save();
    ctx.globalAlpha = p;
    ctx.drawImage(bgEnd, 0, 0);
    ctx.restore();
    const q = U.inv(T.end[0] + 0.16, T.end[0] + 0.56, t);
    if (q <= 0.001) return;
    ctx.save();
    ctx.globalAlpha = q;

    // falling confetti rain
    const rnd = U.mulberry32(8080);
    ctx.save();
    for (let i = 0; i < 70; i++) {
      const seedX = rnd(), seedY = rnd(), sp = 0.6 + rnd() * 0.9;
      const sway = Math.sin(t * 1.4 + i) * 18;
      const x = seedX * W + sway;
      const y = ((seedY * H + (t - T.end[0]) * 150 * sp) % (H + 120)) - 60;
      const rot = t * sp * 2 + i;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.globalAlpha = q * 0.9;
      ctx.fillStyle = PAL.confetti[i % PAL.confetti.length];
      ctx.fillRect(-4, -8, 8, 16);
      ctx.restore();
    }
    ctx.restore();

    // pack icon
    const pf = Math.sin((t - T.end[0]) * 1.2) * 8;
    const pw = 250, phh = pw * 794 / 520;
    ctx.save();
    ctx.globalAlpha = q;
    ctx.drawImage(packShadow, W / 2 - pw * 0.8, 300 + phh + pf, pw * 1.6, 90);
    ctx.drawImage(pack, W / 2 - pw / 2, 300 + pf, pw, phh);
    ctx.restore();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 108px "Noto Sans SC","Noto Sans CJK SC",sans-serif';
    ctx.fillText('拆词记', W / 2, 860);

    ctx.font = '400 40px "Noto Sans SC","Noto Sans CJK SC",sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,.92)';
    ctx.fillText('拆一包，记住几个词', W / 2, 936);

    // chips
    const chips = ['3,837 个四级词', '4 种稀有度', '拼写校验', '60 秒拆一包'];
    ctx.font = '400 23px "Noto Sans SC","Noto Sans CJK SC",sans-serif';
    let total = 0;
    const gap = 16;
    const widths = chips.map(c => ctx.measureText(c).width + 46);
    total = widths.reduce((a, b) => a + b, 0) + gap * (chips.length - 1);
    let cx = W / 2 - total / 2;
    for (let i = 0; i < chips.length; i++) {
      const w = widths[i], h = 54, y = 980;
      ctx.fillStyle = 'rgba(255,255,255,.10)';
      U.rr(ctx, cx, y, w, h, 27);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.26)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,.95)';
      ctx.fillText(chips[i], cx + w / 2, y + 36);
      cx += w + gap;
    }

    // CTA
    const cw = 540, chh = 72, cy = 1092;
    ctx.fillStyle = '#ffffff';
    U.rr(ctx, W / 2 - cw / 2, cy, cw, chh, 36);
    ctx.fill();
    ctx.fillStyle = '#223eeb';
    ctx.font = '600 28px "Noto Sans SC","Noto Sans CJK SC",sans-serif';
    ctx.fillText('打开网页，拆你的第一包  →', W / 2, cy + 46);

    ctx.fillStyle = 'rgba(255,255,255,.55)';
    ctx.font = '400 20px "Noto Sans SC","Noto Sans CJK SC",sans-serif';
    ctx.fillText('拆词记 · 拆卡演出视觉原型', W / 2, 1210);
    ctx.fillStyle = 'rgba(255,255,255,.35)';
    ctx.font = '400 17px "Noto Sans SC","Noto Sans CJK SC",sans-serif';
    ctx.fillText('Canvas 2D · 1080 × 1920 · 12.4s', W / 2, 1244);

    ctx.restore();
  }

  function drawChrome(ctx, t) {
    if (t > 10.86) return;
    const a = U.inv(0.15, 0.55, t) * (1 - U.inv(10.35, 10.8, t));
    if (a <= 0.01) return;
    ctx.save();
    ctx.globalAlpha = a * 0.9;

    // mark
    ctx.fillStyle = '#223eeb';
    U.rr(ctx, 58, 62, 44, 44, 13);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    U.star4(ctx, 80, 84, 12, 0.28, 0);
    ctx.fill();

    ctx.fillStyle = 'rgba(22,22,34,.82)';
    ctx.font = '700 27px "Noto Sans SC","Noto Sans CJK SC",sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('拆词记', 116, 85);

    // status pills
    const pills = [['正在学', String(t > 3.0 ? 5 : 0)], ['已学过', '0']];
    ctx.font = '500 18px "Noto Sans SC","Noto Sans CJK SC",sans-serif';
    let px = 1002;
    for (let i = pills.length - 1; i >= 0; i--) {
      const label = pills[i][0] + ' ' + pills[i][1];
      const w = ctx.measureText(label).width + 34;
      px -= w;
      ctx.fillStyle = 'rgba(255,255,255,.52)';
      U.rr(ctx, px, 64, w, 40, 20);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.75)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = 'rgba(40,40,60,.6)';
      ctx.textAlign = 'center';
      ctx.fillText(label, px + w / 2, 85);
      px -= 12;
    }
    ctx.restore();
  }

  function drawFooter(ctx, t, annot) {
    if (annot || t > 10.86) return;
    const a = U.inv(0.6, 1.0, t) * (1 - U.inv(10.4, 10.8, t));
    if (a <= 0.01) return;
    ctx.save();
    ctx.globalAlpha = a * 0.5;
    ctx.fillStyle = 'rgba(40,40,60,.6)';
    ctx.font = '400 17px "Noto Sans SC","Noto Sans CJK SC",sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('拆词记 · 拆卡演出视觉原型 · 1080 × 1920 · 12.4s', 540, 1812);
    ctx.restore();
  }

  /* ---------- annotations ---------- */
  function drawAnnotations(ctx, t) {
    let st = STAGES[0];
    for (const s of STAGES) if (t >= s.t0) st = s;
    const label = 'S' + st.n.replace(/^0/, '') + '  ' + st.key + ' / ' + st.en;
    const tc = t.toFixed(2) + 's';

    ctx.save();
    ctx.fillStyle = 'rgba(16,16,26,.72)';
    U.rr(ctx, 36, 36, 372, 52, 12);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '600 21px "Noto Sans SC","Noto Sans CJK SC",sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 56, 63);
    ctx.fillStyle = 'rgba(255,255,255,.6)';
    ctx.font = '500 18px "Noto Sans SC","Noto Sans CJK SC",sans-serif';
    ctx.fillText(tc, 300, 64);

    const caps = {
      '01': '锯齿封口自右向左剥离，白色内衬反光，碎屑从裂口溢出',
      '02': '封口爆开：10 条彩虹飘带 + 220 片纸屑，5 张卡同时弹出',
      '03': '5 张卡沿弧线上抛后落入扇形位，卡包下沉淡出',
      '04': '逐张绕 Y 轴旋转 360°，卡背在旋转中闪现后落定为卡面',
      '05': '传说卡推近 1.92×，金环扩散，渐变横幅入场并定格',
    };
    ctx.fillStyle = 'rgba(16,16,26,.66)';
    U.rr(ctx, 36, 1742, 1008, 106, 14);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '500 23px "Noto Sans SC","Noto Sans CJK SC",sans-serif';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(caps[st.n], 62, 1788);
    // stage progress bar
    const bw = 956, bx = 62, by = 1812;
    ctx.fillStyle = 'rgba(255,255,255,.18)';
    U.rr(ctx, bx, by, bw, 6, 3);
    ctx.fill();
    let acc = 0;
    const cols = ['#5b8cff', '#ff9f1c', '#2ed9c3', '#c86be0', '#f6c14b'];
    STAGES.forEach((s, i) => {
      const w = (s.t1 - s.t0) / T.dur * bw;
      ctx.fillStyle = cols[i];
      ctx.globalAlpha = 0.85;
      U.rr(ctx, bx + acc, by, Math.max(w - 3, 2), 6, 3);
      ctx.fill();
      acc += w;
    });
    ctx.globalAlpha = 1;
    const px = bx + (t / T.dur) * bw;
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(px, by + 3, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /* ---------- main draw ---------- */
  function draw(ctx, t, annot) {
    t = U.clamp(t, 0, T.dur);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, W, H);

    // camera
    let zoom = 1, shakeX = 0, shakeY = 0;
    if (t > 3.0) zoom = 1 + 0.045 * U.easeInOutCubic(U.inv(3.0, 7.05, t));
    if (t > 7.05) zoom = 1.045 + 0.01 * U.inv(7.05, 8.2, t);
    if (t < 3.35) zoom = 1;
    const sb = t > T.burst ? Math.exp(-(t - T.burst) * 7) : 0;
    shakeX += Math.sin(t * 93) * 7 * sb;
    shakeY += Math.cos(t * 71) * 6 * sb;
    const sf = t > T.freeze ? Math.exp(-(t - T.freeze) * 6) : 0;
    shakeX += Math.sin(t * 61) * 2.4 * sf;
    shakeY += Math.cos(t * 83) * 2.0 * sf;

    const endMix = U.inv(10.86, 11.5, t);

    ctx.save();
    ctx.translate(540, 1000);
    ctx.scale(zoom, zoom);
    ctx.translate(-540, -1000);

    ctx.drawImage(bg, 0, 0);

    // stage light column behind the action
    ctx.save();
    const beam = ctx.createRadialGradient(540, 760, 40, 540, 760, 620);
    beam.addColorStop(0, 'rgba(255,255,255,.30)');
    beam.addColorStop(0.55, 'rgba(255,255,255,.10)');
    beam.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = beam;
    ctx.fillRect(0, 140, 1080, 1240);
    ctx.restore();

    if (endMix < 1) {
      ctx.save();
      ctx.translate(shakeX, shakeY);

      drawGoldHalo(ctx, t);
      drawPack(ctx, t);

      const heroMix = U.inv(T.hero[0] + 0.12, T.hero[1], t);

      for (const slot of SLOT_ORDER) {
        const st = cardState(slot, t);
        if (!st) continue;
        drawCardShadow(ctx, st.x, st.y, L.cardW, L.cardH, st.scale, 0.5 * st.alpha);
      }

      drawBurst(ctx, t);

      const drawOne = (slot) => {
        const ci = CARD_AT_SLOT[slot];
        const st = cardState(slot, t);
        if (!st) return;
        const order = FLIP_ORDER[slot];
        const fs = T.flip0 + order * T.flipStagger;
        const fraw = U.inv(fs, fs + T.flipDur, t);
        const fp = U.easeInOutCubic(fraw);
        const angle = Math.PI * 2 * fp;
        const lift = Math.sin(Math.PI * fraw) * 24;
        const stF = { x: st.x, y: st.y - lift, rot: st.rot, scale: st.scale * (1 + 0.03 * Math.sin(Math.PI * fraw)) };
        drawCard3D(ctx, cardArt.faces[ci], cardArt.back, stF, angle, st.alpha);

        const st2 = fs + T.flipDur;
        const sp = U.inv(st2, st2 + 0.42, t);
        if (sp > 0 && sp < 1 && t < T.freeze) {
          ctx.save();
          ctx.translate(st.x, st.y);
          ctx.rotate(st.rot);
          ctx.scale(st.scale, st.scale);
          ctx.beginPath();
          U.rr(ctx, -L.cardW / 2, -L.cardH / 2, L.cardW, L.cardH, 20);
          ctx.clip();
          ctx.globalCompositeOperation = 'lighter';
          const x = -L.cardW * 1.1 + sp * L.cardW * 2.3;
          const g = ctx.createLinearGradient(x, 0, x + 120, L.cardH);
          g.addColorStop(0, 'rgba(255,255,255,0)');
          g.addColorStop(0.5, 'rgba(255,255,255,.42)');
          g.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.fillStyle = g;
          ctx.fillRect(-L.cardW, -L.cardH, L.cardW * 2, L.cardH * 2);
          ctx.restore();
        }
      };

      for (const slot of [0, 4, 1, 3]) drawOne(slot);

      // spotlight scrim + bloom behind the legendary card
      if (heroMix > 0.001) {
        ctx.save();
        ctx.globalAlpha = heroMix;
        const sg = ctx.createRadialGradient(L.cx, L.heroY, 120, L.cx, L.heroY, 940);
        sg.addColorStop(0, 'rgba(58,48,92,0)');
        sg.addColorStop(0.45, 'rgba(58,48,92,.10)');
        sg.addColorStop(1, 'rgba(58,48,92,.34)');
        ctx.fillStyle = sg;
        ctx.fillRect(0, 0, W, H);
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = heroMix * 0.55;
        ctx.drawImage(glowGold, L.cx - 620, L.heroY - 620, 1240, 1240);
        ctx.restore();
      }

      drawOne(2);
      drawBurstFront(ctx, t);

      drawFreezeFlourish(ctx, t);
      drawBanner(ctx, t);
      if (!annot) drawStatusStrip(ctx, t);

      ctx.restore();

      drawHeadline(ctx, t);
      drawHint(ctx, t);
    }

    ctx.restore();

    if (!annot) drawChrome(ctx, t);
    drawFooter(ctx, t, annot);

    // end crossfade
    if (endMix > 0) drawEnd(ctx, t);

    ctx.drawImage(vignette, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  function drawOverlay(ctx, t, annotations) {
    if (annotations) drawAnnotations(ctx, t);
  }

  return { init, draw, drawOverlay, STAGES, T, DUR: T.dur, W, H };
})();
