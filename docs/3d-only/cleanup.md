# 拆卡画面 2D 残留清理（3D-only）

- 分支：`feat/3d-only-visuals`（从 `8398f34` 切出；未建 remote、未推送）
- 基线：`8398f34` `feat(ceremony): 拆卡演出改为真 3D 软件光栅`（bundle sha256 `0c568d27…f6e`，已校验）
- 范围：只清理「拆卡画面层」的 2D 残留；页面 WXML / WXSS / 按键 / 表单 / 弹窗 / 路由 / 抽卡数值 / 存储 key 全部未动
- 门禁：`npm run verify` 全绿（110 项测试）；新增 `tools/check-3d-only.mjs`，并接入 `npm run verify`
- 体积：主包 602,663 B → **588,559 B**（−14,104 B）；合计 4,183,169 B → 4,169,065 B

> **边界声明**：本轮只做 Node 侧静态扫描、mock Canvas 断言与离屏 `@napi-rs/canvas` 抽帧。
> **未运行微信开发者工具编译，未做真机预览，不声称 DevTools / 真机通过。** 人工验收项见第 7 节。

---

## 1. 判定口径

| 类别 | 处理 | 例子 |
|---|---|---|
| 2D 画面渲染 | 删除，或改为 3D 几何 | 卡包/卡牌/卡背精灵、`scaleX` 挤压翻转、椭圆/贴图阴影、片尾平面卡包、2D 粒子 |
| 2D 程序化纹理 / 文字贴图 | **保留**，作为 3D 材质输入 | 卡面、卡背、卡包印刷面、光晕、背景底图、透视纹理四边形 |
| 页面交互 UI | **保留 2D** | WXML / WXSS 的按钮、表单、弹窗、结果页文案卡片 |
| HUD 文字 / 光效 / 手势反馈 | 保留，但不参与对象渲染 | 阶段标题、操作提示、稀有度横幅、爆开闪白、手指轨迹 |

「3D-only」指**画面里的对象（卡包、卡牌、纸屑、光环、阴影）全部由 3D 几何 + 透视投影产生**；
文字排版、按钮等交互层与光效仍由 Canvas 2D 绘制，这是产品约束，不是 2D 兜底。

---

## 2. 2D 残留清单（行号均指基线 `8398f34`）

| 文件:行 | 残留内容 | 用途 | 处置 | 理由 |
|---|---|---|---|---|
| `engine/flip.ts:1-38` | `flipState()`：`scaleX = |cos|` 挤压 + 明暗 + 中点换面 | 旧版「伪 3D 翻转」 | **删除** | 3D 卡牌已绕 y 轴转整圈（`flipYawAt`），`scaleX` 属 2D 兜底；仅测试引用 |
| `engine/particles.ts:76-331` | 2D 纸屑 / 星光 / 飘带 / 尘埃（屏幕坐标闭式解） | 旧版爆开粒子 | **删除** | 运行时无人引用；3D 版走 `three/particles3d.ts`（深度排序 + 尺寸随距离衰减） |
| `engine/draw.ts:97-103` | `drawSprite()` 平面精灵贴图 | 通用 2D 精灵 | **删除** | 唯一调用点是背景兜底，改为直接纹理 blit |
| `engine/draw.ts:109-136` | `drawPackFallback()` 矢量卡包 | 无离屏画布时的 2D 兜底 | **删除** | 已无调用；3D 路径无纹理时用几何纯色面，不需要 2D 卡包 |
| `engine/draw.ts:138-153` | `drawCardFaceFallback()` 矢量卡面 | 同上 | **删除** | 同上 |
| `engine/draw.ts:155-166` | `drawCardBackFallback()` 矢量卡背 | 同上 | **删除** | 同上 |
| `engine/draw.ts:50-54` | `fillRound()` | 仅被上述 2D 兜底使用 | **删除** | 随调用方一起移除 |
| `engine/draw.ts:71-79` | `fitFont()` | 仅被 2D 卡面兜底使用 | **删除** | `art.ts` 有独立的材质排版 `fitFont`，不共享 |
| `scenes/ceremony.ts:57` | `import { drawSprite }` | 引入 2D 精灵画法 | **删除导入** | 改为内联 `ctx.drawImage` 纹理 blit |
| `scenes/ceremony.ts:687` | 片尾 `drawImage(art.shadow, …)` | 片尾卡包下的平面椭圆阴影贴图 | **删除** | 片尾改为 3D 卡包实体，阴影由几何投影承担 |
| `scenes/ceremony.ts:688` | 片尾 `drawImage(art.pack, …)` | 片尾把卡包当 2D 精灵贴 | **删除** | 改为复用 `drawPack3D()` 渲染 3D 卡包（含厚度 / 倒角 / 光照） |
| `scenes/ceremony.ts:859` | `drawContactAO(art.shadow, …)` | 主角卡脚下的平面 AO 贴图 | **删除** | 与地面几何投影重复；平面贴图阴影属残留 |
| `scenes/ceremony.ts:894` | `drawSprite(art.bg, …)` | 背景兜底 | **改为直接 `drawImage`** | 背景是程序化纹理，不是对象精灵 |
| `engine/art.ts:49, 727-731` | `Art.shadow` 径向阴影贴图 | 片尾阴影 + 接触 AO | **删除** | 随两个调用点一起移除 |
| `engine/three/shadow.ts:101-119` | `drawContactAO()` | 用 `drawImage` 贴平面暗斑 | **删除** | 地面阴影只保留「沿主光投影的几何四边形」 |

### 2.1 删除文件

```
miniprogram/engine/flip.ts        （38 行）
miniprogram/engine/particles.ts   （331 行）
```

`engine/draw.ts` 从 166 行缩到 100 行，只保留纹理烘焙与 3D 光栅共用基元。

---

## 3. 保留的纹理生成项（白名单）

`tools/check-3d-only.mjs` 维护白名单，并要求每个文件头部注明用途：

| 文件 | 用途 | 为什么不是 2D 画面 |
|---|---|---|
| `engine/art.ts` | 卡面 / 卡背 / 卡包印刷面 / 光晕贴图 | 只产出离屏位图，交给 `three/card.ts`、`three/pack.ts`、光晕 billboard 使用 |
| `engine/packMaterial.ts` | 卡包印刷层、纸纹、覆膜、压纹、封口 | 只产出材质位图，贴到 3D 前脸 / 封口条 |
| `engine/draw.ts` | 路径、星形、字距、圆角等基元 | 只供纹理烘焙与 3D 光栅（3D 星形粒子 / 光环折线）调用，无对象画法 |
| `engine/three/texture.ts` | 透视纹理四边形（自适应切格 + 仿射） | 把 2D 贴图映射到 3D 平面，是 3D 管线的一部分 |

仍在画面里、但**不属于对象渲染**的 2D 绘制（均保留）：

| 位置 | 内容 | 保留理由 |
|---|---|---|
| `scenes/ceremony.ts` `drawHeadline` / `drawHint` / `drawBanner` / `drawEnd` 文字 | 阶段标题、操作提示、稀有度横幅、片尾品牌字 | HUD / 文案排版，不是卡包或卡牌的 2D 兜底 |
| `drawBurstFlash` | 爆开瞬间整屏闪白 + 径向光 | 光照后期效果，无对象几何 |
| `glowBillboard` | 稀有度 halo 贴图 | 面向相机的 3D billboard，尺寸按相机深度 `sizeAt()` 缩放 |
| `glowRings` | 卡牌平面上的 3D 圆环（44 段折线逐点投影） | 几何投影结果，不是平面圆环贴图 |
| `drawTrail` | 手指划封口轨迹 | 交互反馈，不是画面对象 |
| 背景 `art.bg` / `endBg` / 地面暖光 | 程序化背景纹理与光斑 | 纹理底图 / 光效，cover 铺满 |

---

## 4. 片尾（结果画面）的 3D 化

- 片尾不再贴 `art.pack` / `art.shadow` 精灵，改为调用 `drawPack3D()` 渲染**有厚度、倒角、逐面受光**的卡包；
  通过 `PackDrawOpts.scale` 缩放到原设计尺寸（250 设计像素宽），朝向由 `tiltY/tiltX` 控制，仍走同一透视相机。
- 片尾品牌文字、蓝底面板、网点与星尘不变（文案层，非对象渲染）。
- 离屏抽帧核对：`end-12000`（五连片尾）与 `end-12300`（单抽片尾）均显示 3D 卡包，无平面贴图。

**结果页 `pages/result/index` 说明**：该页的最终卡牌是 WXML/WXSS 文案卡片
（`result/index.wxml:34-45` `.hero-card` / `.hero-word` 等），页面内没有 `<canvas>`，也不存在 2D 绘制。
按「页面文字与交互 UI 保持 2D、不改结果页布局和按钮」的约束，本轮**不改该页**。

---

## 5. T1 / T2 / T3 验证

三档都走同一套 3D 管线（透视相机、六面卡包、薄板卡牌、逐面光照、深度排序）；差异只有预算：

| 项 | T1 (L0) | T2 (L1) | T3 (L2) |
|---|---|---|---|
| 正面纹理网格 | 8 | 4 | 2（仍 ≥2，保留 3D 几何） |
| 轮廓段数 / 倒角 | 44 / 9 | 32 / 9 | 20 / 5 |
| 侧壁分组 | 7 | 6 | 4 |
| 地面几何阴影 | 开（1/4 缓冲 + 放大柔边） | 开 | **关** |
| 内腔 / 撕裂截面 | 开 | 开 | **关** |
| 纸屑 / 星光 / 飘带 / 尘埃 | 220 / 46 / 10 / 26 | 120 / 24 / 6 / 12 | 60 / 12 / 3 / 0 |
| 镜头运动 | 推近 + 环绕 + 震动 | 同 T1 | **静止机位（投影仍是 3D）** |
| `scaleX` / 2D 精灵 / 2D 淡入 | 无 | 无 | 无 |

验证证据：

1. `tests/3d-only.test.mjs`（新增 6 项）
   - T3 预算：`shadow=0`、`camera=false`、`cavity=false`、`mesh=2`、粒子只减不清零；
   - T3 五连在爆开与定格两帧仍产生 `transform`（透视四边形仿射）、`clip`（逐格裁剪）、`drawImage`（纹理）、`fill`（逐面填充）；
   - T3 帧内 `setTransform=0`，证明阴影缓冲确实关闭；
   - 单抽 T3 同样走透视贴图；
   - 三个场景文件不含 `scaleX` / `flipState` / `stripeCount` / 2D 兜底函数 / 平面精灵 `drawImage`；
   - 运行期 80 个 `.ts` 无任何文件 import 已删除的 2D 模块或旧 2D 场景。
2. `tests/engine.smoke.mjs` 维持「三档都能渲染且走透视贴图」断言。
3. `tests/timeline.test.mjs` 增加「翻转是 3D yaw 整圈 0 → π → 2π」断言，替换原 `flipState` 用例。
4. 离屏抽帧（`@napi-rs/canvas`，1080×1920）：T1 定格、T3 定格、撕口、片尾各一帧，人工查看均无平面精灵 / 椭圆阴影贴图。

---

## 6. 门禁规则（`tools/check-3d-only.mjs`）

`npm run check:3d`，并已插入 `npm run verify`（位于 `check:project` 之后、`test` 之前）。

| 规则 | 检查内容 |
|---|---|
| 场景引用 | `scenes/ceremony.ts`、`single.ts`、`five.ts` 不得 import `flip` / `particles` / `sprites2d` / `draw2d` / 旧 `*2d` 场景 / `visual-prototype` |
| draw 白名单 | 场景从 `draw.ts` 只能引入纹理基元；引入 `drawSprite` / `drawPackFallback` / `drawCardFaceFallback` / `drawCardBackFallback` / `fillRound` 直接失败 |
| 2D 符号 | 场景内出现 `scaleX` / `flipState` / `stripeCount` 失败 |
| 平面精灵 | 场景内 `drawImage(...art.pack/shadow/back/faces/vignette...)` 失败（对象必须走 3D 实体） |
| 文件残留 | `engine/flip.ts`、`engine/particles.ts`、`engine/draw2d.ts`、`engine/sprites*.ts`、`scenes/*2d.ts`、`scenes/legacy.ts` 存在即失败 |
| 全局引用 | 运行期任何 `.ts` import 上述已删除模块即失败 |
| T3 预算 | `confetti: 60` 的 T3 行必须同时满足 `shadow: 0`、`camera: false`、`cavity: false`、`mesh ≥ 2`；`engine/ceremony.ts` 不得出现 `scaleX` |
| 纹理白名单 | 4 个纹理模块必须存在，且头部注释注明「材质 / 纹理 / 贴图」用途 |
| 3D 主路径 | 场景必须调用 `drawPack3D` / `drawCardSlab` / `emitFx3D` / `shadowPass`；`single.ts` / `five.ts` 必须复用 `createCeremonyScene` |

门禁做过反向验证：临时写入 `scaleX` 或恢复 `engine/flip.ts`，脚本均以退出码 1 失败，不是假绿。

---

## 7. 尚未验证 / 未闭环项（不要当成已通过）

- **DevTools 编译与预览**：未运行微信开发者工具，未做模拟器编译。
- **真机表现**：未在 Android / iPhone 实机运行；T1/T2/T3 的实际帧率、发热、降档时机均无真机数据。
- **片尾 3D 卡包的观感**：只做了离屏单帧（1080×1920），未在 9:19.5 / 3:4 / 1:1 真机比例与不同 DPR 下核对构图。
- **几何阴影的柔边**：1/4 缓冲放大路径未在真机旧内核看观感；极老基础库无离屏画布时会直接填主画布（只少柔边）。
- **T3 观感差异**：只确认仍是 3D（减面 / 减粒子 / 关阴影），未做 A/B 主观评测。
- **手势轨迹 / HUD 文字**：仍是 Canvas 2D 绘制，按约束保留；若产品要求「文字也 3D 化」，需另立需求（需把文案烘成贴图上 3D 平面，属于新特性而非残留清理）。
- **结果页**：仍是 WXML/WXSS 文案卡片，未接 3D 定格帧；本轮按「不改结果页布局和按钮」保留。

---

## 8. 复现

```bash
npm ci
npm run verify                 # 含 check:3d 与 3d-only.test.mjs
node tools/check-3d-only.mjs   # 单独跑 3D-only 门禁
```

离屏抽帧（开发期，依赖不进包）：

```bash
cd docs/visual-3d/tools && npm install
node --experimental-loader ../../../tests/ts-loader.mjs render3d.mjs shots
```

`shots` 会重写 `docs/visual-3d/frames/`；只想核对片尾时，用临时脚本渲染 `t ≥ cue.end.a` 的单帧即可。
