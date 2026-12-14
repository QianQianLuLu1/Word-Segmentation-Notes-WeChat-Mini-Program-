const puppeteer = require('puppeteer-core');
const fs = require('fs');
const path = require('path');

const CHROME = process.env.CHROME || '/usr/local/bin/chromium';
const ROOT = path.resolve(__dirname, '..');

(async () => {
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
  const url = 'file://' + ROOT + '/index.html?capture=1&annot=' + (process.argv[2] === 'annot' ? 1 : 0);
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction('window.__ready === true', { timeout: 20000 });

  const times = (process.argv[3] || '0.5,1.2,1.6,2.15,3.8,5.5,6.3,7.6,9.4,11.6').split(',').map(Number);
  const outDir = path.join(ROOT, '..', 'work', 'shots');
  fs.mkdirSync(outDir, { recursive: true });
  for (const t of times) {
    await page.evaluate((tt) => window.__renderAt(tt), t);
    const data = await page.evaluate(() => document.getElementById('stage').toDataURL('image/png'));
    const file = path.join(outDir, 'shot_' + t.toFixed(2) + '.png');
    fs.writeFileSync(file, Buffer.from(data.split(',')[1], 'base64'));
    console.log('saved', file);
  }
  if (errors.length) console.log('ERRORS:\n' + errors.join('\n'));
  await browser.close();
})();
