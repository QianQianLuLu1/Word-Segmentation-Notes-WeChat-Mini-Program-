#!/usr/bin/env node
/**
 * 开发者工具导入前的静态门禁（零第三方依赖，除类型检查外不联网）。
 *
 * 覆盖：
 * 1) app.json：页面 / 分包路径与五类文件、重复注册、tabBar、usingComponents、preloadRule、sitemap；
 * 2) WXML：标签闭合、{{ }} 表达式基本语法、事件名与处理函数、import/include 路径；
 * 3) WXSS：花括号、@import、url() 本地资源与远程链接；
 * 4) 离线：运行时代码不得出现 wx.request / uploadFile / downloadFile / connectSocket / wx.cloud.* / http(s) 外链
 *    （扫描前先抹掉注释，避免文档或注释里提到的接口名被误判）；
 * 5) 分包异步化：require.async 必须是字面量、目标存在且位于分包内，并与词库索引 / 音频 manifest 对齐；
 * 6) 页面样式引用：WXML 中静态 class 是否在 app.wxss 或页面 wxss 中有定义（缺失仅告警）。
 *
 * 构建脚本（scripts/、tools/）与 data-source/ 不在扫描范围内，允许出现外链。
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const MP = join(ROOT, 'miniprogram');
const MB = 1024 * 1024;

const errors = [];
const warnings = [];
const notes = [];
let errorCount = 0;
let warnCount = 0;

function fail(section, message) {
  errorCount += 1;
  errors.push(`[${section}] ${message}`);
}

function warn(section, message) {
  warnCount += 1;
  warnings.push(`[${section}] ${message}`);
}

function note(message) {
  notes.push(message);
}

function rel(file) {
  return relative(ROOT, file).split('\\').join('/');
}

function isDir(p) {
  try {
    return statSync(p).isDirectory();
  } catch (e) {
    return false;
  }
}

function isFile(p) {
  try {
    return statSync(p).isFile();
  } catch (e) {
    return false;
  }
}

function read(file) {
  return readFileSync(file, 'utf8');
}

function walk(dir, out = []) {
  if (!isDir(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.git') continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

function lineOf(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i += 1) {
    if (text[i] === '\n') line += 1;
  }
  return line;
}

function stripWxssComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
}

/** 屏蔽单行注释，保留长度与行号；`http://`、`https://` 里的 `//` 不算注释起点 */
function maskLineComment(line) {
  for (let i = 0; i < line.length - 1; i += 1) {
    if (line[i] !== '/' || line[i + 1] !== '/') continue;
    if (i > 0 && line[i - 1] === ':') {
      i += 1;
      continue;
    }
    return line.slice(0, i) + ' '.repeat(line.length - i);
  }
  return line;
}

/**
 * 离线门禁专用：把注释内容抹成空格（保留行号），避免注释 / 文档里提到的 API 名被误判成真实调用。
 * 同时处理块注释、WXML 注释与单行注释。
 */
function stripComments(src) {
  const masked = src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
  return masked.split('\n').map(maskLineComment).join('\n');
}

function parseJson(file, section) {
  try {
    return JSON.parse(read(file));
  } catch (e) {
    fail(section, `${rel(file)} 不是合法 JSON：${e.message}`);
    return null;
  }
}

/* ------------------------------------------------------------------ *
 * 1. app.json 与页面注册
 * ------------------------------------------------------------------ */
const appJsonPath = join(MP, 'app.json');
if (!isFile(appJsonPath)) {
  fail('app.json', 'miniprogram/app.json 不存在');
}

const app = isFile(appJsonPath) ? parseJson(appJsonPath, 'app.json') : null;
const mainPages = Array.isArray(app && app.pages) ? app.pages.slice() : [];
const subpackages = Array.isArray(app && app.subpackages)
  ? app.subpackages
  : Array.isArray(app && app.subPackages)
    ? app.subPackages
    : [];

const pkgRoots = [];
const registered = new Map(); // 页面完整路径 -> 来源
for (const page of mainPages) {
  if (typeof page !== 'string' || !page) {
    fail('app.json', `pages 中存在非法页面路径：${JSON.stringify(page)}`);
    continue;
  }
  if (registered.has(page)) fail('app.json', `页面重复注册：${page}`);
  registered.set(page, 'main');
}

for (const sub of subpackages) {
  if (!sub || typeof sub.root !== 'string' || !sub.root) {
    fail('app.json', `subpackages 中存在缺少 root 的项：${JSON.stringify(sub)}`);
    continue;
  }
  const root = sub.root.replace(/^\/+|\/+$/g, '');
  if (sub.root !== root) fail('app.json', `分包 root 不应以 / 开头或结尾：${sub.root}`);
  if (pkgRoots.includes(root)) fail('app.json', `分包 root 重复：${root}`);
  if (!isDir(join(MP, root))) fail('app.json', `分包目录不存在：${root}`);
  pkgRoots.push(root);

  if (!Array.isArray(sub.pages) || sub.pages.length === 0) {
    fail('app.json', `分包 ${root} 的 pages 为空`);
    continue;
  }
  for (const p of sub.pages) {
    if (typeof p !== 'string' || !p) {
      fail('app.json', `分包 ${root} 存在非法页面路径：${JSON.stringify(p)}`);
      continue;
    }
    const full = `${root}/${p}`;
    if (registered.has(full)) fail('app.json', `页面重复注册：${full}（${registered.get(full)} 与分包 ${root}）`);
    registered.set(full, root);
  }
}

for (const a of pkgRoots) {
  for (const b of pkgRoots) {
    if (a !== b && b.startsWith(a + '/')) {
      fail('app.json', `分包 ${b} 嵌套在 ${a} 内，微信不允许`);
    }
  }
}

const pageFileProblems = [];
for (const [page, from] of registered) {
  const base = join(MP, page);
  const script = ['.ts', '.js'].filter((ext) => isFile(base + ext));
  if (script.length === 0) pageFileProblems.push(`${page}（${from}）：缺少 .ts/.js`);
  for (const ext of ['.json', '.wxml', '.wxss']) {
    if (!isFile(base + ext)) pageFileProblems.push(`${page}（${from}）：缺少 ${ext}`);
  }
  if (script.length > 1) warn('app.json', `${page} 同时存在 .ts 与 .js，确认不会重复编译`);
}
for (const p of pageFileProblems) fail('页面文件', p);

if (app) {
  if (!app.sitemapLocation) warn('app.json', '未配置 sitemapLocation');
  else if (!isFile(join(MP, app.sitemapLocation))) fail('app.json', `sitemapLocation 指向的文件不存在：${app.sitemapLocation}`);
  if (!app.window) warn('app.json', '未配置 window');
}

/* -------------------------- tabBar -------------------------- */
let tabBarIconCount = 0;
if (app && app.tabBar) {
  const list = Array.isArray(app.tabBar.list) ? app.tabBar.list : [];
  if (list.length < 2) fail('tabBar', `tabBar.list 至少需要 2 项，当前 ${list.length}`);
  if (list.length > 5) fail('tabBar', `tabBar.list 最多 5 项，当前 ${list.length}`);
  const seenTab = new Set();
  for (const item of list) {
    if (!item || typeof item.pagePath !== 'string') {
      fail('tabBar', `tabBar.list 存在缺少 pagePath 的项：${JSON.stringify(item)}`);
      continue;
    }
    if (seenTab.has(item.pagePath)) fail('tabBar', `tabBar 页面重复：${item.pagePath}`);
    seenTab.add(item.pagePath);
    if (!mainPages.includes(item.pagePath)) {
      fail('tabBar', `tabBar 页面 ${item.pagePath} 未在 app.json pages 中注册（tabBar 页面必须在主包）`);
    }
    if (!item.text) warn('tabBar', `tabBar 页面 ${item.pagePath} 没有 text`);
    for (const key of ['iconPath', 'selectedIconPath']) {
      if (!item[key]) continue;
      tabBarIconCount += 1;
      const iconPath = join(MP, item[key]);
      if (!isFile(iconPath)) {
        fail('tabBar', `${item.pagePath} 的 ${key} 不存在：${item[key]}`);
        continue;
      }
      const size = statSync(iconPath).size;
      if (size > 40 * 1024) fail('tabBar', `${item[key]} 体积 ${(size / 1024).toFixed(1)}KB 超过 40KB`);
      if (!/\.(png|jpe?g)$/i.test(item[key])) fail('tabBar', `${item[key]} 不是 png/jpg`);
      const buf = readFileSync(iconPath);
      if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
        const w = buf.readUInt32BE(16);
        const h = buf.readUInt32BE(20);
        if (w !== 81 || h !== 81) warn('tabBar', `${item[key]} 尺寸 ${w}×${h}，官方建议 81×81`);
      }
    }
  }
  if (tabBarIconCount === 0) note('tabBar 未配置图标（纯文字模式，微信允许）；如后续补充图标，门禁会校验存在性与 ≤40KB。');
} else if (app) {
  warn('tabBar', '未配置 tabBar');
}

/* --------------------- usingComponents --------------------- */
function checkUsingComponents(jsonFile, json, depth = 0) {
  if (!json || depth > 5) return;
  const uc = json.usingComponents;
  if (!uc || typeof uc !== 'object') return;
  for (const [name, spec] of Object.entries(uc)) {
    if (typeof spec !== 'string' || !spec) {
      fail('usingComponents', `${rel(jsonFile)} 中组件 ${name} 的路径非法：${JSON.stringify(spec)}`);
      continue;
    }
    if (spec.startsWith('plugin://') || spec.startsWith('weui-miniprogram')) {
      note(`${rel(jsonFile)} 引用插件/扩展库组件 ${name}=${spec}，静态门禁不解析插件内部文件。`);
      continue;
    }
    if (extname(spec)) {
      fail('usingComponents', `${rel(jsonFile)} 中组件 ${name} 路径不应带扩展名：${spec}`);
      continue;
    }
    const base = spec.startsWith('/') ? join(MP, spec.slice(1)) : resolve(dirname(jsonFile), spec);
    const req = ['.json', '.wxml'].concat(['.ts', '.js']);
    const missing = req.filter((ext) => !isFile(base + ext));
    if (missing.length) {
      fail('usingComponents', `${rel(jsonFile)} 中组件 ${name}=${spec} 无法解析，缺少 ${missing.join('/')}`);
      continue;
    }
    const childJson = base + '.json';
    const child = parseJson(childJson, 'usingComponents');
    if (child) checkUsingComponents(childJson, child, depth + 1);
  }
}

if (app) checkUsingComponents(appJsonPath, app);

const pageJsons = [];
for (const page of registered.keys()) {
  const base = join(MP, page);
  const jsonPath = base + '.json';
  if (!isFile(jsonPath)) continue;
  const json = parseJson(jsonPath, 'usingComponents');
  pageJsons.push({ page, jsonPath, json });
  if (json) checkUsingComponents(jsonPath, json);
}

/* ------------------------ preloadRule ------------------------ */
const pkgSizeCache = new Map();
function packageSize(root) {
  if (pkgSizeCache.has(root)) return pkgSizeCache.get(root);
  const bytes = walk(join(MP, root)).reduce((sum, f) => sum + statSync(f).size, 0);
  pkgSizeCache.set(root, bytes);
  return bytes;
}

if (app && app.preloadRule) {
  for (const [page, rule] of Object.entries(app.preloadRule)) {
    if (!registered.has(page)) fail('preloadRule', `preloadRule 的页面 ${page} 未注册`);
    if (!rule || typeof rule !== 'object') {
      fail('preloadRule', `${page} 的规则不是对象`);
      continue;
    }
    if (rule.network !== undefined && !['all', 'wifi'].includes(rule.network)) {
      fail('preloadRule', `${page} 的 network=${JSON.stringify(rule.network)} 只能是 all / wifi`);
    }
    if (!Array.isArray(rule.packages) || rule.packages.length === 0) {
      fail('preloadRule', `${page} 未声明 packages`);
      continue;
    }
    let total = 0;
    for (const pkg of rule.packages) {
      if (!pkgRoots.includes(pkg)) {
        fail('preloadRule', `${page} 预下载的 ${pkg} 不是已声明的分包`);
        continue;
      }
      if (pkg === 'main' || pkg === '') fail('preloadRule', `${page} 不能预下载主包`);
      total += packageSize(pkg);
    }
    if (total > 2 * MB) fail('preloadRule', `${page} 预下载合计 ${(total / MB).toFixed(2)}MB 超过微信单页 2MB 限制`);
  }
}

/* ------------------------------------------------------------------ *
 * 2. WXML
 * ------------------------------------------------------------------ */
const wxmlFiles = walk(MP).filter((f) => f.endsWith('.wxml'));

function siblingScript(wxmlFile) {
  const base = wxmlFile.replace(/\.wxml$/, '');
  for (const ext of ['.ts', '.js']) {
    if (isFile(base + ext)) return base + ext;
  }
  return null;
}

function checkExpressionBalance(expr) {
  let quote = null;
  const stack = [];
  for (let i = 0; i < expr.length; i += 1) {
    const c = expr[i];
    if (quote) {
      if (c === '\\') {
        i += 1;
        continue;
      }
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      quote = c;
      continue;
    }
    if (c === '(' || c === '[' || c === '{') stack.push(c);
    else if (c === ')' || c === ']' || c === '}') {
      const top = stack.pop();
      const pair = { ')': '(', ']': '[', '}': '{' }[c];
      if (top !== pair) return `括号不匹配：${c}`;
    }
  }
  if (quote) return `字符串未闭合：${quote}`;
  if (stack.length) return `括号未闭合：${stack.join('')}`;
  return '';
}

let wxmlTagCount = 0;
let wxmlEventCount = 0;

for (const file of wxmlFiles) {
  const relFile = rel(file);
  const src = read(file);
  const lineAt = (idx) => lineOf(src, idx);

  const lastOpenComment = src.lastIndexOf('<!--');
  const lastCloseComment = src.lastIndexOf('-->');
  if (lastOpenComment > lastCloseComment) {
    fail('WXML', `${relFile} 存在未闭合注释 <!--`);
  }
  const text = src.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));

  // 标签闭合
  const stack = [];
  let i = 0;
  while ((i = text.indexOf('<', i)) !== -1) {
    if (text.startsWith('<!--', i)) {
      i += 4;
      continue;
    }
    const isClose = text[i + 1] === '/';
    const nameStart = i + (isClose ? 2 : 1);
    const m = /^[A-Za-z][\w-]*/.exec(text.slice(nameStart, nameStart + 64));
    if (!m) {
      i += 1;
      continue;
    }
    const tag = m[0];
    let j = nameStart + tag.length;
    let quote = null;
    for (; j < text.length; j += 1) {
      const c = text[j];
      if (quote) {
        if (c === quote) quote = null;
        continue;
      }
      if (c === '"' || c === "'") {
        quote = c;
        continue;
      }
      if (c === '>') break;
    }
    if (j >= text.length) {
      fail('WXML', `${relFile} 第 ${lineAt(i)} 行的 <${tag}> 没有结束的 >`);
      break;
    }
    const raw = text.slice(i, j + 1);
    const selfClosing = /\/\s*>$/.test(raw);
    if (isClose) {
      if (stack.length === 0) {
        fail('WXML', `${relFile} 第 ${lineAt(i)} 行出现多余的 </${tag}>`);
      } else {
        const top = stack.pop();
        if (top.tag !== tag) {
          fail('WXML', `${relFile} 第 ${lineAt(i)} 行 </${tag}> 与第 ${top.line} 行 <${top.tag}> 不匹配`);
        }
      }
    } else if (!selfClosing) {
      stack.push({ tag, line: lineAt(i) });
      wxmlTagCount += 1;
    } else {
      wxmlTagCount += 1;
    }
    i = j + 1;
  }
  for (const left of stack) {
    fail('WXML', `${relFile} 第 ${left.line} 行的 <${left.tag}> 未闭合`);
  }

  // {{ }} 与表达式
  const openCount = (text.match(/\{\{/g) || []).length;
  const closeCount = (text.match(/\}\}/g) || []).length;
  if (openCount !== closeCount) {
    fail('WXML', `${relFile} 绑定括号不配对：{{ ${openCount} 个，}} ${closeCount} 个`);
  }
  const exprRe = /\{\{([\s\S]*?)\}\}/g;
  let em;
  while ((em = exprRe.exec(text))) {
    const expr = em[1].trim();
    if (!expr) {
      fail('WXML', `${relFile} 第 ${lineAt(em.index)} 行存在空绑定 {{}}`);
      continue;
    }
    const problem = checkExpressionBalance(expr);
    if (problem) fail('WXML', `${relFile} 第 ${lineAt(em.index)} 行表达式「{{${expr}}}」${problem}`);
  }

  // 事件属性
  const scriptFile = siblingScript(file);
  const script = scriptFile ? read(scriptFile) : '';
  const eventRe = /\b(bind|catch|capture-bind|capture-catch|mut-bind)(?::)?([A-Za-z][\w-]*)?\s*=\s*"([^"]*)"/g;
  let ev;
  while ((ev = eventRe.exec(text))) {
    const prefix = ev[1];
    const eventName = ev[2];
    const handler = ev[3].trim();
    if (!eventName) {
      fail('WXML', `${relFile} 第 ${lineAt(ev.index)} 行事件属性 ${prefix} 缺少事件名`);
      continue;
    }
    wxmlEventCount += 1;
    if (!handler) {
      fail('WXML', `${relFile} 第 ${lineAt(ev.index)} 行 ${prefix}${eventName} 没有处理函数`);
      continue;
    }
    if (handler.includes('{{')) {
      warn('WXML', `${relFile} 第 ${lineAt(ev.index)} 行 ${prefix}${eventName} 使用动态处理函数 ${handler}，无法静态校验`);
      continue;
    }
    if (!/^[A-Za-z_$][\w$]*$/.test(handler)) {
      fail('WXML', `${relFile} 第 ${lineAt(ev.index)} 行处理函数名不合法：${handler}`);
      continue;
    }
    if (!scriptFile) {
      warn('WXML', `${relFile} 缺少同名脚本，跳过事件处理函数校验`);
      continue;
    }
    const declared = new RegExp(`\\b${handler}\\s*[:(=]`).test(script);
    if (!declared) {
      fail('WXML', `${relFile} 第 ${lineAt(ev.index)} 行事件 ${prefix}${eventName} 指向 ${handler}，但 ${rel(scriptFile)} 中未找到该函数`);
    }
  }

  // import / include
  const incRe = /<(import|include)\s+src="([^"]+)"/g;
  let inc;
  while ((inc = incRe.exec(text))) {
    const srcAttr = inc[2].trim();
    if (srcAttr.includes('{{')) {
      warn('WXML', `${relFile} 第 ${lineAt(inc.index)} 行 <${inc[1]}> 使用动态 src，无法静态校验`);
      continue;
    }
    const target = /\.wxml$/.test(srcAttr) ? resolve(dirname(file), srcAttr) : resolve(dirname(file), srcAttr + '.wxml');
    if (!isFile(target)) {
      fail('WXML', `${relFile} 第 ${lineAt(inc.index)} 行 <${inc[1]} src="${srcAttr}"> 指向的文件不存在`);
    }
  }
}

/* ------------------------------------------------------------------ *
 * 3. WXSS
 * ------------------------------------------------------------------ */
const wxssFiles = walk(MP).filter((f) => f.endsWith('.wxss'));

for (const file of wxssFiles) {
  const relFile = rel(file);
  const src = read(file);
  const text = stripWxssComments(src);

  let depth = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1;
    else if (text[i] === '}') {
      depth -= 1;
      if (depth < 0) {
        fail('WXSS', `${relFile} 第 ${lineOf(text, i)} 行出现多余的 }`);
        depth = 0;
      }
    }
  }
  if (depth !== 0) fail('WXSS', `${relFile} 花括号未闭合（缺少 ${depth} 个 }）`);

  const importRe = /@import\s+(?:url\(\s*)?['"]([^'"]+)['"]\s*\)?/g;
  let im;
  while ((im = importRe.exec(text))) {
    const spec = im[1];
    if (/^https?:\/\//i.test(spec)) {
      fail('WXSS', `${relFile} 第 ${lineOf(text, im.index)} 行 @import 远程样式：${spec}（离线禁用）`);
      continue;
    }
    const target = spec.endsWith('.wxss') ? resolve(dirname(file), spec) : resolve(dirname(file), spec + '.wxss');
    if (!isFile(target)) {
      fail('WXSS', `${relFile} 第 ${lineOf(text, im.index)} 行 @import 的 ${spec} 不存在`);
    }
  }

  const urlRe = /url\(\s*(['"]?)([^)'"]+)\1\s*\)/g;
  let um;
  while ((um = urlRe.exec(text))) {
    const spec = um[2].trim();
    if (!spec || spec.startsWith('data:') || spec.startsWith('#')) continue;
    if (/^https?:\/\//i.test(spec)) {
      fail('WXSS', `${relFile} 第 ${lineOf(text, um.index)} 行引用远程资源：${spec}（离线禁用）`);
      continue;
    }
    if (spec.startsWith('/')) {
      if (!isFile(join(MP, spec.slice(1)))) warn('WXSS', `${relFile} 的 url(${spec}) 指向的文件不存在`);
    } else if (!isFile(resolve(dirname(file), spec))) {
      warn('WXSS', `${relFile} 的 url(${spec}) 指向的文件不存在`);
    }
  }
}

/* ------------------------------------------------------------------ *
 * 4. 离线门禁
 * ------------------------------------------------------------------ */
const runtimeFiles = walk(MP).filter((f) => /\.(ts|js|json|wxml|wxss)$/i.test(f));
// 网络类 API
const networkApis = [
  { name: 'wx.request', re: /wx\.request\s*\(/g },
  { name: 'wx.uploadFile', re: /wx\.uploadFile\s*\(/g },
  { name: 'wx.downloadFile', re: /wx\.downloadFile\s*\(/g },
  { name: 'wx.connectSocket', re: /wx\.connectSocket\s*\(/g },
];
// 云托管 / 云开发：本项目是纯离线小程序，这些调用一律视为违规。
// 逐条列出常用的云接口，便于报错时直接指出具体 API；最后一条兜底覆盖 wx.cloud 的其它成员。
const cloudApis = [
  { name: 'wx.cloud.init', re: /\bwx\.cloud\.init\s*\(/g },
  { name: 'wx.cloud.callContainer', re: /\bwx\.cloud\.callContainer\s*\(/g },
  { name: 'wx.cloud.callFunction', re: /\bwx\.cloud\.callFunction\s*\(/g },
  { name: 'wx.cloud.database', re: /\bwx\.cloud\.database\b/g },
  { name: 'wx.cloud.uploadFile', re: /\bwx\.cloud\.uploadFile\s*\(/g },
  { name: 'wx.cloud.downloadFile', re: /\bwx\.cloud\.downloadFile\s*\(/g },
  { name: 'wx.cloud.deleteFile', re: /\bwx\.cloud\.deleteFile\s*\(/g },
  { name: 'wx.cloud.getTempFileURL', re: /\bwx\.cloud\.getTempFileURL\s*\(/g },
  { name: 'wx.cloud', re: /\bwx\.cloud\b/g },
];
let offlineViolations = 0;

for (const file of runtimeFiles) {
  const relFile = rel(file);
  // 先抹掉注释，注释里写 wx.cloud.init / 官方链接不算违规
  const src = stripComments(read(file));
  // 同一处命中只报一次（上面逐条规则与兜底规则会命中同一个下标）
  const reported = new Set();
  for (const api of networkApis.concat(cloudApis)) {
    api.re.lastIndex = 0;
    let m;
    while ((m = api.re.exec(src))) {
      if (reported.has(m.index)) continue;
      reported.add(m.index);
      offlineViolations += 1;
      fail('离线', `${relFile} 第 ${lineOf(src, m.index)} 行出现 ${api.name}（小程序为纯离线形态，禁止网络与云调用）`);
    }
  }
  const linkRe = /https?:\/\/[^\s"'`)<>\]]+/g;
  let lm;
  while ((lm = linkRe.exec(src))) {
    offlineViolations += 1;
    fail('离线', `${relFile} 第 ${lineOf(src, lm.index)} 行出现外链 ${lm[0]}`);
  }
}

/* ------------------------------------------------------------------ *
 * 4.1 参考预览隔离：docs/visual-prototype 只做文档，不得进入运行包
 * ------------------------------------------------------------------ */
const docsPrototype = join(ROOT, 'docs', 'visual-prototype');
if (isDir(docsPrototype)) {
  note(`参考预览：docs/visual-prototype 共 ${walk(docsPrototype).length} 个文件，位于 miniprogram/ 之外，不计入主包/分包`);
} else {
  warn('文档', 'docs/visual-prototype 不存在：拆卡演出原型预览缺失');
}
for (const file of runtimeFiles) {
  const src = read(file);
  // 只拦真实引用（import / require / src=），文档注释里提到原型路径不算
  const refRe = /(?:from\s*|require\s*\(\s*|src\s*=\s*)['"][^'"]*visual-prototype/;
  if (refRe.test(src)) {
    fail('包体', `${rel(file)} 引用了 docs/visual-prototype（参考预览不得进入运行包）`);
  }
}

/* ------------------------------------------------------------------ *
 * 5. 分包异步化与索引 / manifest 一致性
 * ------------------------------------------------------------------ */
const scriptFiles = walk(MP).filter((f) => /\.(ts|js)$/.test(f));
const asyncTargets = [];
for (const file of scriptFiles) {
  const src = read(file);
  const re = /require\.async\s*\(\s*([^)]*)\)/g;
  let m;
  while ((m = re.exec(src))) {
    const arg = m[1].trim();
    const lit = /^(['"])([^'"]+)\1$/.exec(arg);
    if (!lit) {
      fail('分包异步', `${rel(file)} 第 ${lineOf(src, m.index)} 行 require.async 参数必须是字符串字面量：${arg}`);
      continue;
    }
    const spec = lit[2];
    const base = resolve(dirname(file), spec);
    const candidates = [base, base.replace(/\.js$/, '.ts'), base.replace(/\.js$/, '')];
    const target = candidates.find((p) => isFile(p));
    if (!target) {
      fail('分包异步', `${rel(file)} 第 ${lineOf(src, m.index)} 行 require.async 目标不存在：${spec}`);
      continue;
    }
    const mpRel = relative(MP, target).split('\\').join('/');
    const root = pkgRoots.find((r) => mpRel.startsWith(r + '/'));
    if (!root) {
      fail('分包异步', `${rel(file)} 第 ${lineOf(src, m.index)} 行 require.async 目标不在任何分包内：${spec}`);
      continue;
    }
    asyncTargets.push({ from: rel(file), spec, root, target: mpRel });
  }
}

// 5.1 词库索引 vs services/data.ts 的 LOADERS
const dataIndexFile = join(MP, 'data/index.ts');
const dataServiceFile = join(MP, 'services/data.ts');
const shards = [];
if (isFile(dataIndexFile)) {
  const src = read(dataIndexFile);
  const re = /"name":\s*"([^"]+)",\s*"level":\s*"([^"]+)",\s*"range":\s*"([^"]+)",\s*"pkg":\s*"([^"]+)"/g;
  let m;
  while ((m = re.exec(src))) shards.push({ name: m[1], level: m[2], range: m[3], pkg: m[4] });
  if (shards.length === 0) fail('索引', 'data/index.ts 中未解析到任何 SHARDS 条目');
} else {
  fail('索引', 'miniprogram/data/index.ts 不存在');
}

const loaders = new Map();
if (isFile(dataServiceFile)) {
  const src = read(dataServiceFile);
  const re = /['"]([\w-]+)['"]\s*:\s*\(\)\s*=>\s*require\.async\(\s*['"]([^'"]+)['"]\s*\)/g;
  let m;
  while ((m = re.exec(src))) loaders.set(m[1], m[2]);
} else {
  fail('索引', 'miniprogram/services/data.ts 不存在');
}

for (const shard of shards) {
  const loader = loaders.get(shard.name);
  if (!loader) {
    fail('索引', `分片 ${shard.name} 在 services/data.ts 中没有对应的 require.async`);
    continue;
  }
  if (!loader.includes(`/${shard.pkg}/`)) {
    fail('索引', `分片 ${shard.name} 的 require.async 路径 ${loader} 与 pkg=${shard.pkg} 不一致`);
  }
  if (!pkgRoots.includes(shard.pkg)) {
    fail('索引', `分片 ${shard.name} 的分包 ${shard.pkg} 未在 app.json 声明`);
  }
}
for (const name of loaders.keys()) {
  if (!shards.some((s) => s.name === name)) fail('索引', `services/data.ts 中的 loader ${name} 在索引中不存在`);
}

// 5.2 音频 manifest vs 分包
const audioManifestFile = join(MP, 'data/audio-manifest.ts');
const audioServiceFile = join(MP, 'services/audio.ts');
const audioPkgs = new Map(); // pkg -> {count, bytes}
let audioEntries = 0;
if (!isFile(audioManifestFile)) {
  fail('音频', 'miniprogram/data/audio-manifest.ts 不存在');
} else {
  const src = read(audioManifestFile);
  const re = /"([^"]+)":\{"pkg":"([^"]+)","path":"([^"]+)","dur":(\d+),"bytes":(\d+)\}/g;
  let m;
  while ((m = re.exec(src))) {
    audioEntries += 1;
    const [, id, pkg, path, dur, bytes] = m;
    const stat = audioPkgs.get(pkg) || { count: 0, bytes: 0, ids: new Set() };
    stat.count += 1;
    stat.bytes += Number(bytes);
    if (stat.ids.has(id)) fail('音频', `manifest 中 ${id} 重复`);
    stat.ids.add(id);
    audioPkgs.set(pkg, stat);

    if (!pkgRoots.includes(pkg)) {
      fail('音频', `${id} 的分包 ${pkg} 未在 app.json 声明`);
      continue;
    }
    const audioFile = join(MP, pkg, path);
    if (!isFile(audioFile)) {
      fail('音频', `${id} 的音频文件不存在：${pkg}/${path}`);
    } else if (statSync(audioFile).size !== Number(bytes)) {
      fail('音频', `${id} 的 manifest 字节 ${bytes} 与实际 ${statSync(audioFile).size} 不一致`);
    }
  }
  if (audioEntries === 0) fail('音频', '音频 manifest 未解析到任何条目');
}

const audioLoaders = new Map();
if (isFile(audioServiceFile)) {
  const src = read(audioServiceFile);
  const re = /['"]([\w-]+)['"]\s*:\s*\(\)\s*=>\s*require\.async\(\s*['"]([^'"]+)['"]\s*\)/g;
  let m;
  while ((m = re.exec(src))) audioLoaders.set(m[1], m[2]);
} else {
  fail('音频', 'miniprogram/services/audio.ts 不存在');
}

for (const [pkg, stat] of audioPkgs) {
  if (!audioLoaders.has(pkg)) fail('音频', `音频分包 ${pkg} 在 services/audio.ts 中没有 require.async 预热入口`);
  if (!pkgRoots.includes(pkg)) fail('音频', `音频分包 ${pkg} 未在 app.json 声明`);
  if (stat.bytes > 1.85 * MB) {
    fail('音频', `${pkg} 音频合计 ${(stat.bytes / MB).toFixed(3)}MB 超过音频分包上限 1.85MB`);
  }
}
for (const pkg of audioLoaders.keys()) {
  if (!audioPkgs.has(pkg)) fail('音频', `services/audio.ts 预热的分包 ${pkg} 在 manifest 中没有音频`);
}

/* ------------------------------------------------------------------ *
 * 6. 页面样式引用（静态 class 是否有定义）
 * ------------------------------------------------------------------ */
function definedClasses(text) {
  const set = new Set();
  const re = /\.([A-Za-z_][\w-]*)/g;
  let m;
  while ((m = re.exec(text))) set.add(m[1]);
  return set;
}

const appWxss = stripWxssComments(read(join(MP, 'app.wxss')));
for (const file of walk(MP).filter((f) => f.endsWith('.wxml'))) {
  const relFile = rel(file);
  const pageWxss = file.replace(/\.wxml$/, '.wxss');
  const pool = new Set(definedClasses(appWxss));
  if (isFile(pageWxss)) {
    for (const c of definedClasses(stripWxssComments(read(pageWxss)))) pool.add(c);
  }
  const src = read(file);
  const classRe = /class="([^"]*)"/g;
  let m;
  const used = new Set();
  while ((m = classRe.exec(src))) {
    const cleaned = m[1].replace(/\{\{[\s\S]*?\}\}/g, ' ');
    for (const token of cleaned.split(/\s+/)) {
      if (/^[A-Za-z_][\w-]*$/.test(token) && !token.endsWith('-')) used.add(token);
    }
  }
  const missing = [...used].filter((c) => !pool.has(c));
  if (missing.length) {
    warn('样式', `${relFile} 使用但未在 app.wxss / 页面 wxss 中定义的 class：${missing.join(', ')}`);
  }
}

/* ------------------------------------------------------------------ *
 * 输出
 * ------------------------------------------------------------------ */
console.log('=== 拆词记 · 静态项目门禁 ===');
console.log(`页面：主包 ${mainPages.length} 个，分包 ${subpackages.length} 个，注册页面 ${registered.size} 个`);
console.log(`tabBar 图标：${tabBarIconCount} 个；WXML：${wxmlFiles.length} 个 / 标签 ${wxmlTagCount} 个 / 事件绑定 ${wxmlEventCount} 处`);
console.log(`WXSS：${wxssFiles.length} 个；运行期文件：${runtimeFiles.length} 个；分包异步入口：${asyncTargets.length} 个`);
console.log(`词库分片：${shards.length} 个；音频 manifest：${audioEntries} 条 / ${audioPkgs.size} 个分包`);
console.log(`离线违规：${offlineViolations} 项`);

for (const n of notes) console.log(`[提示] ${n}`);
for (const w of warnings) console.log(`[警告] ${w}`);
for (const e of errors) console.log(`[失败] ${e}`);

if (errorCount) {
  console.error(`\n静态门禁失败：${errorCount} 个错误，${warnCount} 个警告`);
  process.exit(1);
}

console.log(`\n静态门禁通过（0 错误，${warnCount} 个警告）`);
console.log('无法静态验证：录音授权回流与真机 UI、Canvas 真机帧率、分包实际下载耗时、DevTools 编译后体积。');
