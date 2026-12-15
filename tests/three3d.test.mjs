/**
 * 3D 数学 / 投影 / 深度排序 / 屏幕适配 单元测试。
 *
 * 这些是「真 3D」的地基：如果投影不是透视、深度不排序、适配不是等比内接，
 * 后面所有演出效果都不成立，所以单独压测。
 */
import assert from 'node:assert/strict';
import {
  mat4,
  mat4Multiply,
  mat4FromEuler,
  mat4Point,
  mat4Dir,
  v3norm,
} from '../miniprogram/engine/three/math3d.ts';
import {
  createView,
  defaultRig,
  updateView,
  project,
  depthOf,
  sizeAt,
} from '../miniprogram/engine/three/camera.ts';
import { fitFor, rectInsideCanvas, rectInsideSafe, designToScreenX, screenToDesignX, DESIGN_W, DESIGN_H } from '../miniprogram/engine/three/screen.ts';
import { DrawList } from '../miniprogram/engine/three/drawlist.ts';
import {
  offsetPoly,
  buildPackShape,
  splitAtY,
  splitTorn,
  clipHalfPlaneX,
  buildCardSlab,
  polyBounds,
  expandRightX,
} from '../miniprogram/engine/three/geometry.ts';
import { createCardRender, ROUND_R } from '../miniprogram/engine/three/card.ts';
import { createPackRender } from '../miniprogram/engine/three/pack.ts';
import { createLights, shadeFace, createShade, buildPalette, paletteColor } from '../miniprogram/engine/three/light.ts';
import { LAYOUT, worldY } from '../miniprogram/engine/ceremony.ts';

let checks = 0;
function ok(name, fn) {
  fn();
  checks += 1;
  console.log(`  ok ${checks} - ${name}`);
}

const P = { x: 0, y: 0, z: 0 };

console.log('three / 3d test');

ok('矩阵：单位阵乘法不变，TRS 顺序为 T×Rz×Ry×Rx×S', () => {
  const a = mat4();
  const b = mat4FromEuler(mat4(), 10, 20, 30, 0, 0, 0, 1, 1, 1);
  const c = mat4Multiply(mat4(), a, b);
  for (let i = 0; i < 16; i += 1) assert.ok(Math.abs(c[i] - b[i]) < 1e-12);

  // 先缩放 2 倍再绕 z 转 90°：点 (1,0,0) → (0,2,0)
  const m = mat4FromEuler(mat4(), 0, 0, 0, Math.PI / 2, 0, 0, 2, 2, 2);
  mat4Point(m, 1, 0, 0, P);
  assert.ok(Math.abs(P.x) < 1e-9 && Math.abs(P.y - 2) < 1e-9, `got ${P.x},${P.y}`);

  // 平移后叠加
  const m2 = mat4FromEuler(mat4(), 5, -4, 3, 0, 0, 0, 1, 1, 1);
  mat4Point(m2, 1, 1, 1, P);
  assert.deepEqual([P.x, P.y, P.z], [6, -3, 4]);
});

ok('矩阵：法线只受旋转影响，不受平移影响', () => {
  const m = mat4FromEuler(mat4(), 100, 200, 300, 0, Math.PI / 2, 0, 1, 1, 1);
  mat4Dir(m, 0, 0, 1, P);
  assert.ok(Math.abs(P.x - 1) < 1e-9 && Math.abs(P.y) < 1e-9 && Math.abs(P.z) < 1e-9);
});

ok('相机：FOV 38°，z=0 平面在 dist=focal 时 1:1，中心点落在设计稿中心', () => {
  const view = createView();
  const rig = defaultRig();
  rig.pitch = 0;
  rig.yaw = 0;
  rig.dist = 2000;
  updateView(view, rig, DESIGN_W, DESIGN_H);
  const focal = view.focal;
  assert.ok(Math.abs(focal - DESIGN_H / 2 / Math.tan(rig.fovY / 2)) < 1e-6);
  assert.ok(rig.fovY * 180 / Math.PI > 35 && rig.fovY * 180 / Math.PI < 40);

  // 目标点（原点附近）投影到画面中心
  assert.ok(project(view, 0, rig.targetY, 0, P));
  assert.ok(Math.abs(P.x - 540) < 1e-6 && Math.abs(P.y - 960) < 1e-6, `got ${P.x},${P.y}`);

  // 距相机 dist 处、边长 200 的物体，投影尺寸 = 200 * focal / dist
  assert.ok(project(view, 100, rig.targetY, 0, P));
  const halfW = P.x - 540;
  assert.ok(Math.abs(halfW - (100 * focal) / 2000) < 0.5, `halfW=${halfW}`);
});

ok('相机：近大远小（同一物体越远投影越小），背后点被裁掉', () => {
  const view = createView();
  const rig = defaultRig();
  rig.pitch = 0;
  rig.yaw = 0;
  rig.dist = 2000;
  updateView(view, rig, DESIGN_W, DESIGN_H);
  const near = sizeAt(view, 100, 1500);
  const far = sizeAt(view, 100, 3000);
  assert.ok(near > far * 1.9, `${near} vs ${far}`);
  assert.equal(project(view, 0, 0, 5000, P), false, '相机背后的点应返回 false');
});

ok('相机：yaw / pitch 改变基向量但仍正交，且环绕不改变到目标点的距离', () => {
  const view = createView();
  const rig = defaultRig();
  rig.yaw = 0.12;
  rig.pitch = 0.2;
  updateView(view, rig, DESIGN_W, DESIGN_H);
  const dot = (ax, ay, az, bx, by, bz) => ax * bx + ay * by + az * bz;
  assert.ok(Math.abs(dot(view.rx, view.ry, view.rz, view.ux, view.uy, view.uz)) < 1e-9);
  assert.ok(Math.abs(dot(view.rx, view.ry, view.rz, view.fx, view.fy, view.fz)) < 1e-9);
  const dx = view.ex - rig.targetX;
  const dy = view.ey - rig.targetY;
  const dz = view.ez - rig.targetZ;
  assert.ok(Math.abs(Math.hypot(dx, dy, dz) - rig.dist) < 1e-6, '机位距离应等于 dist');
});

ok('深度：depthOf 与 project 返回的 z 一致，用于排序', () => {
  const view = createView();
  updateView(view, defaultRig(), DESIGN_W, DESIGN_H);
  const d = depthOf(view, 0, 0, 0);
  assert.ok(project(view, 0, 0, 0, P));
  assert.ok(Math.abs(d - P.z) < 1e-6);
});

ok('深度排序：DrawList 从远到近 flush，且不因插入顺序改变结果', () => {
  const list = new DrawList(16);
  const seen = [];
  list.reset();
  list.push(100, () => seen.push('a'));
  list.push(300, () => seen.push('c'));
  list.push(200, () => seen.push('b'));
  list.flush({});
  assert.deepEqual(seen, ['c', 'b', 'a']);

  const seen2 = [];
  const l2 = new DrawList(16);
  l2.push(200, () => seen2.push('b'));
  l2.push(100, () => seen2.push('a'));
  l2.push(300, () => seen2.push('c'));
  l2.flush({});
  assert.deepEqual(seen2, ['c', 'b', 'a']);
});

ok('深度排序：容量上限保护，不会越界', () => {
  const l = new DrawList(3);
  for (let i = 0; i < 10; i += 1) l.push(10 - i, () => {});
  assert.equal(l.n, 3);
  l.flush({});
});

ok('废止：多边形内缩后一定在内部（倒角不会翻边）', () => {
  const shape = buildPackShape(40, 9);
  const a = polyBounds(shape.outline);
  const b = polyBounds(shape.inset);
  assert.ok(b.x0 > a.x0 + 2 && b.x1 < a.x1 - 2, '左右应内缩');
  assert.ok(b.y0 > a.y0 + 2 && b.y1 < a.y1 - 2, '上下应内缩');
  // 直角顶点沿「平均法线」内缩 dist，因此角点内缩量略小于 dist（3.5≈5/√2），边中点才是满 5
  const p = offsetPoly([0, 0, 100, 0, 100, 100, 0, 100], 5);
  for (let i = 0; i < 4; i += 1) {
    const dx = Math.min(Math.abs(p[i * 2]), Math.abs(100 - p[i * 2]));
    const dy = Math.min(Math.abs(p[i * 2 + 1]), Math.abs(100 - p[i * 2 + 1]));
    assert.ok(dx >= 3.4 && dx <= 5.1, `角点内缩 ${dx}`);
    assert.ok(dy >= 3.4 && dy <= 5.1, `角点内缩 ${dy}`);
  }
});

ok('撕口：上下两片共用同一条锯齿线，拼起来不留缝', () => {
  const shape = buildPackShape(32, 9);
  assert.ok(shape.upper.length >= 8 && shape.lower.length >= 8);
  const uy = shape.upper.filter((_, i) => i % 2 === 1);
  const ly = shape.lower.filter((_, i) => i % 2 === 1);
  const uTeeth = uy.filter((y) => Math.abs(y - shape.tearY) < 24).length;
  const lTeeth = ly.filter((y) => Math.abs(y - shape.tearY) < 24).length;
  assert.ok(uTeeth >= 10 && lTeeth >= 10, `锯齿点应落在撕口线附近 ${uTeeth}/${lTeeth}`);
  // 两片在撕口线附近的 y 集合必须一致（同一条线）
  const setU = new Set(uy.filter((y) => y < shape.tearY + 24).map((y) => y.toFixed(3)));
  const setL = new Set(ly.filter((y) => y < shape.tearY + 24).map((y) => y.toFixed(3)));
  let shared = 0;
  for (const y of setU) if (setL.has(y)) shared += 1;
  assert.ok(shared >= 10, `共用的锯齿高度 ${shared}`);
});

ok('撕口：水平裁剪出「已撕开的一段」，剩下一段在左', () => {
  const shape = buildPackShape(32, 9);
  const cut = 0;
  const right = clipHalfPlaneX(shape.upper, cut, true);
  const left = clipHalfPlaneX(shape.upper, cut, false);
  assert.ok(right.length >= 6 && left.length >= 6);
  const rb = polyBounds(right);
  const lb = polyBounds(left);
  assert.ok(rb.x0 > cut - 1 && rb.x1 > cut, '右片应全在 cut 右侧');
  assert.ok(lb.x1 < cut + 1 && lb.x0 < cut, '左片应全在 cut 左侧');
});

ok('splitAtY：只穿过两次的闭合轮廓一定能拆成两段', () => {
  const sq = [0, 0, 100, 0, 100, 100, 0, 100];
  const r = splitAtY(sq, 40);
  assert.ok(r.upper.length >= 4 && r.lower.length >= 4);
  for (let i = 1; i < r.lower.length; i += 2) assert.ok(r.lower[i] <= 40.0001 || r.lower[i - 1] === 0 || r.lower[i - 1] === 100);
});

ok('卡牌薄板：6 个面、法线朝外、厚度 > 0', () => {
  const faces = buildCardSlab(292, 335, 8);
  assert.equal(faces.length, 6);
  let textured = 0;
  for (const f of faces) {
    const n = v3norm({ x: 0, y: 0, z: 0 }, f.nx, f.ny, f.nz);
    assert.ok(Math.abs(Math.hypot(n.x, n.y, n.z) - 1) < 1e-9);
    // 面中心点乘法线应指向外侧（>0），说明顶点顺序与法线一致
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (let i = 0; i < 4; i += 1) {
      cx += f.v[i * 3] / 4;
      cy += f.v[i * 3 + 1] / 4;
      cz += f.v[i * 3 + 2] / 4;
    }
    assert.ok(cx * f.nx + cy * f.ny + cz * f.nz > 0, '法线应朝外');
    if (f.kind === 0 || f.kind === 1) textured += 1;
  }
  assert.equal(textured, 2, '正/背面是贴图面');
});

ok('光照：正对主光的面比背光面亮，Blinn 高光只出现在半角方向', () => {
  const li = createLights();
  const view = createView();
  updateView(view, defaultRig(), DESIGN_W, DESIGN_H);
  const front = createShade();
  const side = createShade();
  shadeFace(li, view, 0, 0, 1, 0, 0, 0, front);
  // 右侧面背对左上方的主光，只吃补光 + 轮廓光，应该明显更暗
  shadeFace(li, view, 1, 0, 0, 0, 0, 0, side);
  assert.ok(front.lum > side.lum + 0.25, `${front.lum} vs ${side.lum}`);
  assert.ok(front.r > front.b * 0.9, '主光是暖白');
  const lit = createShade();
  shadeFace(li, view, li.kx, li.ky, li.kz, 0, 0, 2000, lit);
  assert.ok(lit.lum > 1.0, `正对主光亮度 ${lit.lum}`);
  assert.ok(lit.spec > 0, '正对主光应有高光');
});

ok('光照色板：预烘 48 个颜色字符串，越亮越白，冷/暖两套色相不同', () => {
  const pal = buildPalette(200, 100, 50);
  assert.equal(pal.luts.length, 48);
  const dark = paletteColor(pal, 0.2, 1);
  const bright = paletteColor(pal, 1.5, 1);
  assert.match(dark, /^rgb\(\d+,\d+,\d+\)$/);
  const num = (s) => s.match(/\d+/g).map(Number);
  assert.ok(num(bright)[0] > num(dark)[0]);
  assert.notEqual(paletteColor(pal, 1, 0), paletteColor(pal, 1, 2));
});

ok('屏幕适配：竖屏等比内接 + 居中，9:16 / 9:19.5 / 3:4 / 1:1 都不裁切', () => {
  // 第 4 批：竖屏沿用等比内接；更宽的比例（3:4 / 1:1 / 横屏）改成「内容带内接」，
  // 只裁掉内容带之外的背景装饰，卡包 / 卡牌 / 文案仍然完整、并留出安全边。
  const portrait = [
    [1080, 1920, '9:16'],
    [1080, 2340, '9:19.5'],
    [750, 1334, '9:16@2x'],
  ];
  for (const [w, h, name] of portrait) {
    const fit = fitFor(w, h);
    assert.ok(Math.abs(fit.scale - Math.min(w / 1080, h / 1920)) < 1e-9, name + ' 竖屏仍等比内接');
    assert.ok(Math.abs(fit.ox * 2 + 1080 * fit.scale - w) < 0.51, name + ' 水平居中');
    assert.ok(Math.abs(fit.oy * 2 + 1920 * fit.scale - h) < 0.51, name + ' 垂直居中');
    assert.ok(rectInsideCanvas(fit, 0, 0, 1080, 1920), name + ' 设计稿应完整可见');
  }

  // 定格主角卡在投影后约 790×906 设计 px（cardW·heroScale·focal/dist），比裸尺寸大，
  // 用投影尺寸做断言才算真的「不裁切」。
  const heroW = LAYOUT.cardW * LAYOUT.heroScale * 1.353;
  const heroH = LAYOUT.cardH * LAYOUT.heroScale * 1.353;
  const heroX = 540 - heroW / 2;
  const heroY = LAYOUT.heroY - heroH / 2;
  const wide = [
    [1080, 1440, '3:4'],
    [1080, 1080, '1:1'],
    [1362, 951, 'iPad 横屏'],
    [1024, 768, '4:3 横屏'],
  ];
  for (const [w, h, name] of wide) {
    const fit = fitFor(w, h);
    const contain = Math.min(w / 1080, h / 1920);
    assert.ok(fit.scale >= contain - 1e-9, name + ' 内容不应比等比内接更小');
    // 等比：只有一个 scale，没有 x/y 分别拉伸 —— 不会变形
    assert.ok(Math.abs(Math.abs(designToScreenX(fit, 0) - designToScreenX(fit, 1080)) - 1080 * fit.scale) < 1e-6, name + ' 无变形');
    // 卡包
    const packX = 540 - LAYOUT.packW / 2;
    const packY = LAYOUT.packY - LAYOUT.packH / 2;
    assert.ok(rectInsideSafe(fit, packX, packY, LAYOUT.packW, LAYOUT.packH), name + ' 卡包不应被裁');
    // 定格主角卡（投影后尺寸）
    assert.ok(rectInsideSafe(fit, heroX, heroY, heroW, heroH), name + ' 主角卡不应被裁');
    // 标题：竖排模式下整段落在安全区内
    if (fit.mode !== 'landscape') {
      assert.ok(rectInsideSafe(fit, 120, 168, 840, 132), name + ' 标题安全区');
    }
  }

  // 1:1 要有构图（内容占满纵向），不是把 9:16 缩成一条细带
  for (const [w, h, name, minFill] of [[1080, 1080, '1:1', 0.88], [1080, 1440, '3:4', 0.85]]) {
    const fit = fitFor(w, h);
    const fill = (1580 - 168) * fit.scale / h;
    assert.ok(fill >= minFill, name + ' 内容带应占满纵向（实测 ' + fill.toFixed(3) + '）');
  }
});

ok('屏幕适配：横屏把舞台靠右、文案左对齐放进左栏', () => {
  const fit = fitFor(1362, 951);
  assert.equal(fit.mode, 'landscape');
  assert.equal(fit.textAlign, 'left');
  // 文案左边界在安全边内
  assert.ok(fit.ox + fit.textX * fit.scale >= 40 - 0.5, '文案左边界安全');
  // 标题宽度不超过左栏
  const colW = fit.ox - (fit.ox + fit.textX * fit.scale) - 12;
  assert.ok(fit.textFont * fit.scale * 9.6 <= colW + 1, '标题应放得进左栏（' + (fit.textFont * fit.scale * 9.6).toFixed(0) + ' <= ' + colW.toFixed(0) + '）');
  // 舞台整体在右半屏
  assert.ok(designToScreenX(fit, 540) > 1362 * 0.5, '舞台中心偏右');
  assert.ok(designToScreenX(fit, 1080) <= 1362 - 40 + 0.5, '舞台右边不压边');
});

ok('屏幕适配：反变换能把触摸点映射回设计坐标', () => {
  for (const [w, h] of [[1080, 2340], [1080, 1440], [750, 1334]]) {
    const fit = fitFor(w, h);
    const x = designToScreenX(fit, 321);
    assert.ok(Math.abs(screenToDesignX(fit, x) - 321) < 1e-6);
  }
});


ok('第 3 批厚度：右缘外扩只动右边，左缘不动（yaw=0 也能看到侧壁）', () => {
  const box = [-100, -50, 100, 50];
  const out = expandRightX(box, 200, 18);
  assert.equal(out[0], -100, '左缘不动');
  assert.equal(out[2], 118, '右缘外扩 18');
  assert.equal(out[1], -50, 'y 不变');
  assert.equal(out[3], 50, 'y 不变');

  const rd = createPackRender(32, 9, LAYOUT.packDepth, buildPalette(232, 236, 250));
  const b0 = polyBounds(rd.shape.outline);
  const b1 = polyBounds(rd.outlineR);
  assert.ok(Math.abs(b0.x0 - b1.x0) < 1e-6, '外扩后左缘不变');
  assert.ok(b1.x1 - b0.x1 > 17, '右缘至少外扩 17u');
  assert.ok(rd.outlineR.length === rd.shape.outline.length, '外扩不改变顶点数');
});

ok('第 3 批撕口：撕口线距顶 110u，内腔多边形比轮廓内缩', () => {
  const rd = createPackRender(32, 9, LAYOUT.packDepth, buildPalette(232, 236, 250));
  const fromTop = rd.shape.h / 2 - rd.shape.tearY;
  assert.ok(fromTop > 105 && fromTop < 115, `撕口线距顶 ${fromTop}`);
  const bo = polyBounds(rd.shape.outline);
  const bi = polyBounds(rd.innerPoly);
  assert.ok(bi.x1 - bi.x0 < bo.x1 - bo.x0 - 10, '内腔应比轮廓窄');
  assert.ok(rd.shape.upper.length > 8 && rd.shape.lower.length > 8, '撕口把正面拆成两片');
});

ok('第 3 批卡牌：圆角轮廓 + 4 圈厚度环 + 侧壁外扩', () => {
  const cr = createCardRender(LAYOUT.cardW, LAYOUT.cardH, LAYOUT.cardDepth);
  assert.equal(cr.ring.length / 2, 40);
  // 四角被切圆：不存在正好落在 (±hx, ±hy) 的顶点
  const hx = LAYOUT.cardW / 2;
  const hy = LAYOUT.cardH / 2;
  let sharp = 0;
  for (let i = 0; i < 40; i += 1) {
    if (Math.abs(Math.abs(cr.ring[i * 2]) - hx) < 0.01 && Math.abs(Math.abs(cr.ring[i * 2 + 1]) - hy) < 0.01) sharp += 1;
  }
  assert.equal(sharp, 0, '不应有直角顶点');
  // 圆角半径：右中点 x = hx，右上角点离角点约 ROUND_R·(1−cos45°)
  let maxX = 0;
  for (let i = 0; i < 40; i += 1) maxX = Math.max(maxX, cr.ring[i * 2]);
  assert.ok(Math.abs(maxX - hx) < 0.5, '卡宽应等于 LAYOUT.cardW');
  assert.ok(ROUND_R >= 7 && ROUND_R <= 30, '圆角在 7–30u 之间（参考 2.2% 宽）');
});

ok('第 3 批接触阴影：地面贴近卡包下缘，主光反方向 = 影子右下', () => {
  const li = createLights();
  // 影子方向 = −(sx, sz)：主光在左上偏后 → 影子右下
  assert.ok(li.sx < 0, 'sx 为负（影子向右）');
  assert.ok(li.sz < 0, 'sz 为负（影子朝相机 = 屏幕下方）');
  const gap = -LAYOUT.packH / 2 - LAYOUT.groundY;
  assert.ok(gap > 0 && gap < 20, `地面与包底间距 ${gap}u（接触阴影）`);
  assert.ok(worldY(LAYOUT.packY) + LAYOUT.packH / 2 > LAYOUT.groundY, '地面仍在卡包下缘之下');
});

console.log(`three / 3d test PASS (${checks} checks)`);
