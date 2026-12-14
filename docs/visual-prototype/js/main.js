/* UI shell, playback loop and capture hooks. */
(function () {
  const canvas = document.getElementById('stage');
  const ctx = canvas.getContext('2d', { alpha: false });
  const params = new URLSearchParams(location.search);
  const CAPTURE = params.get('capture') === '1';
  const DUR = Scene.DUR;

  Scene.init();

  let t = params.has('t') ? U.clamp(parseFloat(params.get('t')) || 0, 0, DUR) : 0;
  let playing = !CAPTURE;
  let speed = 1;
  let loop = true;
  let annot = params.get('annot') === '1';
  let last = performance.now();
  let fpsAcc = 0, fpsFrames = 0, fpsLast = performance.now();
  let drawMs = 0;

  if (CAPTURE) document.body.classList.add('capture');

  const el = {
    play: document.getElementById('play'),
    playIcon: document.getElementById('playIcon'),
    restart: document.getElementById('restart'),
    prev: document.getElementById('prev'),
    next: document.getElementById('next'),
    time: document.getElementById('time'),
    dur: document.getElementById('dur'),
    fps: document.getElementById('fps'),
    ft: document.getElementById('ft'),
    seek: document.getElementById('seek'),
    ticks: document.getElementById('ticks'),
    stages: document.getElementById('stages'),
    annot: document.getElementById('annot'),
    loop: document.getElementById('loop'),
    speeds: document.getElementById('speeds'),
  };

  el.dur.textContent = DUR.toFixed(2);
  el.seek.max = DUR;
  el.annot.checked = annot;
  el.loop.checked = loop;

  // stage buttons + ticks
  Scene.STAGES.forEach((s, i) => {
    const b = document.createElement('button');
    b.innerHTML = '<span class="num">S' + (i + 1) + '</span>' + s.key + ' <span style="opacity:.5">' + s.t0.toFixed(2) + 's</span>';
    b.addEventListener('click', () => {
      seekTo(s.t0 + 0.28);
      setPlaying(false);
    });
    el.stages.appendChild(b);
  });
  Scene.STAGES.forEach((s) => {
    const tick = document.createElement('div');
    tick.className = 'tick';
    tick.style.left = (s.t0 / DUR * 100) + '%';
    tick.innerHTML = '<span>' + s.key + '</span>';
    el.ticks.appendChild(tick);
  });

  function setPlaying(v) {
    playing = v;
    el.playIcon.setAttribute('d', v ? 'M7 5h4v14H7zM13 5h4v14h-4z' : 'M8 5v14l11-7z');
  }

  function seekTo(v) {
    t = U.clamp(v, 0, DUR);
    render();
  }

  function render() {
    const t0 = performance.now();
    Scene.draw(ctx, t, annot);
    Scene.drawOverlay(ctx, t, annot);
    drawMs = drawMs * 0.9 + (performance.now() - t0) * 0.1;
    el.time.textContent = t.toFixed(2);
    el.seek.value = t;
    // stage highlight
    let active = 0;
    Scene.STAGES.forEach((s, i) => { if (t >= s.t0) active = i; });
    Array.from(el.stages.children).forEach((b, i) => b.classList.toggle('on', i === active));
  }

  function loopFn(now) {
    const dt = Math.min((now - last) / 1000, 0.06);
    last = now;
    if (playing) {
      t += dt * speed;
      if (t >= DUR) {
        if (loop) t = 0;
        else { t = DUR; setPlaying(false); }
      }
    }
    render();

    fpsAcc += dt; fpsFrames++;
    if (now - fpsLast > 400) {
      const fps = fpsFrames / Math.max(fpsAcc, 1e-6);
      el.fps.textContent = fps.toFixed(0);
      el.ft.textContent = drawMs.toFixed(1);
      fpsAcc = 0; fpsFrames = 0; fpsLast = now;
    }
    requestAnimationFrame(loopFn);
  }

  // controls
  el.play.addEventListener('click', () => {
    if (t >= DUR) t = 0;
    setPlaying(!playing);
  });
  el.restart.addEventListener('click', () => { seekTo(0); setPlaying(true); });
  el.prev.addEventListener('click', () => { setPlaying(false); seekTo(t - 1 / 60); });
  el.next.addEventListener('click', () => { setPlaying(false); seekTo(t + 1 / 60); });
  el.seek.addEventListener('input', (e) => { setPlaying(false); seekTo(parseFloat(e.target.value)); });
  el.annot.addEventListener('change', (e) => { annot = e.target.checked; render(); });
  el.loop.addEventListener('change', (e) => { loop = e.target.checked; });

  el.speeds.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    speed = parseFloat(b.dataset.speed);
    Array.from(el.speeds.children).forEach(x => x.classList.toggle('on', x === b));
  });

  canvas.addEventListener('click', () => {
    if (t >= DUR) t = 0;
    setPlaying(!playing);
  });

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space') { e.preventDefault(); if (t >= DUR) t = 0; setPlaying(!playing); }
    else if (e.code === 'ArrowLeft') { setPlaying(false); seekTo(t - (e.shiftKey ? 1 / 30 : 1 / 60)); }
    else if (e.code === 'ArrowRight') { setPlaying(false); seekTo(t + (e.shiftKey ? 1 / 30 : 1 / 60)); }
    else if (e.key >= '1' && e.key <= '5') {
      const s = Scene.STAGES[parseInt(e.key, 10) - 1];
      if (s) { seekTo(s.t0 + 0.28); setPlaying(false); }
    } else if (e.key === 'a' || e.key === 'A') {
      annot = !annot; el.annot.checked = annot; render();
    } else if (e.key === 'r' || e.key === 'R') {
      seekTo(0); setPlaying(true);
    }
  });

  // capture API
  window.__renderAt = function (time, ann) {
    const a = ann === undefined ? annot : ann;
    Scene.draw(ctx, time, a);
    Scene.drawOverlay(ctx, time, a);
  };
  window.__setAnnot = function (v) { annot = !!v; if (el.annot) el.annot.checked = annot; };
  window.__meta = { width: 1080, height: 1920, duration: DUR, fps: 60, stages: Scene.STAGES };

  setPlaying(playing);
  render();
  if (!CAPTURE) requestAnimationFrame(loopFn);
  window.__ready = true;
})();
