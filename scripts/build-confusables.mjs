/**
 * 从真实词表生成易混词对（拼写 / 音标 / 词性 / 释义相似度）。
 *
 * 输入（只读，运行期不引用）：
 *   data-source/wordlists/KyleBing-CET4.jsonl
 *   data-source/wordlists/KyleBing-CET6.jsonl
 * 输出：
 *   miniprogram/pkg-study-master/data/confusables.ts
 *   data-source/confusables-report.json（规则参数、数量、抽样）
 *
 * 规则（人工复核口径，改规则需同步 README）：
 *   1. 同词性（translations[].type 有交集）；
 *   2. 拼写相似：长度差 ≤ 2 且 Levenshtein ≤ 2；
 *   3. 或音标相似 ≥ 0.75 且拼写距离 ≤ 4；
 *   4. 释义不能相同，也不能互相包含（否则 2 选 1 无唯一答案）；
 *   5. 综合分 = 0.7*拼写 + 0.3*音标，阈值 0.55；
 *   6. 排除形态变化、同音拼写变体、释义过于接近（Jaccard > 0.34）的词对；
 *   7. 每个词最多 2 个配对，避免题池过于集中；
 *   8. 只接受纯字母单词，id 与词库一致（cet4:/cet6:）。
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const SRC = path.join(ROOT, 'data-source', 'wordlists');
const OUT_TS = path.join(ROOT, 'miniprogram', 'pkg-study-master', 'data', 'confusables.ts');
const OUT_REPORT = path.join(ROOT, 'data-source', 'confusables-report.json');

const THRESHOLD = 0.55;
const MAX_PARTNERS = 2;
/** 题池上限：按分数取前 1,200 对，控制分包体积 */
const MAX_PAIRS = 1200;

function readJsonl(file) {
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

function posOf(item) {
  return Array.from(new Set((item.translations || []).map((t) => String(t.type || '').trim()).filter(Boolean)));
}

function zhOf(item) {
  return (item.translations || []).map((t) => t.translation).join('；');
}

function phoneticOf(item) {
  return String(item.us || item.uk || '')
    .toLowerCase()
    .replace(/[^a-zɡʃʒθðŋæɑɒɔəɜɪʊʌˈˌː']/g, '');
}

function lev(a, b, cap = 6) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  const prev = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    let last = prev[0];
    prev[0] = i;
    let rowMin = prev[0];
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, last + (a[i - 1] === b[j - 1] ? 0 : 1));
      last = tmp;
      if (prev[j] < rowMin) rowMin = prev[j];
    }
    if (rowMin > cap) return cap + 1;
  }
  return prev[b.length];
}

function sim(a, b) {
  const max = Math.max(a.length, b.length) || 1;
  return 1 - lev(a, b) / max;
}

function jaccard(a, b) {
  const A = new Set(a.replace(/[^\u4e00-\u9fa5]/g, '').split(''));
  const B = new Set(b.replace(/[^\u4e00-\u9fa5]/g, '').split(''));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const c of A) if (B.has(c)) inter += 1;
  return inter / (A.size + B.size - inter);
}

const cet4 = new Set();
const words = new Map();

for (const [level, file] of [
  ['cet4', 'KyleBing-CET4.jsonl'],
  ['cet6', 'KyleBing-CET6.jsonl'],
]) {
  for (const item of readJsonl(path.join(SRC, file))) {
    const w = String(item.word || '').trim().toLowerCase();
    if (!/^[a-z]+$/.test(w) || w.length < 4) continue;
    if (level === 'cet4') cet4.add(w);
    if (!words.has(w)) {
      words.set(w, { word: w, pos: posOf(item), zh: zhOf(item), ph: phoneticOf(item) });
    }
  }
}
for (const w of words.keys()) {
  if (cet4.has(w)) words.get(w).id = 'cet4:' + w;
}
for (const v of words.values()) {
  if (!v.id) v.id = 'cet6:' + v.word;
}

const list = Array.from(words.values()).sort((a, b) => (a.word < b.word ? -1 : 1));
const buckets = new Map();
for (const w of list) {
  const k = w.word.slice(0, 2);
  if (!buckets.has(k)) buckets.set(k, []);
  buckets.get(k).push(w);
}

const best = new Map();
const pairMap = new Map();

function consider(a, b) {
  if (a.id === b.id) return;
  const d = lev(a.word, b.word, 4);
  if (d === 0) return;
  const lenDiff = Math.abs(a.word.length - b.word.length);
  const ph = sim(a.ph, b.ph);
  const spell = 1 - d / Math.max(a.word.length, b.word.length);
  const samePos = a.pos.some((p) => b.pos.includes(p));
  if (!samePos) return;
  const similarForm = (lenDiff <= 2 && d <= 2) || (ph >= 0.75 && d <= 4);
  if (!similarForm) return;
  if (!a.zh || !b.zh || a.zh === b.zh) return;
  if (a.zh.includes(b.zh) || b.zh.includes(a.zh)) return;
  // 排除形态变化（america/american、statistic/statistics），不是辨析题
  if (a.word.startsWith(b.word) || b.word.startsWith(a.word)) return;
  // 排除同音拼写变体（paralyse/paralyze、offence/offense）
  if (a.ph && a.ph === b.ph) return;
  // 排除拼写变体（favorable/favourable、accessary/accessory）
  const normVar = (w) =>
    w
      .replace(/isation$/, 'ization')
      .replace(/ise$/, 'ize')
      .replace(/our/g, 'or')
      .replace(/yse$/, 'yze')
      .replace(/ae/g, 'e')
      .replace(/oe/g, 'e')
      .replace(/ll/g, 'l');
  if (normVar(a.word) === normVar(b.word)) return;
  const zh = jaccard(a.zh, b.zh);
  // 释义过于接近时 2 选 1 没有唯一答案
  if (zh > 0.34) return;
  const score = 0.7 * spell + 0.3 * ph;
  if (score < THRESHOLD) return;
  const key = [a.id, b.id].sort().join('|');
  if (pairMap.has(key)) return;
  const row = { a: a.id, b: b.id, pos: a.pos[0], score: Math.round(score * 100) / 100 };
  pairMap.set(key, row);
  for (const [self, other] of [
    [a, b],
    [b, a],
  ]) {
    const arr = best.get(self.id) || [];
    arr.push({ other: other.id, score: row.score, key });
    best.set(self.id, arr);
  }
}

for (const bucket of buckets.values()) {
  for (let i = 0; i < bucket.length; i++) {
    for (let j = i + 1; j < bucket.length; j++) consider(bucket[i], bucket[j]);
  }
}

// 每词最多保留 2 个搭档（分数高者优先），再回到 pairMap 过滤
const chosen = new Map();
for (const [id, arr] of best) {
  arr.sort((x, y) => y.score - x.score || (x.other < y.other ? -1 : 1));
  chosen.set(id, arr.slice(0, MAX_PARTNERS).map((x) => x.key));
}
const allowed = new Set();
for (const keys of chosen.values()) for (const k of keys) allowed.add(k);

const pairs = Array.from(pairMap.entries())
  .filter(([k]) => allowed.has(k))
  .map(([k, v]) => ({ ...v, key: k }))
  .sort((a, b) => b.score - a.score || (a.key < b.key ? -1 : 1));

const rows = pairs.slice(0, MAX_PAIRS).map((p, i) => ({
  id: 'c' + String(i + 1).padStart(3, '0'),
  a: p.a,
  b: p.b,
  pos: p.pos,
  score: p.score,
}));

const header = `/**
 * AUTO-GENERATED by scripts/build-confusables.mjs. 请勿手工编辑。
 * 来源：data-source/wordlists/KyleBing-CET4/CET6.jsonl（BSD-3-Clause）。
 * 规则：同词性 + 拼写/音标相似 + 释义不重复且不互相包含，阈值 0.55。
 * 题目只展示双侧词条的原始释义（运行时从分片读取），本文件只存 id 与分数。
 */
export interface ConfusablePair {
  id: string;
  a: string;
  b: string;
  /** 共同词性 */
  pos: string;
  /** 相似度 0-1 */
  score: number;
}

export const CONFUSABLE_PAIRS: ConfusablePair[] = ${JSON.stringify(rows, null, 2)};
`;
fs.writeFileSync(OUT_TS, header);

const covered = new Set();
for (const p of rows) {
  covered.add(p.a);
  covered.add(p.b);
}
const report = {
  generatedAt: new Date().toISOString(),
  threshold: THRESHOLD,
  maxPartners: MAX_PARTNERS,
  maxPairs: MAX_PAIRS,
  rule: '0.7*spelling + 0.3*phonetic; same POS; zh Jaccard <= 0.34; no morphological/homophone pairs',
  totalWords: list.length,
  candidates: pairs.length,
  pairs: rows.length,
  coveredWords: covered.size,
  samples: rows.slice(0, 8),
};
fs.writeFileSync(OUT_REPORT, JSON.stringify(report, null, 2) + '\n');

console.log(`[ok] 易混词对 ${rows.length} 对，覆盖 ${covered.size} 词（词表 ${list.length}）`);
console.log('     抽样：' + rows.slice(0, 5).map((p) => `${p.a}=${p.b}(${p.score})`).join(' '));
