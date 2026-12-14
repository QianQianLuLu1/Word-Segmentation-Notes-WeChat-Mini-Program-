const puppeteer = require('puppeteer-core');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'preview', 'keyframes');
const keys = [
  { t: 1.26, name: '01_seal-tear', annot: true },
  { t: 2.20, name: '02_burst', annot: true },
  { t: 3.90, name: '03_rise', annot: true },
  { t: 5.55, name: '04_flip', annot: true },
  { t: 8.40, name: '05_freeze', annot: true },
  { t: 11.85, name: '06_end-card', annot: false },
];
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await puppeteer.launch({ executablePath: '/opt/google/chrome/chrome', headless: 'new',
    args: ['--no-sandbox', '--allow-file-access-from-files', '--force-color-profile=srgb', '--font-render-hinting=none', '--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1080, height: 1920, deviceScaleFactor: 1 });
  await p.goto('file://' + ROOT + '/index.html?capture=1', { waitUntil: 'load' });
  await p.waitForFunction('window.__ready === true');
  for (const k of keys) {
    const d = await p.evaluate((tt, an) => { window.__renderAt(tt, an); return document.getElementById('stage').toDataURL('image/png'); }, k.t, k.annot);
    fs.writeFileSync(path.join(OUT, k.name + '.png'), Buffer.from(d.split(',')[1], 'base64'));
    console.log('key', k.name);
  }
  const clean = await p.evaluate(() => { window.__renderAt(8.4, false); return document.getElementById('stage').toDataURL('image/png'); });
  fs.writeFileSync(path.join(ROOT, 'preview', 'poster_clean_8.4s.png'), Buffer.from(clean.split(',')[1], 'base64'));
  await b.close();
})();
