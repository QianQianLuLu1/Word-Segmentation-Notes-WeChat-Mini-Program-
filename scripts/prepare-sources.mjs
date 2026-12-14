#!/usr/bin/env node
/**
 * 从 ECDICT 完整 CSV 抽取本词库所需的子集（词频 / 音标 / 词性）。
 *
 * 用法：
 *   node scripts/prepare-sources.mjs
 *
 * 输入：data-source/ecdict/ecdict.csv（66MB，不入库，见 SOURCES.md）
 * 输出：data-source/ecdict/ecdict-cet.csv（仅含 CET 词条，随仓库分发）
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const DS = join(ROOT, 'data-source');
const FULL = join(DS, 'ecdict', 'ecdict.csv');
const OUT = join(DS, 'ecdict', 'ecdict-cet.csv');

if (!existsSync(FULL)) {
  console.error('[fail] 缺少 ' + FULL + '，请先运行 scripts/fetch-sources.sh');
  process.exit(1);
}

const WORD_RE = /^[a-z][a-z'\-]*$/;

function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else quoted = false;
      } else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

const want = new Set();
for (const file of ['KyleBing-CET4.jsonl', 'KyleBing-CET6.jsonl']) {
  const path = join(DS, 'wordlists', file);
  if (!existsSync(path)) {
    console.error('[fail] 缺少 ' + path);
    process.exit(1);
  }
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const word = String(JSON.parse(line).word || '').trim().toLowerCase();
    if (WORD_RE.test(word)) want.add(word);
  }
}

const text = readFileSync(FULL, 'utf8');
const lines = text.split('\n');
const header = parseCsvLine(lines[0]);
const col = (name) => header.indexOf(name);
const iWord = col('word');
const iPhone = col('phonetic');
const iBnc = col('bnc');
const iFrq = col('frq');
const iPos = col('pos');

const found = new Map();
for (let i = 1; i < lines.length; i++) {
  if (!lines[i].trim()) continue;
  const cols = parseCsvLine(lines[i]);
  const key = String(cols[iWord] || '').toLowerCase();
  if (!want.has(key) || found.has(key)) continue;
  found.set(key, [key, cols[iPhone] || '', Number(cols[iBnc]) || 0, Number(cols[iFrq]) || 0, cols[iPos] || '']);
}

const rows = Array.from(found.keys())
  .sort()
  .map((k) => found.get(k));
const csv = ['word,phonetic,bnc,frq,pos']
  .concat(rows.map((r) => r.map((v) => (/[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : v)).join(',')))
  .join('\n');
writeFileSync(OUT, csv + '\n', 'utf8');
console.log(`[ok] ecdict-cet.csv  ${rows.length} 行（目标词 ${want.size}）`);
