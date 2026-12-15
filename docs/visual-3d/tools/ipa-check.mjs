/**
 * 音标字形验证：用 10 个含重音符（ˈ ˌ）/ 央元音（ə ɜ ʌ ɒ）/ 齿间音（θ ð）/ 龈后音（ʃ ʒ）的词，
 * 走生产代码 `buildArt → buildFace` 生成真实卡面纹理，再拼成一张对照图。
 *
 * 用法：node --experimental-loader ../../../tests/ts-loader.mjs ipa-check.mjs
 * 输出：docs/visual-3d/ipa-check.png
 */
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { existsSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildArt } from '../../../miniprogram/engine/art.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, '..');

for (const [file, family] of [
  ['/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', 'Noto Sans CJK SC'],
  ['/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc', 'Noto Sans CJK SC'],
  ['/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 'DejaVu Sans'],
  ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 'DejaVu Sans'],
]) {
  if (existsSync(file)) {
    try {
      GlobalFonts.registerFromPath(file, family);
    } catch (e) {
      console.log('font register failed', file, e.message);
    }
  }
}

const WORDS = [
  { word: 'ambiguous', phonetic: '/æmˈbɪɡjuəs/', zh: 'adj. 模棱两可的', pos: 'adj.', rarity: 'SSR', level: 'CET6' },
  { word: 'surgery', phonetic: '/ˈsɜːdʒəri/', zh: 'n. 外科；外科学', pos: 'n.', rarity: 'N', level: 'CET4' },
  { word: 'permission', phonetic: '/pəˈmɪʃn/', zh: 'n. 允许，许可', pos: 'n.', rarity: 'SR', level: 'CET4' },
  { word: 'comfortable', phonetic: '/ˈkʌmftəbl/', zh: 'adj. 舒适的', pos: 'adj.', rarity: 'R', level: 'CET4' },
  { word: 'literature', phonetic: '/ˈlɪtrətʃə/', zh: 'n. 文学；文献', pos: 'n.', rarity: 'R', level: 'CET4' },
  { word: 'thoroughly', phonetic: '/ˈθʌrəli/', zh: 'adv. 彻底地', pos: 'adv.', rarity: 'SR', level: 'CET6' },
  { word: 'measure', phonetic: '/ˈmeʒə/', zh: 'v. 测量；衡量', pos: 'v.', rarity: 'N', level: 'CET4' },
  { word: 'understood', phonetic: '/ˌʌndəˈstʊd/', zh: 'v. 理解（过去式）', pos: 'v.', rarity: 'R', level: 'CET4' },
  { word: 'gorgeous', phonetic: '/ˈɡɔːdʒəs/', zh: 'adj. 华丽的', pos: 'adj.', rarity: 'SR', level: 'CET6' },
  { word: 'pronunciation', phonetic: '/prəˌnʌnsiˈeɪʃn/', zh: 'n. 发音', pos: 'n.', rarity: 'R', level: 'CET4' },
];

const specs = WORDS.map((w, i) => ({
  id: 'ipa:' + w.word,
  word: w.word,
  phonetic: w.phonetic,
  zh: w.zh,
  pos: w.pos,
  level: w.level,
  rarity: w.rarity,
  difficulty: 50,
  ...(i === 0 ? {} : {}),
}));

const art = buildArt((w, h) => createCanvas(w, h), specs, 0, 'CET4 / CET6', 'L1');
if (!art) {
  console.log('buildArt failed');
  process.exit(1);
}

const COLS = 5;
const CW = 340;
const CH = 470;
const W = COLS * CW;
const H = 2 * CH + 90;
const c = createCanvas(W, H);
const g = c.getContext('2d');
g.fillStyle = '#f4f5fa';
g.fillRect(0, 0, W, H);
g.fillStyle = '#14141d';
g.font = '700 26px "Noto Sans CJK SC"';
g.textAlign = 'center';
g.textBaseline = 'middle';
g.fillText('音标字形验证：10 个含重音符 / 央元音 / 齿间音的词（走 buildArt 生产路径）', W / 2, 34);
g.font = '400 17px "Noto Sans CJK SC"';
g.fillStyle = 'rgba(20,20,30,.62)';
g.fillText('音标字体链 "DejaVu Sans","Noto Sans","Noto Sans CJK SC","PingFang SC",sans-serif；出现 □ 即为缺字', W / 2, 64);

for (let i = 0; i < WORDS.length; i++) {
  const col = i % COLS;
  const row = Math.floor(i / COLS);
  const x = col * CW + (CW - 300) / 2;
  const y = 90 + row * CH;
  const face = art.faces[i];
  if (face) g.drawImage(face, x, y, 300, 344);
  g.fillStyle = '#14141d';
  g.font = '600 15px "Noto Sans CJK SC"';
  g.textAlign = 'left';
  g.fillText(`${i + 1}. ${WORDS[i].word}`, x, y + 366);
  g.font = '400 15px "DejaVu Sans","Noto Sans CJK SC"';
  g.fillStyle = '#2b3ae0';
  g.fillText(WORDS[i].phonetic, x, y + 390);
  g.fillStyle = 'rgba(20,20,30,.55)';
  g.font = '400 13px "Noto Sans CJK SC"';
  g.fillText(WORDS[i].zh, x, y + 412);
}

writeFileSync(join(OUT, 'ipa-check.png'), c.toBuffer('image/png'));
console.log('saved', join(OUT, 'ipa-check.png'));
