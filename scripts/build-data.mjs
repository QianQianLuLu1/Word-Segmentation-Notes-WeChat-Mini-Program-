#!/usr/bin/env node
/**
 * 词库构建脚本（完整 CET-4 / CET-6）
 *
 * 输入（原始文件，见 data-source/SOURCES.md）：
 *   data-source/wordlists/KyleBing-CET4.jsonl   BSD-3-Clause
 *   data-source/wordlists/KyleBing-CET6.jsonl   BSD-3-Clause
 *   data-source/ecdict/ecdict-cet.csv           MIT（词频/音标兜底；由 ecdict.csv 抽取）
 *
 * 产出：
 *   miniprogram/pkg-data-<shard>/shards/<shard>.ts   7 个字母分片（分包）
 *   miniprogram/data/index.ts                        主包索引（词表 + 稀有度编码 + 计数）
 *   miniprogram/data/seed.ts                         主包种子卡 300 张（按词频前 300）
 *   data-source/build-report.json                    逐词 rank/score/rarity（测试与审计用）
 *   data-source/build-summary.json                   词数、稀有度分布、分片体积、缺失字段统计
 *
 * 稀有度规则（已锁定）：
 *   score = 0.55 * norm(freqRank) + 0.25 * (CET6 ? 1 : 0) + 0.20 * min(len(word), 12) / 12
 *   norm(freqRank) = 1 - 1 / ln(freqRank + 2)
 *   按 score 升序取分位：0-30% N，30-65% R，65-92% SR，92-100% SSR
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const DS = join(ROOT, 'data-source');
const OUT = join(ROOT, 'miniprogram');

const RARITY = ['N', 'R', 'SR', 'SSR'];
const CODE = { N: 'n', R: 'r', SR: 's', SSR: 'x' };
const QUANTILES = [0.3, 0.65, 0.92];
const MISSING_RANK = 60000;
const WORD_RE = /^[a-z][a-z'\-]*$/;
/** 主包种子卡：按词频 rank 取前 SEED_COUNT 词 */
const SEED_COUNT = 300;
const SEED_MAX_BYTES = 120 * 1024;

const SHARDS = [
  { level: 'CET4', name: 'cet4-a-c', pkg: 'pkg-data-cet4-a-c', from: 'a', to: 'c' },
  { level: 'CET4', name: 'cet4-d-l', pkg: 'pkg-data-cet4-d-l', from: 'd', to: 'l' },
  { level: 'CET4', name: 'cet4-m-r', pkg: 'pkg-data-cet4-m-r', from: 'm', to: 'r' },
  { level: 'CET4', name: 'cet4-s-z', pkg: 'pkg-data-cet4-s-z', from: 's', to: 'z' },
  { level: 'CET6', name: 'cet6-a-f', pkg: 'pkg-data-cet6-a-f', from: 'a', to: 'f' },
  { level: 'CET6', name: 'cet6-g-p', pkg: 'pkg-data-cet6-g-p', from: 'g', to: 'p' },
  { level: 'CET6', name: 'cet6-q-z', pkg: 'pkg-data-cet6-q-z', from: 'q', to: 'z' },
];

const POS_MAP = {
  n: 'n.',
  v: 'v.',
  vt: 'v.',
  vi: 'v.',
  adj: 'adj.',
  adv: 'adv.',
  prep: 'prep.',
  pron: 'pron.',
  num: 'num.',
  conj: 'conj.',
  int: 'int.',
  art: 'art.',
  aux: 'aux.',
  abbr: 'abbr.',
};

function scoreOf(word, level, rank) {
  const norm = 1 - 1 / Math.log(rank + 2);
  const len = Math.min(Array.from(word).length, 12) / 12;
  return 0.55 * norm + 0.25 * (level === 'CET6' ? 1 : 0) + 0.2 * len;
}

function normPos(type) {
  if (!type) return '—';
  const first = String(type)
    .toLowerCase()
    .split(/[&,/\s]+/)
    .filter(Boolean)[0];
  return POS_MAP[first] || '—';
}

function cleanZh(translations) {
  const parts = [];
  for (const t of translations || []) {
    const text = String(t.translation || '')
      .replace(/\s+/g, ' ')
      .trim();
    if (text && parts.indexOf(text) < 0) parts.push(text);
    if (parts.length >= 4) break;
  }
  let zh = parts.join('；');
  if (zh.length > 90) zh = zh.slice(0, 89) + '…';
  return zh;
}

function pickExample(sentences, word) {
  const list = (sentences || []).filter((s) => s && typeof s.sentence === 'string');
  if (!list.length) return '';
  const token = new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
  const good = list.filter((s) => {
    const n = s.sentence.trim().split(/\s+/).length;
    return n >= 4 && n <= 24 && token.test(s.sentence);
  });
  const picked = good.length ? good[0] : list[0];
  return picked.sentence.replace(/\s+/g, ' ').trim();
}

function normPhonetic(raw) {
  const text = String(raw || '').trim();
  if (!text) return '';
  if (text.startsWith('/') && text.endsWith('/')) return text;
  return `/${text.replace(/^\[|\]$/g, '')}/`;
}

function loadJsonl(path, level, map, stats) {
  if (!existsSync(path)) {
    console.error(`[fail] 缺少词表源文件：${path}`);
    process.exit(1);
  }
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const obj = JSON.parse(line);
    const word = String(obj.word || '').trim().toLowerCase();
    if (!WORD_RE.test(word)) {
      stats.skippedNonWord += 1;
      continue;
    }
    if (map.has(word)) {
      stats.duplicate += 1;
      continue;
    }
    map.set(word, { word, level, raw: obj });
  }
  return map;
}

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
        } else {
          quoted = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function loadEcdict() {
  const path = join(DS, 'ecdict', 'ecdict-cet.csv');
  if (!existsSync(path)) {
    console.error('[fail] 缺少 data-source/ecdict/ecdict-cet.csv，请先运行 scripts/prepare-sources.mjs');
    process.exit(1);
  }
  const out = new Map();
  const lines = readFileSync(path, 'utf8').split('\n');
  const header = parseCsvLine(lines[0]);
  const idx = { word: header.indexOf('word'), phonetic: header.indexOf('phonetic'), bnc: header.indexOf('bnc'), frq: header.indexOf('frq'), pos: header.indexOf('pos') };
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    const cols = parseCsvLine(lines[i]);
    const word = cols[idx.word];
    if (!word) continue;
    out.set(word, {
      phonetic: cols[idx.phonetic] || '',
      bnc: Number(cols[idx.bnc]) || 0,
      frq: Number(cols[idx.frq]) || 0,
      pos: cols[idx.pos] || '',
    });
  }
  return out;
}

function toShardTs(shard, items, posDict) {
  const rows = items.map((it) => {
    const tuple = [
      JSON.stringify(it.word),
      JSON.stringify(it.phonetic),
      posDict.indexOf(it.pos),
      JSON.stringify(it.zh),
      JSON.stringify(it.example),
      Math.round(it.score * 100),
      RARITY.indexOf(it.rarity),
      it.level === 'CET6' ? 1 : 0,
    ];
    return `    [${tuple.join(', ')}]`;
  });
  return `// AUTO-GENERATED by scripts/build-data.mjs. 请勿手工编辑。
// level=${shard.level} shard=${shard.name} words=${items.length}
import type { CompactShard } from '../../models/word';

export const SHARD: CompactShard = {
  v: 1,
  level: ${JSON.stringify(shard.level)},
  shard: ${JSON.stringify(shard.name)},
  fields: ["w", "p", "ps", "zh", "ex", "diff", "r", "lv"],
  pos: ${JSON.stringify(posDict)},
  rarity: ${JSON.stringify(RARITY)},
  words: [
${rows.join(',\n')}
  ],
};

export default SHARD;
`;
}

function toSeedTs(items, posDict) {
  const rows = items.map((it) => {
    const tuple = [
      JSON.stringify(it.word),
      JSON.stringify(it.phonetic),
      posDict.indexOf(it.pos),
      JSON.stringify(it.zh),
      JSON.stringify(it.example),
      Math.round(it.score * 100),
      RARITY.indexOf(it.rarity),
      it.level === 'CET6' ? 1 : 0,
    ];
    return `    [${tuple.join(', ')}]`;
  });
  return `// AUTO-GENERATED by scripts/build-data.mjs. 请勿手工编辑。
// 种子卡：按词频 rank 取前 ${SEED_COUNT} 词。
// 与分包同 CompactShard schema、同 id、同稀有度，供离线首启兜底。
import type { CompactShard } from '../models/word';

export const SEED_COUNT = ${items.length};

export const SEED_SHARD: CompactShard = {
  v: 1,
  level: "MIXED",
  shard: "seed",
  fields: ["w", "p", "ps", "zh", "ex", "diff", "r", "lv"],
  pos: ${JSON.stringify(posDict)},
  rarity: ${JSON.stringify(RARITY)},
  words: [
${rows.join(',\n')}
  ],
};

export default SEED_SHARD;
`;
}

function main() {
  const sampleOnly = process.argv.includes('--sample');
  if (sampleOnly) {
    console.log('[info] 已改为完整词库管线，--sample 参数不再生成样例分片。');
  }

  const map = new Map();
  const stats = { skippedNonWord: 0, duplicate: 0 };
  loadJsonl(join(DS, 'wordlists', 'KyleBing-CET4.jsonl'), 'CET4', map, stats);
  const cet4Count = map.size;
  loadJsonl(join(DS, 'wordlists', 'KyleBing-CET6.jsonl'), 'CET6', map, stats);
  const totalCount = map.size;
  console.log(`[src] CET4=${cet4Count} CET6新增=${totalCount - cet4Count} 合计=${totalCount}（跳过非单词 ${stats.skippedNonWord}，重复 ${stats.duplicate}）`);

  const ecdict = loadEcdict();
  const entries = [];
  const missing = { example: 0, phonetic: 0, pos: 0, freq: 0, ecdict: 0 };
  const dropped = { noPhonetic: [] };

  for (const { word, level, raw } of map.values()) {
    const ed = ecdict.get(word);
    if (!ed) missing.ecdict += 1;

    let phonetic = normPhonetic(raw.us || raw.uk);
    if (!phonetic && ed) phonetic = normPhonetic(ed.phonetic);
    if (!phonetic) {
      // 无音标的词条直接剔除（不编造），在构建报告中列出
      dropped.noPhonetic.push(word);
      continue;
    }

    const posList = (raw.translations || []).map((t) => normPos(t.type)).filter((p) => p !== '—');
    let pos = posList[0] || '—';
    if (pos === '—' && ed && ed.pos) pos = normPos(String(ed.pos).split(':')[0]);
    if (pos === '—') missing.pos += 1;

    const zh = cleanZh(raw.translations);
    if (!zh) {
      console.error(`[fail] ${word} 缺少中文释义，源数据异常`);
      process.exit(1);
    }

    const example = pickExample(raw.sentences, word);
    if (!example) missing.example += 1;

    let rank = 0;
    if (ed && ed.frq > 0) rank = ed.frq;
    else if (ed && ed.bnc > 0) rank = ed.bnc;
    else {
      rank = MISSING_RANK;
      missing.freq += 1;
    }

    entries.push({
      id: `${level.toLowerCase()}:${word}`,
      word,
      level,
      phonetic,
      pos,
      zh,
      example,
      rank,
      score: scoreOf(word, level, rank),
    });
  }

  const sorted = entries.slice().sort((a, b) => a.score - b.score || a.word.localeCompare(b.word));
  const cet4Entries = entries.filter((it) => it.level === 'CET4').length;
  const cuts = QUANTILES.map((q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))].score);
  for (const it of entries) {
    it.rarity = it.score <= cuts[0] ? 'N' : it.score <= cuts[1] ? 'R' : it.score <= cuts[2] ? 'SR' : 'SSR';
  }

  const posDict = [];
  for (const it of entries) if (posDict.indexOf(it.pos) < 0) posDict.push(it.pos);

  // A12：按词频 rank 取前 300 词作为主包种子卡（同 schema / id / 稀有度）
  const seedItems = entries
    .slice()
    .sort((a, b) => a.rank - b.rank || a.word.localeCompare(b.word))
    .slice(0, SEED_COUNT);
  if (seedItems.length !== SEED_COUNT) {
    console.error(`[fail] 种子卡数量不足：期望 ${SEED_COUNT}，实际 ${seedItems.length}`);
    process.exit(1);
  }
  const seedFile = join(OUT, 'data', 'seed.ts');
  writeFileSync(seedFile, toSeedTs(seedItems, posDict), 'utf8');
  const seedBytes = statSync(seedFile).size;
  if (seedBytes > SEED_MAX_BYTES) {
    console.error(`[fail] data/seed.ts ${(seedBytes / 1024).toFixed(1)}KB 超过 ${SEED_MAX_BYTES / 1024}KB 上限`);
    process.exit(1);
  }
  const seedRarity = { N: 0, R: 0, SR: 0, SSR: 0 };
  for (const it of seedItems) seedRarity[it.rarity] += 1;
  console.log(`[ok] data/seed.ts  ${seedItems.length} 张  ${(seedBytes / 1024).toFixed(1)}KB  N/R/SR/SSR=${seedRarity.N}/${seedRarity.R}/${seedRarity.SR}/${seedRarity.SSR}`);

  const indexShards = [];
  const summaryShards = [];
  const dist = { N: 0, R: 0, SR: 0, SSR: 0 };

  for (const shard of SHARDS) {
    const items = entries
      .filter((it) => it.level === shard.level && it.word[0] >= shard.from && it.word[0] <= shard.to)
      .sort((a, b) => a.word.localeCompare(b.word));
    if (!items.length) {
      console.error(`[fail] 分片 ${shard.name} 为空，字母区间或词表异常`);
      process.exit(1);
    }
    const dir = join(OUT, shard.pkg, 'shards');
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `${shard.name}.ts`);
    writeFileSync(file, toShardTs(shard, items, posDict), 'utf8');

    const counts = { N: 0, R: 0, SR: 0, SSR: 0 };
    const codes = [];
    for (const it of items) {
      counts[it.rarity] += 1;
      dist[it.rarity] += 1;
      codes.push(CODE[it.rarity]);
    }

    const bytes = statSync(file).size;
    indexShards.push({
      name: shard.name,
      level: shard.level,
      range: `${shard.from}-${shard.to}`,
      pkg: shard.pkg,
      words: items.length,
      rarity: [counts.N, counts.R, counts.SR, counts.SSR],
      codes: codes.join(''),
      list: items.map((it) => it.word).join('\n'),
    });
    summaryShards.push({ name: shard.name, level: shard.level, pkg: shard.pkg, words: items.length, bytes, rarity: counts });
    console.log(`[ok] ${shard.pkg}/shards/${shard.name}.ts  ${items.length} 词  ${(bytes / 1024).toFixed(1)}KB`);
  }

  const indexCode = `// AUTO-GENERATED by scripts/build-data.mjs. 请勿手工编辑。
import type { Level } from '../models/word';

export interface ShardIndex {
  name: string;
  level: Level;
  range: string;
  pkg: string;
  words: number;
  /** [N, R, SR, SSR] 词数 */
  rarity: [number, number, number, number];
  /** 每词一个字符：n=N r=R s=SR x=SSR */
  codes: string;
  /** 该分片的全部词，换行分隔（不含 level 前缀，运行时拼 id） */
  list: string;
}

export const TOTAL_WORDS = ${entries.length};
export const RARITY_CUTS = ${JSON.stringify(cuts)};

export const SHARDS: ShardIndex[] = ${JSON.stringify(indexShards, null, 2)};

export function shardByName(name: string): ShardIndex | null {
  for (const s of SHARDS) if (s.name === name) return s;
  return null;
}

/** 由 id 推导分片名（level + 首字母），避免为每个词存映射 */
export function shardNameOf(id: string): string | null {
  const word = id.slice(id.indexOf(':') + 1);
  const level = id.slice(0, id.indexOf(':'));
  const first = word.charAt(0);
  for (const s of SHARDS) {
    if (s.level.toLowerCase() !== level) continue;
    const [from, to] = s.range.split('-');
    if (first >= from && first <= to) return s.name;
  }
  return null;
}
`;
  writeFileSync(join(OUT, 'data', 'index.ts'), indexCode, 'utf8');
  const indexBytes = statSync(join(OUT, 'data', 'index.ts')).size;

  // 报告是入库产物，不写 generatedAt / 时间戳：否则每次 build:data（含 npm run verify）
  // 都会弄脏工作区，且产物字节不可复现。来源版本已由 sources 里的 commit 固定。
  const report = {
    sources: {
      wordlists: 'KyleBing/english-vocabulary@731240a848dca14e2cf17510f384312b788863c1',
      ecdict: 'skywind3000/ECDICT@39cfb9672c0906b63569e0453c2e6abfb9ab182a',
    },
    formula: 'score = 0.55*(1-1/ln(rank+2)) + 0.25*CET6 + 0.20*min(len,12)/12',
    quantiles: QUANTILES,
    cuts,
    total: entries.length,
    cet4: cet4Entries,
    cet6: entries.length - cet4Entries,
    rarity: dist,
    missing,
    dropped,
    shards: summaryShards,
    seed: { count: seedItems.length, bytes: seedBytes, rarity: seedRarity },
    indexBytes,
    words: entries.map((it) => ({
      id: it.id,
      rank: it.rank,
      score: it.score,
      r: it.rarity,
      s: shardNameOfSafe(it),
    })),
  };
  writeFileSync(join(DS, 'build-report.json'), JSON.stringify(report, null, 1), 'utf8');
  writeFileSync(
    join(DS, 'build-summary.json'),
    JSON.stringify({ total: entries.length, cet4: cet4Entries, cet6: entries.length - cet4Entries, dist, missing, dropped, shards: summaryShards, seed: { count: seedItems.length, bytes: seedBytes, rarity: seedRarity }, indexBytes }, null, 2),
    'utf8',
  );

  const totalBytes = summaryShards.reduce((s, x) => s + x.bytes, 0);
  console.log(`[ok] data/index.ts  ${entries.length} 词  ${(indexBytes / 1024).toFixed(1)}KB`);
  console.log(`[ok] 稀有度 N=${dist.N} R=${dist.R} SR=${dist.SR} SSR=${dist.SSR}`);
  console.log(`[ok] 分片合计 ${(totalBytes / 1024).toFixed(1)}KB（不含索引）`);
  console.log(`[stat] 缺例句=${missing.example} 未知词性=${missing.pos} 缺词频=${missing.freq} 不在ECDICT=${missing.ecdict}`);
  if (dropped.noPhonetic.length) console.log(`[drop] 无音标剔除 ${dropped.noPhonetic.length} 个：${dropped.noPhonetic.join(', ')}`);
  console.log('[done] 词库构建完成');
}

function shardNameOfSafe(it) {
  for (const s of SHARDS) {
    if (s.level !== it.level) continue;
    if (it.word[0] >= s.from && it.word[0] <= s.to) return s.name;
  }
  return '';
}

main();
