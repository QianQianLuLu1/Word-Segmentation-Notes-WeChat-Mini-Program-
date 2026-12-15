#!/usr/bin/env node
/**
 * 3D-only 画面门禁：拆卡演出（ceremony / single / five）只允许走 engine/three 的 3D 光栅。
 *
 * 覆盖：
 * 1) 三个场景文件必须存在，且不得 import 已删除的 2D-only 模块（flip / particles / 旧精灵）；
 * 2) 场景内禁止 scaleX、伪 3D 翻转状态、以 art.pack / art.shadow / art.back / art.faces
 *    作为 drawImage 的平面精灵主画面；
 * 3) 旧 2D 场景 / 精灵文件不允许重新出现，运行期任何文件不得 import 它们；
 * 4) T3（L2）预算只允许减面、减粒子、关阴影，并保留 3D 网格（mesh ≥ 2）；
 * 5) 纹理生成模块白名单：只允许它们产出材质贴图，逐项注明用途。
 *
 * 说明：本门禁是静态扫描，不能替代真机 / DevTools 观感验证（见 docs/3d-only/cleanup.md）。
 */
import { readFileSync, existsSync, statSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const MP = join(ROOT, 'miniprogram');
const ENGINE = join(MP, 'engine');

const errors = [];
const notes = [];

function fail(rule, message) {
  errors.push(`[${rule}] ${message}`);
}

function note(message) {
  notes.push(message);
}

function rel(file) {
  return relative(ROOT, file).split('\\').join('/');
}

function read(file) {
  return readFileSync(file, 'utf8');
}

function lineOf(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i += 1) {
    if (text[i] === '\n') line += 1;
  }
  return line;
}

function walk(dir, out = []) {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return out;
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.git') continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

/** 抹掉注释，保留换行与行号，避免注释里的历史说明被误判 */
function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, p1) => p1 + ' '.repeat(m.length - p1.length));
}

const SCENES = ['ceremony.ts', 'single.ts', 'five.ts'].map((n) => join(ENGINE, 'scenes', n));
const SCENE_REL = SCENES.map(rel);

/* ------------------------------------------------------------------ *
 * 1. 场景文件存在 + 不得引用 2D-only 模块 / 旧精灵路径
 * ------------------------------------------------------------------ */
const BANNED_MODULE = [
  { re: /(?:from\s*|require\s*\(\s*)['"][^'"]*\/flip(?:\.ts)?['"]/, why: '伪 3D 翻转模块 engine/flip.ts 已删除' },
  { re: /(?:from\s*|require\s*\(\s*)['"][^'"]*\/particles(?:\.ts)?['"]/, why: '2D 粒子模块 engine/particles.ts 已删除（3D 粒子走 three/particles3d）' },
  { re: /(?:from\s*|require\s*\(\s*)['"][^'"]*(?:sprites?2d|draw2d|scenes\/\w*2d|scenes\/legacy)[^'"]*['"]/, why: '旧 2D 场景 / 精灵模块不允许重新引入' },
  { re: /(?:from\s*|require\s*\(\s*)['"][^'"]*visual-prototype[^'"]*['"]/, why: '参考原型（2D 演示）不得进入运行包' },
];

const BANNED_DRAW_IMPORT = ['drawSprite', 'drawPackFallback', 'drawCardFaceFallback', 'drawCardBackFallback', 'fillRound'];
const BANNED_SYMBOL = [
  { re: /\bscaleX\b/, why: 'scaleX 是 2D 挤压翻转，3D 翻转应使用绕 y 轴的 yaw' },
  { re: /\bflipState\b/, why: 'flipState（伪 3D 翻转状态）已随 engine/flip.ts 删除' },
  { re: /\bstripeCount\b/, why: 'stripeCount（2D 竖条翻转）已随 engine/flip.ts 删除' },
];
const BANNED_FLAT_SPRITE = /drawImage\s*\([^)]*art\s*(?:&&\s*art\s*)?\.\s*(pack|shadow|back|faces|vignette)\b/;

for (const file of SCENES) {
  if (!existsSync(file)) {
    fail('场景', `${rel(file)} 不存在（拆卡演出必须走 scenes/ceremony.ts）`);
    continue;
  }
  const src = stripComments(read(file));
  for (const rule of BANNED_MODULE) {
    if (rule.re.test(src)) fail('引用', `${rel(file)}：${rule.why}`);
  }
  const drawImport = /import\s*\{([^}]*)\}\s*from\s*['"][^'"]*\/draw['"]/.exec(src);
  if (drawImport) {
    const names = drawImport[1].split(',').map((s) => s.trim().split(/\s+as\s+/)[0]).filter(Boolean);
    for (const bad of BANNED_DRAW_IMPORT) {
      if (names.includes(bad)) fail('引用', `${rel(file)} 从 draw.ts 引入了 2D 画面兜底函数 ${bad}（只允许纹理基元）`);
    }
  }
  for (const rule of BANNED_SYMBOL) {
    const m = rule.re.exec(src);
    if (m) fail('2D', `${rel(file)} 第 ${lineOf(src, m.index)} 行出现 ${m[0]}：${rule.why}`);
  }
  let fm;
  const flatRe = new RegExp(BANNED_FLAT_SPRITE.source, 'g');
  while ((fm = flatRe.exec(src))) {
    fail('精灵', `${rel(file)} 第 ${lineOf(src, fm.index)} 行把 ${fm[1]} 贴图当作 drawImage 平面精灵（对象必须走 3D 实体）`);
  }
}

/* ------------------------------------------------------------------ *
 * 2. 旧 2D 文件不得复活
 * ------------------------------------------------------------------ */
const BANNED_FILES = [
  'engine/flip.ts',
  'engine/particles.ts',
  'engine/draw2d.ts',
  'engine/sprites.ts',
  'engine/sprites2d.ts',
  'engine/scenes/ceremony2d.ts',
  'engine/scenes/single2d.ts',
  'engine/scenes/five2d.ts',
  'engine/scenes/legacy.ts',
];
for (const p of BANNED_FILES) {
  const full = join(MP, p);
  if (existsSync(full)) fail('残留', `${p} 仍然存在（2D-only 模块必须删除）`);
}

// 运行期任何 .ts 都不得 import 这些已删除模块
const runtimeTs = walk(MP).filter((f) => f.endsWith('.ts'));
for (const file of runtimeTs) {
  const src = stripComments(read(file));
  const importRe = /(?:from\s*|require\s*\(\s*)['"]([^'"]+)['"]/g;
  let m;
  while ((m = importRe.exec(src))) {
    const spec = m[1];
    const base = spec.replace(/\.ts$/, '');
    if (/\/(flip|particles|sprites?2d|draw2d|scenes\/(ceremony|single|five)2d|scenes\/legacy)$/.test(base)) {
      const target = resolve(dirname(file), spec);
      const targetTs = target.endsWith('.ts') ? target : target + '.ts';
      if (!existsSync(targetTs)) {
        fail('引用', `${rel(file)} 第 ${lineOf(src, m.index)} 行 import 了已删除的模块 ${spec}`);
      }
    }
  }
}

/* ------------------------------------------------------------------ *
 * 3. T3（L2）预算：只减面 / 减粒子 / 关阴影，仍保留 3D 网格
 * ------------------------------------------------------------------ */
const ceremonyCore = join(ENGINE, 'ceremony.ts');
if (!existsSync(ceremonyCore)) {
  fail('预算', 'engine/ceremony.ts 不存在');
} else {
  const src = stripComments(read(ceremonyCore));
  // T3 是 budgetFor 的最后一个 return（纸屑 60 条是 T3 独有量），单独取出这一段做断言
  const t3m = /return\s*\{([^}]*confetti\s*:\s*60[^}]*)\}/.exec(src);
  if (!t3m) {
    fail('预算', 'engine/ceremony.ts 中找不到 T3（confetti: 60）预算，无法校验');
  } else {
    const t3 = t3m[1];
    const rules = [
      { re: /shadow\s*:\s*0\b/, why: 'T3 必须关闭地面阴影' },
      { re: /camera\s*:\s*false\b/, why: 'T3 必须关闭镜头运动（但仍用 3D 投影）' },
      { re: /cavity\s*:\s*false\b/, why: 'T3 必须关闭内腔 / 撕裂截面' },
      { re: /mesh\s*:\s*([2-9]|\d{2,})\b/, why: 'T3 仍须保留正面纹理网格（≥2），不能退化成平面贴图' },
    ];
    for (const r of rules) {
      if (!r.re.test(t3)) fail('预算', `T3 预算不符合约定：${r.why}`);
    }
  }
  if (/scaleX/.test(src)) fail('预算', 'engine/ceremony.ts 出现 scaleX（2D 挤压翻转）');
}

/* ------------------------------------------------------------------ *
 * 4. 纹理生成模块白名单：允许产出材质，但必须注明用途
 * ------------------------------------------------------------------ */
const TEXTURE_WHITELIST = [
  { file: 'engine/art.ts', use: '卡面 / 卡背 / 卡包印刷面 / 光晕贴图（3D 材质输入）' },
  { file: 'engine/packMaterial.ts', use: '卡包印刷与覆膜材质（3D 前脸贴图）' },
  { file: 'engine/draw.ts', use: '路径 / 星形 / 字距等绘制基元（只供纹理烘焙与 3D 光栅基元调用）' },
  { file: 'engine/three/texture.ts', use: '透视纹理四边形（把 2D 贴图映射到 3D 平面）' },
];
for (const item of TEXTURE_WHITELIST) {
  const full = join(MP, item.file);
  if (!existsSync(full)) {
    fail('白名单', `纹理模块 ${item.file} 缺失`);
    continue;
  }
  const head = read(full).slice(0, 800);
  if (!/(材质|纹理|贴图)/.test(head)) {
    fail('白名单', `${item.file} 头部注释未注明「材质 / 纹理 / 贴图」用途`);
  }
  note(`纹理白名单：${item.file} —— ${item.use}`);
}

/* ------------------------------------------------------------------ *
 * 5. 3D 主路径必须在位
 * ------------------------------------------------------------------ */
const sceneSrc = existsSync(SCENES[0]) ? stripComments(read(SCENES[0])) : '';
for (const sym of ['drawPack3D', 'drawCardSlab', 'emitFx3D', 'shadowPass']) {
  if (!sceneSrc.includes(sym)) fail('3D', `scenes/ceremony.ts 未使用 3D 主路径符号 ${sym}`);
}

/* ------------------------------------------------------------------ *
 * 5b. 第 3 批质量项：厚度 / 内腔 / 接触阴影的接线必须在位
 *     （这些是「做了但没接」的高发点：几何写好了，场景没传贴图/没开开关）
 * ------------------------------------------------------------------ */
for (const sym of ['cavityTex', 'packSheen', 'shadowBlob', 'sidePal', 'sheenA']) {
  if (!sceneSrc.includes(sym)) fail('3D', `scenes/ceremony.ts 缺少第 3 批质量接线：${sym}`);
}
if (!/cavity:\s*budget\.cavity/.test(sceneSrc)) fail('3D', 'scenes/ceremony.ts 必须把 budget.cavity 传给 drawPack3D');
const packSrc = existsSync(join(MP, 'engine/three/pack.ts')) ? read(join(MP, 'engine/three/pack.ts')) : '';
if (!/expandRightX/.test(packSrc)) fail('3D', 'pack.ts 必须用 expandRightX 保证 yaw=0 时右侧壁可见');
if (!/SIDE_CHEAT/.test(packSrc)) fail('3D', 'pack.ts 缺少 SIDE_CHEAT（厚度作弊常数）');
if (!/drawLip|drawPaperLayers/.test(packSrc)) fail('3D', 'pack.ts 缺少撕裂截面 / 纸叠层');
const shadowSrc = existsSync(join(MP, 'engine/three/shadow.ts')) ? read(join(MP, 'engine/three/shadow.ts')) : '';
if (!/176,176,230/.test(shadowSrc)) fail('3D', 'shadow.ts 的阴影颜色必须是 mix(bg, packTint) 的冷紫，不能是褐灰');
if (!/core|blob/.test(shadowSrc)) fail('3D', 'shadow.ts 缺少接触核 / 柔边核');

const singleSrc = existsSync(SCENES[1]) ? read(SCENES[1]) : '';
const fiveSrc = existsSync(SCENES[2]) ? read(SCENES[2]) : '';
if (!/from\s*['"]\.\/ceremony['"]/.test(singleSrc) || !/createCeremonyScene/.test(singleSrc)) {
  fail('3D', 'scenes/single.ts 必须复用 createCeremonyScene（同一套 3D 渲染）');
}
if (!/from\s*['"]\.\/ceremony['"]/.test(fiveSrc) || !/createCeremonyScene/.test(fiveSrc)) {
  fail('3D', 'scenes/five.ts 必须复用 createCeremonyScene（同一套 3D 渲染）');
}

/* ------------------------------------------------------------------ *
 * 5c. 结果页 3D 卡面失败兜底：必须「明确隐藏」平面卡，不得回落 2D 渐变卡
 * ------------------------------------------------------------------ */
const resultTs = join(MP, 'pages/result/index.ts');
const resultWxml = join(MP, 'pages/result/index.wxml');
const resultWxss = join(MP, 'pages/result/index.wxss');
if (!existsSync(resultTs) || !existsSync(resultWxml) || !existsSync(resultWxss)) {
  fail('结果页', 'pages/result/index.{ts,wxml,wxss} 缺失');
} else {
  const ts = stripComments(read(resultTs));
  if (!/hero3dOff/.test(ts)) fail('结果页', '缺少 hero3dOff 状态：3D 卡面失败时必须隐藏平面卡面');
  if (!/setData\(\{\s*hero3dOff:\s*true/.test(ts)) {
    fail('结果页', '3D 卡面失败路径没有置 hero3dOff=true（会回落到 2D 渐变卡）');
  }
  if (!/paintHeroFace\s*\(/.test(ts)) fail('结果页', '结果页必须用 engine/heroFace.ts 画 3D 卡面');
  if (!/is-3d-off/.test(read(resultWxml))) fail('结果页', 'wxml 没有把 hero3dOff 接到 is-3d-off 类');
  if (!/\.hero-card\.is-3d-off\s*\{[^}]*background:\s*transparent/.test(read(resultWxss))) {
    fail('结果页', '.hero-card.is-3d-off 必须把平面卡面背景去掉（background: transparent）');
  }
  note('结果页兜底：3D 卡面失败 → .is-3d-off 隐藏平面卡（不回落到 2D）');
}

/* ------------------------------------------------------------------ *
 * 输出
 * ------------------------------------------------------------------ */
console.log('=== 拆卡画面 3D-only 门禁 ===');
console.log(`场景：${SCENE_REL.join(' / ')}`);
console.log(`运行期 .ts：${runtimeTs.length} 个；纹理白名单：${TEXTURE_WHITELIST.length} 个`);
for (const n of notes) console.log(`[提示] ${n}`);
for (const e of errors) console.log(`[失败] ${e}`);

if (errors.length) {
  console.error(`\n3D-only 门禁失败：${errors.length} 项`);
  process.exit(1);
}
console.log('\n3D-only 门禁通过：拆卡画面没有任何 2D 精灵 / scaleX 翻转 / 平面阴影 / 2D 兜底路径。');
console.log('说明：静态扫描不能替代 DevTools 编译与真机观感，人工项见 docs/3d-only/cleanup.md。');
