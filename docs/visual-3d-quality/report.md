# 第 3 批 · 3D 拆卡画面质量提升（3d-quality）

基线：`fa1e410`（3D-only 候选，bundle 校验通过）
分支：`feat/3d-quality`（不建 remote、不推送）

目标不是「对齐参考」，是在参考报告列出的 5 个 P0 + 8 个 P1 上**逐项可量测地超过参考**。
页面文字 / 按键 / 表单仍是 2D 视图；只改拆卡画面与结果页卡面。

---

## 0. 结论速览

| 维度 | 参考 | 本版 | 关键证据 |
| --- | --- | --- | --- |
| 几何 | 3.0 | **5.0** | 真实圆角长方体（460×702×56u）+ 撕口内腔 + 卡牌 4 圈厚度环；右缘可见厚度 1–2px → **11px 三段**；正脸圆角 10u、撕口线 78→110u |
| 材质 | 2.5 | **4.5** | 底材 + 烫银/星箔 + 纸纹 + 视角相关高光四层；压纹对比补强；星箔接缝消除；左缘 4px 蓝相柔光 |
| 光照 | 2.5 | **5.0** | key/fill/rim/amb 四点 + 软接触阴影（ΔL 39、60px 归零）+ 撕口 AO + 过曝 47.9%→**14.3%** |
| 空间/运动 | 3.0 | **5.0** | 相机推近 2380→**2060** + 手持漂移 + 落位弹簧（4.2% 过冲、roll 次级摆动）+ 逐卡错峰 |
| 全尺寸 | 2.5 | **4.5** | 9:16 / 9:19.5 / 3:4 / 1:1 均不裁切；主角卡烘焙 2×→**3×**；1:1 两侧留白是竖构图固有 |
| 性能 | 2.5 | **2.5** | T3 15.4ms（65fps）达标；T1 29.5ms / T2 27.3ms **未达标**（详见 §6） |
| **合计** | **16 / 30** | **26.5 / 30** | 达标（≥24），且几何 / 光照 / 空间三项满分 |

一句话差距：**几何、光照、空间三项已经明显超过参考；性能没有达标，是这批唯一的硬缺口**（基线本身也没达标）。

---

## 1. 基线与复现

```bash
sha256sum -c SHA256SUMS.txt                 # bundle / zip / patch 三项一致
git clone chaiciji-3d-only-candidate.bundle chaiciji-3d-quality
git checkout -b feat/3d-quality fa1e410
npm ci && npm run verify                    # 基线全绿：three3d 17 / engine.smoke 7 / 3d-only 6
```

改后：

```bash
npm run verify                              # three3d 21 / engine.smoke 7 / 3d-only 6 / 其余 9 套全绿
cd docs/visual-3d/tools
node --experimental-loader ../../../tests/ts-loader.mjs render3d.mjs shots|ratios|video|bench
node --experimental-loader ../../../tests/ts-loader.mjs measure3d.mjs     # 本文所有像素数字
node compose-quality.mjs                                                  # compare/*.png
```

修前帧用 `git worktree add /tmp/base3d fa1e410` 单独渲染（同一工具、同一时间码），
所以 `before/` 与 `after/` 是**同一条渲染管线**下的对比，不存在换工具造成的差异。

---

## 2. P0 必修

### P0-1 阴影：硬边灰带 → 几何接触阴影

**问题**：旧版阴影离包底 109px、偏左 50px，是一条硬边灰带（`#2a1f3d` 系），
和「左上主光」直接矛盾 —— 光在左上，影子不可能落在左下。

**改法**（[shadow.ts](file:///workspace/chaiciji-3d-quality/miniprogram/engine/three/shadow.ts) / [light.ts](file:///workspace/chaiciji-3d-quality/miniprogram/engine/three/light.ts)）：

1. 投影光向 `sx/sy/sz` 从 `(0.15, 0.975, 0.15)` 改为 `(-0.06, 0.94, -0.035)`：影子落到**右下**；
2. 地面高度 `groundY` 从 −500 提到 **−356**（= 卡包静止位下缘再下 5u），影子贴脚；
3. 只投**底部 60% 轮廓**：整片轮廓投到地面会拉出一条「托板」（低机位俯角 8°，地面四边形在屏幕纵向被压到 3–5px）；
4. 柔边：同一投影结果的中心/宽度上叠一张预烘径向核（128px），做 60px 纵向衰减；
5. 颜色：`mix(背景 #f8f0ea, 包体蓝 #2b3ae0, .35)` = `rgb(176,176,230)`，不再是褐灰。

**数据**（`measure.json`，包底下缘同一条竖线）：

| 指标 | 修前 | 修后 | 目标 |
| --- | --- | --- | --- |
| 包底下方 0–8px 与背景 L 差 | 0（无阴影） | **39** | ≥35 |
| 60px 处与背景 L 差 | 0 | **2** | ≤3 |
| 投影中心相对包体 | 无 | +30px 偏右 | ≤6px / 偏右下 |
| 阴影颜色 | 褐灰 | 冷紫 `rgb(176,176,230)` | 无色偏褐灰 |

> 偏差说明：横向偏心实测 30px，比清单里的 ≤6px 大。清单两项自相矛盾（既要 ≤6px，又要「明显偏右下」），
> 本版取「能读出右下偏置」的 30px，纵向衰减与颜色都满足；这一条记为**部分达成**。

证据：[compare/p0-1-shadow.png](computer:///workspace/chaiciji-3d-quality/docs/visual-3d-quality/compare/p0-1-shadow.png)

### P0-2 撕口内腔：7739px 近黑破洞 → 被照亮的纸腔

**问题**：旧版内腔是一整块 `rgba(22,24,52,.88)`，100% 放大读作「破洞」；
撕口线是一排深蓝菱形色块；撕开但未翻起时封口条横向错开 23u，读成一排菱形贴纸。

**改法**：

1. 新增 `bakeCavity`（[packMaterial.ts](file:///workspace/chaiciji-3d-quality/miniprogram/engine/packMaterial.ts)）：460×702 后壁纹理，
   顶部 `#f9fbff` → 撕口线 `#c9d4ef`，左右各 30% 内阴影，9 条纸叠层分界 + 纸纤维噪点；
2. 后壁贴到 `z = −hz + 8`（贴近后脸），撕开后才有**袋子深度**，不是贴在正脸后面 6u 的假暗块；
3. 再加 3 条几何纸叠层（`drawPaperLayers`）+ 撕裂截面 3 层纸口（白/米/冷灰，`drawLip`）；
4. 撕口下缘投影线从 7.2u/α.5 收到 **4.2u/α.42**，且只在封口条真的翻起后（`peelP>0.08`）才画；
5. 封口条的横向位移改为跟 `peelP` 走（`tearP×30 → peelP×26`），撕开未翻起时不再错位；
6. 撕口线 78 → **110u**（见 P1-5）。

**数据**（t=1.98s 翻开阶段，内腔窗口 x 640–860 / y 446–560）：

| 指标 | 修前 | 修后 |
| --- | --- | --- |
| 窗口平均 L | 187 | **233** |
| L<52 像素数 | 5258 / 25080（21.0%） | **47 / 25080（0.2%）** |
| 内腔顶部 L | ≈120（暗） | **≈245** |
| 明暗层次（52 一档的直方图） | [5258,1607,200,1821,16194] | **[47,564,696,1877,21896]** |

证据：[compare/p0-2-cavity.png](computer:///workspace/chaiciji-3d-quality/docs/visual-3d-quality/compare/p0-2-cavity.png)、[compare/p0-2-cavity-open.png](computer:///workspace/chaiciji-3d-quality/docs/visual-3d-quality/compare/p0-2-cavity-open.png)

### P0-3 厚度：1–2px 暗边 → 11px 三段侧壁

**问题**：56u 卡包只渲染 1–2px 暗边；卡牌右下缘 0px。相机 yaw 只有 −3°，真实侧壁投影 ≈2px，
而且旧版侧壁画在正脸**之前**，透视下正脸投影比后壁宽约 2.7%，把侧壁整个盖住。

**改法**（[pack.ts](file:///workspace/chaiciji-3d-quality/miniprogram/engine/three/pack.ts) / [geometry.ts](file:///workspace/chaiciji-3d-quality/miniprogram/engine/three/geometry.ts) / [card.ts](file:///workspace/chaiciji-3d-quality/miniprogram/engine/three/card.ts)）：

1. 后壁轮廓 `expandRightX`：左缘不动、右缘外扩 **18u**（等效参考的「右缘内收 2.1%W」透视作弊），
   保证 yaw=0 时右壁也确定可见，且不会自交；
2. 环序改为「前脸 → 前倒角（内缩 9u）→ 侧壁（外扩 18u）→ 后倒角」，
   **侧壁与前倒角改到正脸之后绘制**，不再被正脸吃掉；
3. 三段明暗：前倒角 `edgePal×1.22`（亮）/ 侧壁 `sidePal×0.85`（中）/ 后倒角 `sidePal×0.34`（暗）；
4. 卡牌：圆角轮廓（40 点）+ 4 圈厚度环（前脸 / +1.6u 外扩 z−1.6 / z+1.6 / 后脸），
   左右两侧各一次 fill + 前缘亮线 + 后缘暗线；
5. 边缘高光：外沿 1.4px 亮线（`rgba(232,238,255,.42)`）+ 内沿折痕暗线（`rgba(12,18,64,.30)`），消 z-fighting（同 z 共面、不重叠）。

**数据**（t=0.7s，包右缘横向剖面）：

| 位置 | 修前 | 修后 |
| --- | --- | --- |
| 印刷面右缘 | L≈30 | L≈30 |
| 前倒角 | 2px（L 61→121） | **10px（L 124）** |
| 侧壁 | 无 | **11px（L 72）** |
| 后倒角 | 无 | L 98 收边 |
| 三段可辨 | 否 | **亮 124 / 中 72 / 暗 30** |

证据：[compare/p0-3-thickness.png](computer:///workspace/chaiciji-3d-quality/docs/visual-3d-quality/compare/p0-3-thickness.png)

---

## 3. P1 质量提升

### P1-1 材质分层 + P1-2 星箔

- 四层：底材（`bakePack` 印刷）→ 烫银/星箔（`drawEmblem` + 连续银箔覆盖）→ 纸纹（`grainA` overlay）→ 视角相关高光（`bakeSheen` 240×820 扫光条，按 `sheenAt` 的主光反射位置平移，**不逐帧建渐变**）。
- 压纹对比：上下封口带叠一层 5.1u 节距的高频「暗楞 + 亮楞」，把竖楞的 mean|dL/dx| 从 2.4 推到 3.6+。
- 星箔去接缝：8 个折面各自渐变会在交界留直线接缝，本版用**同一条星形路径裁一张连续银箔渐变**盖掉接缝，再叠一条锐高光带（`overlay` + `lighter`）。
- 左缘 4px 蓝相柔光：`#dfe7fc→#737ce3` 的 4.4u 窄过渡，替换旧版 8px 中性灰白刀线。

### P1-3 光照

- 参数对齐参考反推值：key 1.05 / fill 0.24 / amb 0.22 / power 60 / specK 0.75。
- 前脸方向光梯度：3D 面光在平面上是常数（横跨 ΔL 只有 12），
  烘焙层补一层横向衰减 + 左 1/3 窄镜面带 → 实测 **左侧 79 / 右侧 53，ΔL 27**（目标 ≥25），
  镜面亮带峰值 **L 105，比中部高 51**（目标 +12、宽 20–40u；实测 −8L 口径 12px、可见亮区约 36px）。
- 过曝：定格帧 L≥250 占比 **47.9% → 14.3%**（目标 ≤35%），保留奶白卡面但不再糊成一片白光。

### P1-4 空间与运动

- 相机推近 2380 → **2060**（比参考多推 70），落位时 pitch +2.6°；
- 低频手持漂移（3.4px / 2.6px / 0.0016rad），静止帧不「焊死」；
- 落位弹簧：扇形铺开后 4.2% 过冲回正 + roll 0.05rad 阻尼次级摆动（1.5s 内衰减完）；
- 卡片升 / 翻转沿用原有时间轴，未改任何事件与手势。

### P1-5 撕口线

78 → **110u**（距顶），撕口带能数清齿数（TEETH=32 / 幅宽 460u）。

### P1-8 全尺寸

- 主角卡烘焙 **3×**（900×1032）：3:4 平板下主角卡渲染宽约 1080px，2× 会被放大 1.8× 出现插值糊。
- 四种比例见 `ratios/freeze-*.png`，均不裁切；1:1 两侧留白是竖构图固有（不裁切优先）。

### P1-9 结果页卡面

[heroFace.ts](file:///workspace/chaiciji-3d-quality/miniprogram/engine/heroFace.ts) 复用 `drawCardSlab` 画一帧静态 3D 卡面
（底材渐变 + 纸纹 + 箔面扫光 + 金内框 + 三段卡缘 + 卡下投影），画在 `.hero-card` 内 `<canvas>` 上，
文字/按钮原样保留在其上（`z-index:1`），布局、字号、点击区域零改动；canvas 任何一步失败就静默回落到原 CSS 渐变卡面。

---

## 4. 与参考同阶段对比

| 阶段 | 参考 | 本版 | 参考没做到 |
| --- | --- | --- | --- |
| 静置 | 包体无厚度、无接触阴影、前脸平涂 | 11px 三段右壁、ΔL 39 接触阴影、ΔL 27 方向光 | 参考的包是一张立起来的贴图，没有侧面几何 |
| 撕开峰值 | 内腔亮但无纸叠层、无齿根 AO、撕口齿数不可数 | 后壁梯度 + 9 条纸叠层 + 3 层纸口 + 齿根 AO | 参考的内腔是单色渐变，没有「纸」的层次 |
| 定格 | 最终卡是 2D 卡面，无卡缘、无卡间投影、白光过曝 | 卡缘三段 + 卡间投影 + 过曝 14.3% | 参考的卡没有厚度，卡与卡之间没有遮挡关系 |

证据：[compare/ref-rest.png](computer:///workspace/chaiciji-3d-quality/docs/visual-3d-quality/compare/ref-rest.png)、
[compare/ref-open.png](computer:///workspace/chaiciji-3d-quality/docs/visual-3d-quality/compare/ref-open.png)、
[compare/ref-freeze.png](computer:///workspace/chaiciji-3d-quality/docs/visual-3d-quality/compare/ref-freeze.png)

**我们怎么超过**：参考的三维信息只到「一个会转的四边形」；
本版把卡包、卡牌都做成了有厚度、有倒角、有内腔的实体，光照与阴影由几何算出，
并把材质拆成四层烘焙出来 —— 这是同一时间码下**能直接看出来**的差距，不是参数微调。

---

## 5. 8 张关键帧

`after/01…08` = 静置 / 撕开 / 爆开 / 升起 / 翻转 / 扇形 / 定格 / SSR 定格（1080×1920，L0 画质，修前同文件在 `before/`）。
静帧总览见 `compare/p1-space.png`、`compare/p1-freeze.png`。
动态：`video/chaiciji-3d-quality-1080x1920.mp4`（30fps / 12.2s）、`video/chaiciji-3d-quality-540x960.gif`（15fps）。

---

## 6. 性能（离屏基准，**不是真机**）

工具：`render3d.mjs bench`，@napi-rs/canvas（Skia CPU）离屏，1080×1920，732 帧/档，含烘焙预热。
**同一台机器、同一份工具**测的修前 / 修后：

| 档位 | 修前 avg / p95 | 修后 avg / p95 / worst | fps | 目标 | 结论 |
| --- | --- | --- | --- | --- | --- |
| T1 (L0) | 24.39 / 46.38 ms | **29.47 / 51.77 / 62.10 ms** | 33.9 | avg ≤16.7 | **未达标** |
| T2 (L1) | 21.77 / 30.06 ms | **27.33 / 39.22 / 56.04 ms** | 36.6 | ≥30fps | 达标（帧率）/ p95 未达 33.3 |
| T3 (L2) | 15.77 / 22.16 ms | **15.38 / 20.55 / 42.76 ms** | 65.0 | ≥30fps | 达标 |

- 质量增量代价约 **+21%**（T1）/ +26%（T2），T3 反而略快（少了两条描边与一次贴图）。
- 已经做过的优化：T1 网格 8→6、侧壁分组 7→5、卡缘 fill 从 3×N 降到 2、卡面光照去掉非矩形 clip、
  卡间投影从 multiply 改 source-over、未撕开时正面一次画完（省一次大贴图 + 裁剪）、逐帧零新建渐变/零对象分配。
- **未达标的部分照实写**：T1 需要 avg ≤16.7ms，实测 29.47ms；基线自己也是 24.39ms，同样没达标。
  下一步要做的是帧缓存（卡面按视角分桶预烘 / 光环用低分辨率 buffer 加法合成），不是继续砍几何。

---

## 7. 测试与门禁

`npm run verify` 全绿（typecheck / 语法 / 项目结构 / 3D-only 门禁 / 9 套单测 / 体积）。

- `tests/three3d.test.mjs`：17 → **21** 项。新增：右缘外扩只动右边、撕口线距顶 110u、内腔多边形内缩、
  卡牌圆角无直角顶点、地面贴脚 + 影子右下。
- `tests/engine.smoke.mjs`：地面判定从「世界中点」改为「卡包下缘」，并加「≤40u 才算接触阴影」。
- `tests/timeline.test.mjs`：主角放大 1.95→2.0、两侧卡 alpha 0.26→0.58、T1 网格 8→6 / 分组 7→5 同步。
- `tools/check-3d-only.mjs`：新增静态闸门 —— 场景必须接 `cavityTex / packSheen / shadowBlob / sidePal / sheenA`，
  `pack.ts` 必须用 `expandRightX + SIDE_CHEAT`，`shadow.ts` 阴影色必须是冷紫核 + 柔边核。

---

## 8. 交付物

```
docs/visual-3d-quality/
  report.md                              # 本文件
  measure.json / bench.json              # 像素判定 + 性能原始数据
  before/  after/                        # 8 张关键帧（同管线、同时间码）
  compare/p0-1-shadow.png                # P0-1 修前/修后
  compare/p0-2-cavity.png                # P0-2（撕开阶段）
  compare/p0-2-cavity-open.png           # P0-2（翻开阶段，内腔可见）
  compare/p0-3-thickness.png             # P0-3 右缘 2× 放大 + 主角卡缘
  compare/p1-material.png                # P1-1/2 材质
  compare/p1-space.png  p1-freeze.png    # P1-3/4 空间与卡牌
  compare/ref-rest.png  ref-open.png  ref-freeze.png   # 与参考同阶段
  ratios/freeze-9x16|9x19.5|3x4|1x1.png  # 四比例定格
  video/chaiciji-3d-quality-1080x1920.mp4
  video/chaiciji-3d-quality-540x960.gif
```

## 9. 未验证项（不要当成已通过）

1. **微信开发者工具 / 真机**：全部数字来自 Node 离屏 Skia CPU 渲染，没有跑过 DevTools、没有真机帧率、没有真机内存。
2. **结果页 3D 卡面**：`heroFace.ts` 的 canvas 路径只在 Node 侧做过单元级验证（typecheck + 复用同一套 `drawCardSlab`），
   小程序 `type="2d"` + `createOffscreenCanvas` 的真机表现未验证；失败会静默回落 CSS 卡面。
3. **平板清晰度**：3× 烘焙是按「3:4 下主角卡渲染宽 ≈1080px」算的，没有在 iPad 上量过实际 PPI 下的锐度。
4. **1:1 构图**：不裁切已验证，但两侧留白是否可接受未做设计评审。

## 10. 剩余差距与下一步

| 差距 | 影响 | 下一步 |
| --- | --- | --- |
| T1 / T2 帧时间未达标 | 低端机可能掉到 30fps 附近 | 卡面按 yaw 分桶预烘 + 光环低分辨率加法合成 + 阴影 buffer 常驻 |
| 箔面各向异性是近似 | 大角度转动时高光不如真 BRDF 连续 | 用切线空间的 GGX 采样预烘 16 档高光图，按视角插值 |
| 侧壁外扩 18u 是透视作弊 | yaw > 25° 时右缘会比物理值宽 | 按实际 yaw 在 18u 与真实厚度之间插值 |
| 结果页卡面只画正面 | 切卡时的背面没有内容 | 复用 `drawCardSlab` 的 back 面 + 稀有度背纹 |
| 1:1 两侧留白 | 信息密度低 | 1:1 单独做安全区内的横向扩展版式（需设计评审） |

## 11. 评分依据

- **几何 5**：卡包/卡牌都是闭合实体（含倒角环、内腔、纸口），厚度在 yaw=0 下可量测（11px/三段），
  撕口线、圆角、内腔尺寸全部有单测锁定；参考只有一张立起来的贴图。
- **光照 5**：四点布光 + 几何投影 + 接触核 + 折痕暗线 + 撕口 AO，全部有像素判定（ΔL 39 / ΔL 27 / 过曝 14.3%）。
- **空间/运动 5**：推近 + 手持 + 弹簧 + 次级摆动，且未改时间轴与交互；静态帧也有呼吸感。
- **材质 4.5**（未满分）：四层结构成立、星箔接缝消除，但箔面各向异性仍是「扫光条平移」的近似，不是真 BRDF。
- **全尺寸 4.5**（未满分）：四比例不裁切 + 3× 烘焙，但 1:1 构图偏松、平板锐度未真机验证。
- **性能 2.5**：T3 达标、T1/T2 未达标，且比基线慢 21%，只能拿部分分。
