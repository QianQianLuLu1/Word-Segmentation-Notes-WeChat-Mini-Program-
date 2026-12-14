/* Procedural card faces + back face. Original artwork generated from each word. */
window.Cards = (function () {
  const W = 300, H = 344, S = 2;

  function mascot(ctx, spec, cx, cy, R) {
    const accent = spec.accent;
    const rar = PAL.rarity[spec.rarity];

    // sticker backdrop
    const disc = ctx.createRadialGradient(cx, cy - 8, 6, cx, cy, R + 34);
    disc.addColorStop(0, 'rgba(255,255,255,.75)');
    disc.addColorStop(0.62, 'rgba(255,255,255,.32)');
    disc.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = disc;
    ctx.beginPath();
    ctx.arc(cx, cy, R + 34, 0, Math.PI * 2);
    ctx.fill();

    // rings
    ctx.strokeStyle = 'rgba(255,255,255,.9)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, cy, R + 14, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,.55)';
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 6]);
    ctx.beginPath(); ctx.arc(cx, cy, R + 24, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = 'rgba(96,64,26,.13)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + R * 0.86, R * 0.72, R * 0.18, 0, 0, Math.PI * 2);
    ctx.fill();

    const g = ctx.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.42, accent);
    g.addColorStop(1, accent);

    ctx.save();
    ctx.fillStyle = g;
    ctx.strokeStyle = 'rgba(255,255,255,.98)';
    ctx.lineWidth = 3;
    ctx.shadowColor = 'rgba(60,50,100,.22)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 3;

    if (spec.mascot === 'star') {
      U.star4(ctx, cx, cy, R, 0.34, 0);
      ctx.fill(); ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 0.55;
      U.star4(ctx, cx, cy, R * 0.52, 0.22, Math.PI / 4);
      ctx.fillStyle = 'rgba(255,255,255,.9)';
      ctx.fill();
      ctx.globalAlpha = 1;
    } else if (spec.mascot === 'drop') {
      ctx.beginPath();
      ctx.moveTo(cx, cy - R);
      ctx.bezierCurveTo(cx + R * 0.95, cy - R * 0.1, cx + R * 0.85, cy + R * 0.9, cx, cy + R * 0.92);
      ctx.bezierCurveTo(cx - R * 0.85, cy + R * 0.9, cx - R * 0.95, cy - R * 0.1, cx, cy - R);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
    } else if (spec.mascot === 'triangle') {
      const pts = [[cx, cy - R], [cx + R * 1.02, cy + R * 0.78], [cx - R * 1.02, cy + R * 0.78]];
      U.roundPoly(ctx, pts, 18);
      ctx.fill(); ctx.stroke();
    } else if (spec.mascot === 'petal') {
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const px = cx + Math.cos(a) * R * 0.6;
        const py = cy + Math.sin(a) * R * 0.6;
        ctx.moveTo(px + R * 0.44, py);
        ctx.arc(px, py, R * 0.44, 0, Math.PI * 2);
      }
      ctx.fill(); ctx.stroke();
    } else {
      const pts = [];
      const rnd = U.mulberry32(U.hashStr(spec.word));
      for (let i = 0; i < 11; i++) {
        const a = (i / 11) * Math.PI * 2;
        const rad = R * (0.86 + rnd() * 0.16);
        pts.push([cx + Math.cos(a) * rad, cy + Math.sin(a) * rad]);
      }
      U.roundPoly(ctx, pts, 20);
      ctx.fill(); ctx.stroke();
    }
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.shadowColor = 'transparent';

    // face
    const ink = '#2f2d3c';
    ctx.fillStyle = ink;
    ctx.beginPath(); ctx.ellipse(cx - 12, cy + 4, 3, 4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(cx + 12, cy + 4, 3, 4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(cx, cy + 7, 7, 0.22 * Math.PI, 0.78 * Math.PI);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,110,140,.4)';
    ctx.beginPath(); ctx.arc(cx - 21, cy + 12, 4, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(cx + 21, cy + 12, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    ctx.beginPath(); ctx.ellipse(cx - 24, cy - 18, 8, 4.5, -0.6, 0, Math.PI * 2); ctx.fill();

    // rarity aura for epic/legend
    if (spec.rarity === 'legend' || spec.rarity === 'epic') {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.32;
      const ag = ctx.createRadialGradient(cx, cy, 10, cx, cy, R + 40);
      ag.addColorStop(0, 'rgba(255,255,255,0)');
      ag.addColorStop(0.65, spec.rarity === 'legend' ? 'rgba(255,214,120,.28)' : 'rgba(214,160,255,.26)');
      ag.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = ag;
      ctx.beginPath(); ctx.arc(cx, cy, R + 40, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  function holo(ctx, spec) {
    const rnd = U.mulberry32(U.hashStr(spec.word));
    const artH = 236;

    const rg = ctx.createRadialGradient(W * 0.5, 112, 10, W * 0.5, 112, 200);
    rg.addColorStop(0, 'rgba(255,255,255,.18)');
    rg.addColorStop(0.55, 'rgba(255,255,255,.08)');
    rg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, W, artH);

    // conic foil (guarded: not every Canvas 2D implementation has it)
    if (ctx.createConicGradient) {
      const cg = ctx.createConicGradient(-0.7, W * 0.5, 110);
      ['rgba(255,110,180,.13)', 'rgba(90,210,255,.13)', 'rgba(150,255,150,.10)', 'rgba(255,215,110,.13)', 'rgba(255,110,180,.13)']
        .forEach((c, i, a) => cg.addColorStop(i / (a.length - 1), c));
      ctx.save();
      ctx.globalCompositeOperation = 'overlay';
      ctx.globalAlpha = 0.4;
      ctx.fillStyle = cg;
      ctx.fillRect(0, 0, W, artH);
      ctx.restore();
    }

    // rings
    for (let i = 0; i < 3; i++) {
      ctx.strokeStyle = 'rgba(255,255,255,' + (0.42 - i * 0.1) + ')';
      ctx.lineWidth = 1;
      if (i === 1) ctx.setLineDash([3, 7]);
      ctx.beginPath();
      ctx.arc(W * 0.5, 116, 84 + i * 24, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // dot lattice + speckles
    ctx.fillStyle = 'rgba(255,255,255,.16)';
    for (let y = 30; y < artH; y += 13) {
      for (let x = 10; x < W; x += 13) {
        ctx.beginPath();
        ctx.arc(x + ((y / 13) % 2) * 6, y, 0.7, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    for (let i = 0; i < 70; i++) {
      const x = rnd() * W, y = rnd() * artH;
      const r = rnd() * 1.6 + 0.4;
      ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,.95)' : 'rgba(255,255,255,.55)';
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    for (let i = 0; i < 14; i++) {
      const x = 16 + rnd() * (W - 32), y = 14 + rnd() * (artH - 28);
      const r = 2 + rnd() * 4.5;
      ctx.fillStyle = 'rgba(255,255,255,' + (0.5 + rnd() * 0.5) + ')';
      U.star4(ctx, x, y, r, 0.2, rnd() * 1.5);
      ctx.fill();
    }

    // corner colour accents
    const corner = ctx.createRadialGradient(W - 18, artH - 12, 4, W - 18, artH - 12, 120);
    corner.addColorStop(0, spec.rarity === 'legend' ? 'rgba(255,170,90,.55)' : 'rgba(255,255,255,.35)');
    corner.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = corner;
    ctx.fillRect(0, 0, W, artH);

    // bottom fade into the word panel
    const fade = ctx.createLinearGradient(0, artH - 80, 0, artH);
    fade.addColorStop(0, 'rgba(255,255,255,0)');
    fade.addColorStop(1, 'rgba(255,255,255,.55)');
    ctx.fillStyle = fade;
    ctx.fillRect(0, artH - 80, W, 80);
  }

  function makeFace(spec) {
    const c = U.canvas(W * S, H * S);
    const ctx = c.getContext('2d');
    ctx.scale(S, S);

    ctx.save();
    U.rr(ctx, 0, 0, W, H, 20);
    ctx.clip();

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);

    const lg = ctx.createLinearGradient(0, 0, W * 0.9, 236);
    lg.addColorStop(0, spec.head[0]);
    lg.addColorStop(0.62, spec.head[1]);
    lg.addColorStop(1, spec.head[2] || spec.head[1]);
    ctx.fillStyle = lg;
    ctx.fillRect(0, 0, W, 236);

    holo(ctx, spec);
    if (spec.rarity === 'legend') {
      const pc = ctx.createRadialGradient(W * 0.93, 214, 8, W * 0.93, 214, 132);
      pc.addColorStop(0, 'rgba(186,120,222,.55)');
      pc.addColorStop(0.55, 'rgba(206,150,232,.22)');
      pc.addColorStop(1, 'rgba(220,170,240,0)');
      ctx.fillStyle = pc;
      ctx.fillRect(0, 0, W, 236);
    }
    mascot(ctx, spec, W * 0.5, 110, 70);

    // id
    ctx.fillStyle = 'rgba(35,35,48,.55)';
    ctx.font = '600 10.5px "Noto Sans SC","Noto Sans CJK SC",sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(spec.id, 14, 24);

    // rarity badge
    const rar = PAL.rarity[spec.rarity];
    ctx.font = '600 10px "Noto Sans SC","Noto Sans CJK SC",sans-serif';
    const tw = ctx.measureText(spec.tag).width;
    const bw = tw + 20, bh = 19;
    const bx = W - 12 - bw, by = 14;
    const bg = ctx.createLinearGradient(bx, by, bx + bw, by + bh);
    bg.addColorStop(0, rar.a);
    bg.addColorStop(1, rar.b);
    ctx.fillStyle = bg;
    U.rr(ctx, bx, by, bw, bh, 9.5);
    ctx.fill();
    if (spec.rarity === 'legend') {
      ctx.strokeStyle = 'rgba(255,255,255,.8)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.fillText(spec.tag, bx + bw / 2, by + bh / 2 + 0.5);

    // word panel
    ctx.save();
    ctx.shadowColor = 'rgba(50,40,80,.18)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = 'rgba(255,255,255,.96)';
    U.rr(ctx, 10, 226, W - 20, 100, 15);
    ctx.fill();
    ctx.restore();

    // hairline on panel
    ctx.strokeStyle = 'rgba(255,255,255,.9)';
    ctx.lineWidth = 1;
    U.rr(ctx, 10.5, 226.5, W - 21, 99, 15);
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#14141d';
    ctx.font = '700 25px "Noto Sans SC","Noto Sans CJK SC",sans-serif';
    ctx.fillText(spec.word, 24, 260);

    ctx.fillStyle = 'rgba(60,60,78,.42)';
    ctx.font = '400 9px "Noto Sans SC","Noto Sans CJK SC",sans-serif';
    ctx.fillText(spec.phonetic, 24, 275);

    ctx.fillStyle = 'rgba(36,36,50,.80)';
    ctx.font = '400 11.5px "Noto Sans SC","Noto Sans CJK SC",sans-serif';
    ctx.fillText(spec.meaning, 24, 296);

    // rarity label
    ctx.fillStyle = rar.ink;
    ctx.font = '600 9.5px "Noto Sans SC","Noto Sans CJK SC",sans-serif';
    ctx.fillText(spec.rarity === 'common' ? '常见' : spec.rarity === 'rare' ? '稀有' : spec.rarity === 'epic' ? '史诗' : '传说', 15, 338);

    if (spec.rarity === 'legend' || spec.rarity === 'epic') {
      const n = spec.rarity === 'legend' ? 4 : 2;
      for (let i = 0; i < n; i++) {
        ctx.fillStyle = spec.rarity === 'legend' ? '#3a3346' : 'rgba(60,60,75,.5)';
        U.star4(ctx, W - 16 - i * 13, 334, 4.4, 0.22, 0);
        ctx.fill();
      }
    }

    // soft top light
    const gloss = ctx.createLinearGradient(0, 0, 0, 64);
    gloss.addColorStop(0, 'rgba(255,255,255,.18)');
    gloss.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gloss;
    ctx.fillRect(0, 0, W, 64);

    // foil wash
    if (spec.rarity !== 'common') {
      ctx.save();
      ctx.globalCompositeOperation = 'overlay';
      ctx.globalAlpha = spec.rarity === 'legend' ? 0.13 : 0.07;
      const fg = ctx.createLinearGradient(0, 0, W, 236);
      fg.addColorStop(0, '#ff9ad5');
      fg.addColorStop(0.25, '#9ed8ff');
      fg.addColorStop(0.5, '#b6ffb0');
      fg.addColorStop(0.75, '#ffe9a3');
      fg.addColorStop(1, '#e0a8ff');
      ctx.fillStyle = fg;
      ctx.fillRect(0, 0, W, 236);
      ctx.restore();
    }

    // grain
    ctx.save();
    ctx.globalAlpha = 0.05;
    ctx.globalCompositeOperation = 'overlay';
    ctx.fillStyle = U.noisePattern(ctx, 96, 0.55, 11);
    ctx.fillRect(0, 0, W, H);
    ctx.restore();

    ctx.restore();

    // border
    U.rr(ctx, 0.8, 0.8, W - 1.6, H - 1.6, 19);
    ctx.strokeStyle = 'rgba(255,255,255,.92)';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    if (spec.rarity === 'legend') {
      U.rr(ctx, 2.4, 2.4, W - 4.8, H - 4.8, 17);
      const gb = ctx.createLinearGradient(0, 0, W, H);
      gb.addColorStop(0, '#ffe6a8');
      gb.addColorStop(0.45, '#f6c14b');
      gb.addColorStop(1, '#e09a26');
      ctx.strokeStyle = gb;
      ctx.lineWidth = 3.2;
      ctx.stroke();
    } else if (spec.rarity === 'epic') {
      U.rr(ctx, 1.4, 1.4, W - 2.8, H - 2.8, 18);
      ctx.strokeStyle = 'rgba(190,140,255,.65)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    U.rr(ctx, 0, 0, W, H, 20);
    ctx.strokeStyle = 'rgba(40,40,60,.10)';
    ctx.lineWidth = 1;
    ctx.stroke();

    return c;
  }

  function makeBack() {
    const c = U.canvas(W * S, H * S);
    const ctx = c.getContext('2d');
    ctx.scale(S, S);

    ctx.save();
    U.rr(ctx, 0, 0, W, H, 20);
    ctx.clip();

    const bg = ctx.createLinearGradient(0, 0, W * 0.5, H);
    bg.addColorStop(0, '#5a6fff');
    bg.addColorStop(0.35, '#3348f2');
    bg.addColorStop(1, '#1d2cc4');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // guilloche rings
    ctx.strokeStyle = 'rgba(255,255,255,.11)';
    ctx.lineWidth = 1;
    for (let r = 34; r < 220; r += 22) {
      ctx.beginPath();
      ctx.arc(W / 2, H * 0.44, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    // star field
    const rnd = U.mulberry32(2031);
    for (let i = 0; i < 80; i++) {
      ctx.fillStyle = 'rgba(255,255,255,' + (0.06 + rnd() * 0.15) + ')';
      ctx.beginPath();
      ctx.arc(rnd() * W, rnd() * H, 0.5 + rnd() * 1.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // wordmark lattice
    ctx.save();
    ctx.globalAlpha = 0.07;
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 12px "Noto Sans SC","Noto Sans CJK SC",sans-serif';
    ctx.textAlign = 'left';
    for (let y = 18; y < H; y += 28) {
      for (let x = -12; x < W; x += 78) {
        ctx.fillText('WORD', x + ((y / 28) % 2) * 20, y);
      }
    }
    ctx.restore();

    // centre star
    ctx.save();
    ctx.translate(W * 0.5, H * 0.44);
    ctx.rotate(-0.05);
    const sg = ctx.createLinearGradient(-90, -90, 90, 90);
    sg.addColorStop(0, '#ffffff');
    sg.addColorStop(0.4, '#e6ebff');
    sg.addColorStop(0.72, '#c2cdff');
    sg.addColorStop(1, '#93a3f5');
    ctx.fillStyle = sg;
    ctx.shadowColor = 'rgba(255,255,255,.6)';
    ctx.shadowBlur = 30;
    U.star4(ctx, 0, 0, 94, 0.22, 0);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(255,255,255,.8)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.globalAlpha = 0.45;
    U.star4(ctx, 0, 0, 24, 0.5, Math.PI / 4);
    ctx.fillStyle = '#8194ff';
    ctx.fill();
    ctx.restore();

    // gloss
    const gl = ctx.createLinearGradient(0, 0, W, H);
    gl.addColorStop(0, 'rgba(255,255,255,.16)');
    gl.addColorStop(0.35, 'rgba(255,255,255,0)');
    gl.addColorStop(1, 'rgba(0,0,0,.14)');
    ctx.fillStyle = gl;
    ctx.fillRect(0, 0, W, H);

    ctx.restore();

    U.rr(ctx, 1, 1, W - 2, H - 2, 19);
    ctx.strokeStyle = 'rgba(255,255,255,.85)';
    ctx.lineWidth = 2;
    ctx.stroke();

    return c;
  }

  function build() {
    return {
      faces: PAL.cards.map(makeFace),
      back: makeBack(),
      shadow: U.radialSprite(256, [
        [0, 'rgba(44,32,66,.45)'],
        [0.4, 'rgba(44,32,66,.2)'],
        [1, 'rgba(44,32,66,0)'],
      ]),
    };
  }

  return { build, W, H, S };
})();
