#!/usr/bin/env node
/**
 * 体积门禁：主包 / 单个分包 / 全部分包 三段校验（方案 3.3 / 13.2）。
 * 用法：node tools/check-size.mjs
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const MP = join(ROOT, 'miniprogram');
const MB = 1024 * 1024;
const MAIN_LIMIT = 2 * MB;
const SUB_LIMIT = 2 * MB;
const TOTAL_LIMIT = 20 * MB;
const SINGLE_FILE_LIMIT = 150 * 1024;

const appJson = JSON.parse(readFileSync(join(MP, 'app.json'), 'utf8'));
const subRoots = (appJson.subpackages || []).map((p) => p.root.replace(/\/$/, ''));

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      if (name === 'node_modules') continue;
      walk(full, out);
    } else {
      out.push({ path: full, size: st.size });
    }
  }
  return out;
}

const files = walk(MP);
const buckets = { main: [] };
for (const root of subRoots) buckets[root] = [];

for (const file of files) {
  const rel = relative(MP, file.path).split('\\').join('/');
  const root = subRoots.find((r) => rel.startsWith(r + '/'));
  const key = root || 'main';
  if (!buckets[key]) buckets[key] = [];
  buckets[key].push({ ...file, rel });
}

function sum(list) {
  return list.reduce((s, f) => s + f.size, 0);
}

function fmt(bytes) {
  return `${(bytes / MB).toFixed(3)} MB (${bytes} B)`;
}

console.log('=== 分包体积报告 ===');
let total = 0;
let failed = false;
const rows = [];

for (const key of Object.keys(buckets)) {
  const bytes = sum(buckets[key]);
  total += bytes;
  const isMain = key === 'main';
  const limit = isMain ? MAIN_LIMIT : SUB_LIMIT;
  const ok = bytes <= limit;
  if (!ok) failed = true;
  rows.push({ key, bytes, limit, ok });
  console.log(`${isMain ? '[主包]' : '[分包]'} ${key.padEnd(20)} ${fmt(bytes)}  上限 ${(limit / MB).toFixed(0)} MB  ${ok ? 'OK' : 'FAIL'}`);
}

console.log(`[合计] ${fmt(total)}  上限 ${TOTAL_LIMIT / MB} MB  ${total <= TOTAL_LIMIT ? 'OK' : 'FAIL'}`);
if (total > TOTAL_LIMIT) failed = true;

const bigMain = buckets.main.filter((f) => f.size > SINGLE_FILE_LIMIT);
if (bigMain.length) {
  failed = true;
  console.log('[FAIL] 主包存在 >150KB 的单文件：');
  for (const f of bigMain) console.log(`  - ${f.rel} ${(f.size / 1024).toFixed(1)} KB`);
}

const budgetMain = 1.15 * MB;
if (sum(buckets.main) > budgetMain) {
  console.log(`[warn] 主包 ${fmt(sum(buckets.main))} 超过方案预算 1.00 MB 警戒线 1.15 MB`);
}

const forbidden = files.filter(
  (f) =>
    /\.(png|jpg|jpeg|gif|webp|mp3|wav|ttf|otf)$/i.test(f.path) &&
    !/(pkg-audio-a|pkg-audio-b)[\\/]audio[\\/]/.test(f.path),
);
if (forbidden.length) {
  console.log('[warn] 发现音频/图片等二进制资源（音频分包内的 mp3 已单独统计，不再逐条列出）：');
  for (const f of forbidden.slice(0, 20)) console.log(`  - ${relative(MP, f.path)} ${(f.size / 1024).toFixed(1)} KB`);
}

const docsDir = join(ROOT, 'docs', 'visual-prototype');
if (existsSync(docsDir)) {
  console.log('[docs] docs/visual-prototype 位于 miniprogram/ 之外，只作参考预览，不计入主包 / 分包');
}

if (failed) {
  console.error('体积门禁失败');
  process.exit(1);
}
console.log('体积门禁通过');
