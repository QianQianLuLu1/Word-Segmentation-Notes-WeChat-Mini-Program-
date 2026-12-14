const puppeteer = require('puppeteer-core');
const fs = require('fs');
const path = require('path');

const CHROME = process.env.CHROME || '/opt/google/chrome/chrome';
const ROOT = path.resolve(__dirname, '..');
const FPS = 60;
const DUR = 12.4;
const N = Math.round(DUR * FPS);
const FRAME_DIR = path.resolve(ROOT, '..', 'work', 'video_frames');
const KEY_DIR = path.resolve(ROOT, 'preview', 'keyframes');

(async () => {
  fs.mkdirSync(FRAME_DIR, { recursive: true });
  fs.mkdirSync(KEY_DIR, { recursive: true });

  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: 'new',
    args: ['--no-sandbox', '--allow-file-access-from-files', '--force-color-profile=srgb',
      '--font-render-hinting=none', '--disable-lcd-text', '--hide-scrollbars'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1080, height: 1920, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto('file://' + ROOT + '/index.html?capture=1', { waitUntil: 'load' });
  await page.waitForFunction('window.__ready === true', { timeout: 30000 });

  // ---------- benchmark ----------
  const bench = await page.evaluate(async () => {
    const samples = [];
    for (let i = 0; i < 240; i++) {
      const t = (i / 240) * 12.4;
      const t0 = performance.now();
      window.__renderAt(t, false);
      samples.push(performance.now() - t0);
    }
    samples.sort((a, b) => a - b);
    const avg = samples.reduce((a, b) => a + b, 0) / samples.length;
    const p = q => samples[Math.floor(samples.length * q)];
    return { avg, p50: p(0.5), p95: p(0.95), max: samples[samples.length - 1], n: samples.length };
  });
  fs.writeFileSync(path.resolve(ROOT, '..', 'work', 'perf-render.json'), JSON.stringify(bench, null, 2));
  console.log('bench', bench);

  // ---------- frames ----------
  const t0 = Date.now();
  for (let i = 0; i < N; i++) {
    const t = i / FPS;
    const data = await page.evaluate((tt) => {
      window.__renderAt(tt, false);
      return document.getElementById('stage').toDataURL('image/jpeg', 0.94);
    }, t);
    fs.writeFileSync(path.join(FRAME_DIR, 'f_' + String(i).padStart(4, '0') + '.jpg'), Buffer.from(data.split(',')[1], 'base64'));
    if (i % 60 === 0) console.log('frame', i, '/', N, ((Date.now() - t0) / 1000).toFixed(1) + 's');
  }
  console.log('frames done in', ((Date.now() - t0) / 1000).toFixed(1) + 's');

  // ---------- keyframes (annotated) ----------
  const keys = [
    { t: 1.26, name: '01_seal-tear', annot: true },
    { t: 2.20, name: '02_burst', annot: true },
    { t: 3.90, name: '03_rise', annot: true },
    { t: 5.55, name: '04_flip', annot: true },
    { t: 8.40, name: '05_freeze', annot: true },
    { t: 11.85, name: '06_end-card', annot: false },
  ];
  for (const k of keys) {
    const data = await page.evaluate((tt, an) => {
      window.__renderAt(tt, an);
      return document.getElementById('stage').toDataURL('image/png');
    }, k.t, k.annot);
    fs.writeFileSync(path.join(KEY_DIR, k.name + '.png'), Buffer.from(data.split(',')[1], 'base64'));
    console.log('key', k.name);
  }
  const clean = await page.evaluate(() => {
    window.__setAnnot(false);
    window.__renderAt(8.4, false);
    return document.getElementById('stage').toDataURL('image/png');
  });
  fs.writeFileSync(path.join(ROOT, 'preview', 'poster_clean_8.4s.png'), Buffer.from(clean.split(',')[1], 'base64'));

  if (errors.length) console.log('ERRORS:\n' + errors.join('\n'));
  await browser.close();
})();
