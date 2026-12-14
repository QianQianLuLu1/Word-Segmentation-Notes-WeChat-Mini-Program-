#!/usr/bin/env node
/**
 * 静态校验（无第三方依赖）：
 * 1) 用 Node 内置 stripTypeScriptTypes 去掉类型后做语法检查；
 * 2) 校验所有相对 import 的目标文件真实存在（防跨目录引用写错）。
 * 注意：这里只做语法与引用检查，不做完整类型检查（不引入 typescript 依赖）。
 */
import { readFileSync, readdirSync, statSync, writeFileSync, unlinkSync, existsSync } from 'node:fs';
import { join, dirname, resolve, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const MP = join(ROOT, 'miniprogram');

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else if (name.endsWith('.ts')) out.push(full);
  }
  return out;
}

const files = walk(MP).sort();
let syntaxFail = 0;
let importFail = 0;

for (const file of files) {
  const rel = relative(ROOT, file);
  const src = readFileSync(file, 'utf8');

  if (!file.endsWith('.d.ts')) {
    let js = '';
    try {
      js = stripTypeScriptTypes(src, { mode: 'strip' });
    } catch (err) {
      console.error(`[syntax] ${rel}: ${err.message}`);
      syntaxFail += 1;
      continue;
    }
    const tmp = join(tmpdir(), `chaiciji-${process.pid}-${files.indexOf(file)}.mjs`);
    writeFileSync(tmp, js, 'utf8');
    try {
      execFileSync(process.execPath, ['--check', tmp], { stdio: 'pipe' });
    } catch (err) {
      console.error(`[syntax] ${rel}: ${String(err.stderr || err.message).split('\n')[0]}`);
      syntaxFail += 1;
    } finally {
      try {
        unlinkSync(tmp);
      } catch (e) {
        // ignore
      }
    }
  }

  const re = /(?:from\s+|import\s*\(\s*|require\s*\(\s*)['"]([^'"]+)['"]/g;
  let m;
  while ((m = re.exec(src))) {
    const spec = m[1];
    if (!spec.startsWith('.')) continue;
    const base = resolve(dirname(file), spec);
    const candidates = [base, base + '.ts', base + '.js', join(base, 'index.ts'), join(base, 'index.js')];
    if (!candidates.some((p) => existsSync(p))) {
      console.error(`[import] ${rel}: 无法解析 ${spec}`);
      importFail += 1;
    }
  }
}

console.log(`扫描 ${files.length} 个 .ts 文件：语法错误 ${syntaxFail}，引用错误 ${importFail}`);
if (syntaxFail || importFail) process.exit(1);
console.log('静态校验通过');
