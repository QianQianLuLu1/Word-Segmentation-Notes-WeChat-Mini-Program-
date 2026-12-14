# 拆词记 · 微信小程序版 开发实施方案

> 版本：v1.0（方案稿）
> 适用范围：微信小程序原生工程（TypeScript + WXML + WXSS），完全离线运行
> 状态：**待评审**。文中所有标注 `待产品确认` / `需验证` 的条目，均为本方案自行设定或尚未在真机/官方文档逐条核对的假设，**不是既有产品逻辑的沿用**。

**目录**

0. 事实边界与前提声明
1. 产品与技术目标
2. 关键决策：WebView 内嵌 H5 vs 原生 Canvas 2D（含备用通信协议）
3. 目录结构与体积预算
4. 分包预下载与按需加载策略
5. 页面路由结构（含五连抽状态机）
6. 动画引擎方案（时间轴 / 手势 / 翻转 / 光效 / 降级）
7. 数据层设计（Schema / 规模 / 分片 / 概率 / 存储）
8. 已安装 Skill 的调用方式与接口适配说明
9. 关键代码框架
10. 三档学习模式定义
11. 离线资源打包与体积优化
12. 风险与限制（假设清单 / 待验证清单）
13. 实施顺序与验收
14. 附：一页速查

---

## 0. 事实边界与前提声明

### 0.1 已确认的现状

| 事项 | 结论 | 依据 |
| --- | --- | --- |
| 团队仓库中是否存在「拆词记」代码 | **不存在**。四个团队仓库（MeowStarMap、MeowStarMap 官网、FlashGaze、Urban-Climate-Risk-Sentinel）均与本产品无关 | 团队仓库清单与仓库指引 |
| 是否已有三档学习模式的既有定义 | **不存在**。本方案的三档模式（入门/进阶/精通）完全按用户需求原文自建 | 同上 |
| 是否已有单词卡数据结构 | **不存在**，本方案自定义 Schema 与分片格式 | 同上 |
| 可直接复用的现成动画代码 | **没有可移植到小程序的现成代码**，仅有可参考的接口契约与数值经验 | 见第 8 章 |

结论：这是一次**从零设计**，不是迁移既有实现。任何"沿用原有逻辑"的表述都是错误的，评审时请以此为准。

### 0.2 已安装 Skill 的真实形态（摘要）

| Skill | 真实依赖 | 真实入口 | 能否直接跑在微信小程序 |
| --- | --- | --- | --- |
| `pack-opener`（`pack-opener-js` 0.10.1） | `pixi.js ^8.3`（devDep 实为 8.20.0）、DOM（`HTMLElement`、`PointerEvent`、`Image`、`canvas`）、React 18/19 或 `react-native-webview` + `react-native-reanimated` | `createPackOpener(target: HTMLElement, options, {onEvent})`，返回 `Promise<PackOpenerInstance>`；另有两个包装入口 `pack-opener-js/react`、`pack-opener-js/native` | **不能**。无 DOM、无 `PointerEvent`、无 WebGL 上下文（`canvas type="webgl"` 与之不兼容），`createPackOpener` 第一步 `target.appendChild(canvas)` 就无对应物 |
| `pokemon-cards-css` | 纯 CSS + Svelte 交互参考实现，纹理 4.8MB（`public/img`） | `public/css/cards/base.css` + `public/css/cards.css` + 22 个稀有度 CSS；`src/lib/components/Card.svelte` 写 CSS 变量 | **不能**。WXSS 对 `mix-blend-mode`、`clip-path`、`filter` 的支持不一致（需逐项真机验证），且 GPL-3.0 许可有传染性 |
| `interaction-design` | 纯知识/模式库（CodePen 级示例，Framer Motion 语法） | 无 API，只有 timing / easing 规范 | **部分可用**：仅取时间与缓动数值，改写成 JS 缓动函数供 Canvas 使用 |
| `ui-ux-pro-max` | 本地 Python 检索库（`scripts/search.py` + CSV 数据） | `python3 scripts/search.py "<query>" --design-system` 输出配色/字体/风格 | **可用作设计输入**，但其输出的 Google Fonts 远程字体不可用（违反离线要求） |

### 0.3 微信侧硬约束（本方案的边界）

| 约束 | 数值/规则 | 对本方案的影响 |
| --- | --- | --- |
| 主包体积 | ≤ **2 MB** | 动画引擎、首屏、基础卡面、音效、索引必须全部塞进主包，预算见第 3 章 |
| 单个分包体积 | ≤ **2 MB** | 音频必须拆成多个分包（每包 ≤1.9MB 留余量） |
| 全部分包合计 | ≤ **20 MB** | 总预算 9.58MB，余量 10.42MB |
| 网络 | 禁止任何网络请求 | 无 CDN、无远程字体、无远程图片、无在线 TTS、无在线词库 |
| 帧率 | 目标 ≥ 30fps | 以 33.3ms/帧为预算基线，而非 16.7ms |
| Storage | 单 key ≤ 1MB，单小程序总量 ≤ 10MB | 学习记录必须分片 + 写入节流 |
| `web-view` | 仅加载 https 且需配置**业务域名**（需备案）；个人主体小程序不支持；组件**全屏覆盖**，不能与页面局部混排 | 直接判死"内嵌本地 H5 离线包"路线，详见第 2 章 |

其中最容易被忽略的一条：**分包不是安装即下载**。小程序安装时只落地主包，分包在首次进入（或 `preloadRule` 预下载）时才下载。因此"完全离线"必须做到：**首启即可玩的完整闭环全部在主包内**，分包只承载可延后内容，并提供"离线包安装"引导。这是 3.4 节的核心结论。

---

## 1. 产品与技术目标

### 1.1 目标

1. 单抽 / 五连抽的"拆卡"演出：划封口 → 包装碎裂粒子 → 卡牌升起 → 3D 翻转 → 稀有度光效，全程离线、≥30fps。
2. 卡片内容来自 CET-4 / CET-6 词表，含单词、音标、词性、中文释义、英文例句（可选中文例句）。
3. 三档学习模式，差异化明确、判定可执行。
4. 主包 2MB 内可玩，分包 20MB 内可扩展。

### 1.2 非目标（本期不做）

- 付费抽卡、卡牌交易、任何变现机制（规避"随机抽取类目"审核风险）。
- 在线排行榜、云同步、账号体系（与离线冲突）。
- 例句语音朗读（体积不可承受，详见 12.3，列为 `待产品确认`）。
- `burst` / `carousel` / `royalSlice` / `deck` 四种 pack-opener 变体（本期只做 `slice` 与"网格逐张"两种机制）。

---

## 2. 关键决策：WebView 内嵌 H5 vs 原生 Canvas 2D

### 2.1 两条路线的真实可行性

**路线 A：`web-view` 内嵌 H5 包（把 pack-opener 原样搬进来）**

技术上 `pack-opener` 只需要一个 `HTMLElement` 和 WebGL，H5 页面里一切正常。但落到微信小程序：

1. `web-view` 的 `src` 必须是 **https 且已在小程序后台配置为业务域名**，域名需 ICP 备案。**无法加载小程序包内的本地 HTML**（`wxfile://` / 包内相对路径不被接受，需以官方文档与真机为准，但无论哪版文档都没有"离线加载本地 HTML"的口子）。
2. 因此路线 A 天生需要一台常在线服务器 → **与"完全离线"直接冲突**，一票否决。
3. 即便放弃离线：`web-view` 是**整页覆盖**组件，不能作为页面中的一个"演出区域"与其他 WXML 混排；小程序导航栏、自定义 tabBar、支付/分享按钮都无法与它同层叠放。**手势同样没有穿透**：web-view 内的触摸事件不会冒泡到小程序，小程序也无法向其注入指针事件；用 `cover-view` 盖上去会直接拦截点击，而不是把点击透传下去。
4. 通信极弱：H5 → 小程序只有 `wx.miniProgram.postMessage`，且官方明确"仅在小程序后退、组件销毁、分享、复制链接时触发"（需实测触发时机）；小程序 → H5 只能改 `src` 重新加载，**没有持续双向通道**（`eventChannel` 只在 `wx.navigateTo` 打开的小程序页面之间有效，**到不了 web-view 内的 H5**）。
5. 首帧成本：`src/native/sceneBundle.js` 实测 **1.9MB（1,962,549 字节）**，`src/core/sound/samples.js` 另有 **1.1MB** data URI 音频。冷启动解析 + WebGL 上下文创建，首帧白屏显著（保守估计 1.5–3s，需真机实测）。

**路线 B：原生 Canvas 2D 重写演出（推荐）**

1. 用 `<canvas type="2d">` + `CanvasRenderingContext2D`，全部资源来自包内路径。
2. 手势用 `bindtouchstart/move/end`，无穿透问题。
3. 代价：PixiJS 的 WebGL 滤镜（bloom、颜色叠加、着色器级光斑）无法 1:1 复现，需要"预渲染贴图 + `globalCompositeOperation`"近似；3D 翻转要用 `scaleX` 伪 3D（或竖条透视，仅在高端机开启）。
4. 收益：主包只增加约 **0.07MB** 引擎代码 + 约 **0.33MB** 美术与音效，完全离线，审核零额外风险。

### 2.2 对比表

| 维度 | 路线 A：web-view + H5 | 路线 B：原生 Canvas 2D |
| --- | --- | --- |
| 离线可行性 | **不可行**（需 https 业务域名） | 完全可行 |
| 新增包体积 | H5 独立部署，不计入小程序包；但首屏需拉 1.9MB | 引擎 0.07MB + 资源 0.27MB |
| 首帧 | 1.5–3s（含 bundle 解析 + WebGL 初始化），白屏 | 目标 ≤300ms（预热 + 静态骨架图占位） |
| 帧率 | 好（WebGL），但 WebView 内核差异大 | 可控（Canvas 2D，30fps 达标），大面积半透明是主要瓶颈 |
| 手势 | 只能在 H5 内部处理；无法与原生手势协同 | 原生 `touch*`，可精确控制阈值与取消 |
| 与页面 UI 混排 | 不支持（全屏覆盖） | 支持（canvas + WXML 文本层叠加） |
| 通信 | 单向、时机受限，需自建状态同步 | 同进程函数调用 |
| 审核风险 | 高：web-view 内容需与小程序类目一致，教育内容可能被要求资质；域名备案；个人主体不可用 | 低：无 web-view |
| 效果保真度 | 100%（原引擎） | 约 80–85%（光晕/泛光为贴图近似，翻转用伪 3D） |
| 长期维护 | 双端两套代码，H5 需独立发布 | 单端一套代码 |

### 2.3 推荐结论

**采用路线 B：原生 Canvas 2D 重写**，并把 `pack-opener` 当作**接口契约与运动参数的参考实现**（第 8 章给出逐字段映射），而不是依赖库。理由：

- 离线是硬需求，路线 A 在"业务域名"这一关就过不去；
- 演出区域需要与 WXML 卡片信息层混排（翻转后卡面下方要放释义、按钮），`web-view` 做不到；
- 体积：`pixi.js` 打包后仅引擎部分就 ≥1.9MB，超过整个主包预算。

**保留路线 A 的唯一场景**：内部设计评审时，用 `pnpm playground` 起 Vite 演示页（`playground/index.html`、`playground/react.html`）录制参考动效，作为视觉验收基准。**不进入小程序包，不发布**。

> `需验证`：若产品最终接受"演出页面在线"，则路线 A 可作为二期备选；届时需完成业务域名备案、类目资质确认，并接受 web-view 全屏与单向通信的限制。

### 2.4 路线 A 的通信协议（备用设计，本期不实现）

虽然本期不走路线 A，但为避免"以后想换 H5 时无协议可用"，这里给出可落地的协议定义。它直接对齐 `pack-opener` 的 `MESSAGES` 常量（见 `src/core/config/protocol.ts`），未来若启用 H5，事件名不需要再翻译。

**帧格式**（H5 → 小程序，单向上报）：

```jsonc
{ "v": 1, "type": "committed", "seq": 12, "ts": 1734150000000, "payload": { "progress": 0.62 } }
```

**传输通道与限制**

| 方向 | 通道 | 真实限制 | 应对 |
| --- | --- | --- | --- |
| H5 → 小程序 | `wx.miniProgram.postMessage({ data })` | 官方仅在"后退、组件销毁、分享、复制链接"等时机投递，不是实时队列（`需验证` 各版本行为） | 关键事件（`committed`/`revealed`）落 H5 自己的 `localStorage`，并调用 `wx.miniProgram.navigateTo({url:'/pages/bridge/index'})` 触发投递；中转页读 Storage 后 `navigateBack` |
| 小程序 → H5 | 初始化时拼 URL query；或 `setData({src})` 重设 | `src` 变更会**整页重载**，演出中断；没有持续通道 | 只传一次性参数（抽到的卡 id 列表、音频开关）；运行期不依赖下行 |
| 双向 | `eventChannel` | 只存在于 `wx.navigateTo` 打开的小程序页面之间，**不能跨 web-view** | 若必须双向，插一个中转页：小程序页 ↔ 中转页用 eventChannel，中转页 ↔ H5 用 postMessage + Storage |
| 手势 | H5 内部 `pointer/touch` 事件 | 无法冒泡到小程序，无法被小程序覆写 | 手势全部在 H5 内实现；小程序只负责进入/退出 |

**事件表（与 pack-opener MESSAGES 同名）**

| type | 触发时机 | payload | 小程序动作 |
| --- | --- | --- | --- |
| `ready` | WebGL 与卡包纹理就绪 | `{width, height, rect}` | 隐藏骨架屏，允许交互 |
| `interactionStart` | 手指按下并开始划动 | `{x, y}` | 隐藏提示、震动 `light` |
| `tick` | 划动进度变化（步长 8%） | `{progress}` | 更新进度条，震动 `light` |
| `committed` | 划动达到提交比例 | `{progress: 1}` | **写抽卡结果到 Storage**，震动 `heavy` |
| `opened` | 盖子飞出、包装裂开 | `{}` | 震动 `success` |
| `phase` | 每个动画阶段开始 | `{name, durationMs}` | 卡点音效 / 埋点 |
| `impact` | 卡牌翻面落位瞬间 | `{}` | 震动 `heavy` |
| `revealed` | 演出结束、卡牌定格 | `{card: rect, pedestal?: rect}` | 显示"查看释义"按钮 |
| `error` | 纹理失败 / WebGL 上下文丢失 | `{message}` | 降级为静态结果页 |

**首帧加载序列（路线 A）**：小程序 `onLoad` → 校验 WebGL 可用性（`web-view` 内探测）→ 显示原生骨架屏 → H5 解析 1.9MB bundle → 创建 WebGL 上下文 → 加载卡包纹理 → 发 `ready` → 小程序 160ms 淡入。任何一步失败都走原生静态兜底，绝不白屏。

> 本节仅作为架构留口，**不进入本期开发范围**；评审时请勿把它当作已实现能力。

---

## 3. 目录结构与体积预算

### 3.1 技术栈选择

**原生小程序 + TypeScript**，不引入 Taro / uni-app / Remax。

理由：Taro 运行时（React 调度 + 组件适配层）压缩后约 250–400KB，且 Canvas 节点获取路径更绕；本产品页面数少（≈10 页）、组件复用度低，原生方案体积与性能都更优。

构建：`miniprogram-ci` + TypeScript 编译（`tsc` 或 esbuild 打包），产物为 `miniprogram/` 目录，源码在 `src/`。

### 3.2 目录树（含体积标注）

```
chai-ci-ji/                              # 仓库根
├── project.config.json                  # 小程序项目配置（miniprogramRoot: miniprogram/）
├── package.json                         # 构建脚本、体积门禁、单测
├── tsconfig.json
├── src/                                 # TS 源码（不打包进小程序）
│   ├── app.ts
│   ├── app.json
│   ├── app.wxss
│   ├── pages/
│   │   ├── home/                        # 首页：词库选择 / 抽卡入口 / 今日复习
│   │   ├── pack/                         # 单抽演出（canvas）
│   │   ├── draw5/                        # 五连抽演出（canvas，复用同一引擎）
│   │   ├── result/                       # 单抽结果详情
│   │   ├── collection/                   # 图鉴（分页 + 虚拟列表）
│   │   ├── word/                         # 单词详情（卡面 + 三档入口）
│   │   ├── stats/                        # 学习统计（本地）
│   │   └── settings/                     # 设置（音效 / 低动态 / 离线包安装）
│   ├── components/
│   │   ├── word-card/                    # WXML 卡面（翻转后信息层）
│   │   ├── rarity-badge/
│   │   ├── progress-ring/
│   │   └── empty-state/
│   ├── animation/                        # ★ 动画引擎（自研，无第三方依赖）
│   │   ├── stage.ts                      # Canvas 2D 舞台：初始化 / 帧循环 / DPR / 降级看门狗
│   │   ├── timeline.ts                   # 时间轴：阶段、缓动、speed、skipToEnd
│   │   ├── easing.ts                     # 缓动函数（含 spring / outBack）
│   │   ├── gesture.ts                    # 划封口手势：采样、进度、提交判定
│   │   ├── effects/
│   │   │   ├── particles.ts              # 粒子池（爆散/火花/余烬）
│   │   │   ├── glow.ts                   # 稀有度三层光效（bloom/rim/halo 贴图近似）
│   │   │   ├── slash.ts                  # 刀光与切口路径
│   │   │   └── flip.ts                   # 伪 3D 翻转（scaleX + 明暗 + 可选竖条透视）
│   │   ├── scenes/
│   │   │   ├── single.ts                 # 单抽剧场编舞
│   │   │   └── five.ts                   # 五连抽编舞（网格逐张）
│   │   └── packOpening.ts                # ★ 对外门面：playPackOpening({cards, mode})
│   ├── services/
│   │   ├── gacha.ts                      # 抽卡：概率、保底、去重
│   │   ├── study.ts                      # 三档学习模式判定与解锁
│   │   ├── srs.ts                        # 简化 SM-2 间隔重复
│   │   ├── storage.ts                    # Storage 封装：分片、节流、配额
│   │   ├── audio.ts                      # InnerAudioContext 池
│   │   └── asset.ts                      # 图片/纹理预加载与解码
│   ├── models/
│   │   ├── word.ts                       # WordCard / WordIndex 类型与紧凑格式解码
│   │   ├── rarity.ts                     # 稀有度枚举、色板、概率
│   │   └── progress.ts                   # 学习进度记录
│   ├── data/                             # ★ 数据源码（构建期生成紧凑分片）
│   │   ├── cet4.source.json
│   │   ├── cet6.source.json
│   │   └── build/                        # 构建脚本产物：分片 JSON + 索引
│   ├── study-pkg/                        # 分包源码：进阶 / 精通
│   ├── review-pkg/                       # 分包源码：测试 / 听写
│   └── utils/
├── miniprogram/                          # 构建产物（小程序实际加载目录）
└── tools/
    ├── build-data.mjs                    # 词库 → 紧凑分片
    ├── build-atlas.mjs                   # 纹理 → 图集（webp）
    ├── check-size.mjs                    # ★ 体积门禁
    └── fps-probe.md                      # 真机帧率采样规范
```

### 3.3 主包 / 分包清单与体积预算

**主包（预算 1.00MB，硬上限 2.00MB）**

| 项 | 内容 | 预算 |
| --- | --- | --- |
| 业务代码 | app + 8 个主包页面 + 4 个组件 + services/utils（TS 编译压缩后） | 0.26 MB |
| 动画引擎 | stage / timeline / gesture / effects / scenes / packOpening | 0.07 MB |
| 图标与字体 | tabBar 图标 6 个（png 2x，共 18KB）+ IPA 音标字体子集（OFL，20KB）+ 图标字体子集（12KB） | 0.05 MB |
| 卡面底图 | 卡背 1 张 + N/R/SR 卡面底图 3 张（375×525 webp q75，各约 34KB） | 0.17 MB |
| 特效图集 | `atlas-fx.webp`（1024×1024：光晕 3 层 / 星芒 / 粒子 4 种 / 噪点）+ `atlas-ui.webp`（512×512） | 0.10 MB |
| 音效 | `pack-open` / `burst-impact`（裁剪至 0.6s）/ `flip-swish` / `rarity-chime`（22.05kHz 单声道 32kbps） | 0.06 MB |
| 词库索引 | 6,600 词条目的 id / 首字母 / 稀有度 / 词频 / 偏移量（约 92KB）+ 300 张种子卡完整数据（约 60KB） | 0.14 MB |
| 首屏与空态 | 首页插画 1 张 + 6 个空态小图 | 0.05 MB |
| 容错预留 | 活动位、AB 文案、异常兜底图 | 0.10 MB |
| **合计** | | **1.00 MB** |

**分包（单个 ≤2.00MB，合计 ≤20.00MB）**

| 分包 root | 内容 | 预算 | 何时下载 |
| --- | --- | --- | --- |
| `pkg-data-cet4` | CET-4 紧凑分片 4 个（A-C / D-L / M-R / S-Z）+ 数据服务模块 | 1.25 MB | 首启预下载（`preloadRule`），失败则进入该分包页面时下载 |
| `pkg-data-cet6` | CET-6 新增词分片 3 个 + 数据服务模块 | 0.98 MB | 用户切到 CET-6 时 |
| `pkg-audio-a` | 前 600 高频词的单词发音（22.05kHz 单声道 24kbps mp3） | 1.85 MB | 进入进阶/精通模式时预下载 |
| `pkg-audio-b` | 第 601–1200 高频词发音 | 1.85 MB | 同上（空闲时串行） |
| `pkg-art-ssr` | SSR 专属卡面 6 张（750×1050 webp）+ 12 帧光效序列 + 稀有度描边贴图 | 1.55 MB | 首次进入图鉴时 |
| `pkg-study-pro` | 进阶模式页面（拼写、跟读评分 UI、例句听辨） | 0.42 MB | 解锁进阶后 |
| `pkg-study-master` | 精通模式页面（听写、造句模板、易混词辨析题库） | 0.38 MB | 解锁精通后 |
| `pkg-review` | 复习队列、测试卷、错题本 | 0.30 MB | 点击"今日复习"时 |
| **合计** | | **8.58 MB** | |
| **全量总计** | 主包 1.00 + 分包 8.58 | **9.58 MB** | 余量 10.42MB |

> 预算口径：以"构建产物字节数 / 1024 / 1024"计，`check-size.mjs` 输出每一项实测值并与上表比对，任一超支即 CI 失败。不设"压缩后估算"的模糊口径。

### 3.4 为什么主包只有 1MB 还能玩

"首启可玩"的最小闭环 = 首页 + 单抽演出 + 结果详情 + 入门学习 + 基础词库。

要让首启就有词可抽，**入门所需的高频 1500 词必须进主包**吗？不需要——主包只放 0.14MB 的**索引 + 300 张种子卡**（索引 0.09MB，种子卡 0.05MB），完整释义从 `pkg-data-cet4` 取。风险在于：若用户首启时无网且分包未下载，抽卡会"抽出空卡"。**因此**：

- 主包内置 **300 张"种子卡"** 的完整数据（约 60KB，计入 0.14MB 的索引预算），保证首启离线可抽、可学；
- 首页在联网时静默 `preloadRule` 拉取 `pkg-data-cet4`，成功后把"离线就绪"标记写入 Storage；
- `settings` 页提供"离线包安装"：逐包 `loadSubpackage` 并显示进度，装完后小程序可长期断网使用。

这是本方案对"完全离线 + 分包按需下载"冲突的正面回答，也是**必须写进验收用例**的一条。

---

## 4. 分包预下载与按需加载策略

### 4.1 app.json 配置

```jsonc
{
  "pages": [
    "pages/home/index",
    "pages/pack/index",
    "pages/draw5/index",
    "pages/result/index",
    "pages/collection/index",
    "pages/word/index",
    "pages/stats/index",
    "pages/settings/index"
  ],
  "subpackages": [
    { "root": "pkg-data-cet4",   "pages": ["pages/install/index"] },
    { "root": "pkg-data-cet6",   "pages": ["pages/install/index"] },
    { "root": "pkg-audio-a",     "pages": ["pages/install/index"] },
    { "root": "pkg-audio-b",     "pages": ["pages/install/index"] },
    { "root": "pkg-art-ssr",     "pages": ["pages/install/index"] },
    { "root": "pkg-study-pro",   "pages": ["pages/basic-entry/index", "pages/spell/index", "pages/follow/index"] },
    { "root": "pkg-study-master","pages": ["pages/dictation/index", "pages/sentence/index", "pages/confusable/index"] },
    { "root": "pkg-review",      "pages": ["pages/queue/index", "pages/quiz/index"] }
  ],
  "preloadRule": {
    "pages/home/index":   { "network": "all", "packages": ["pkg-data-cet4", "pkg-data-cet6"] },
    "pages/collection/index": { "network": "wifi", "packages": ["pkg-art-ssr"] },
    "pages/word/index":   { "network": "wifi", "packages": ["pkg-study-pro"] }
  }
}
```

注意：**每个分包至少要有一个页面**，纯资源分包也必须有占位页（`pages/install/index` 作为"资源安装页"，同时承担进度展示与失败重试）。

### 4.2 预下载策略表

| 触发时机 | 目标分包 | 网络条件 | 失败降级 |
| --- | --- | --- | --- |
| 首页 `onReady` | `pkg-data-cet4` | 任意联网 | 静默失败，首页显示"离线包未装"轻提示；抽卡仅能抽种子卡 |
| 首页 `onReady` + 2s | `pkg-data-cet6` | 仅 Wi-Fi | 静默失败，切 CET-6 时再按需加载 |
| 进入 `word` 详情 | `pkg-study-pro` | 仅 Wi-Fi | 进阶入口显示"需联网安装" |
| 进入图鉴 | `pkg-art-ssr` | 仅 Wi-Fi | SSR 卡面降级为主包 SR 底图 + 金色光效 |
| 进入进阶模式 | `pkg-audio-a` | 仅 Wi-Fi | 无发音，卡片标"静音"，跟读环节禁用 |
| 空闲（首页停留 > 10s） | `pkg-audio-b` | 仅 Wi-Fi | 同上 |
| 解锁精通 | `pkg-study-master` | 任意联网 | 入口灰置 |
| 点击"今日复习" | `pkg-review` | 任意联网 | 跳回入门复习（主包内） |

### 4.3 跨包取数：分包异步化

主包页面要读分包里的词库，用**分包异步化** `require.async`（基础库 2.17.3+，`需验证` 当前最低基础库版本设置）：

```ts
// services/dict.ts（主包）
type DataModule = {
  loadShard(level: 'CET4' | 'CET6', shard: string): Promise<CompactShard>;
  wordById(id: string): Promise<WordCard | null>;
};

let mod: DataModule | null = null;

export async function getDictModule(): Promise<DataModule> {
  if (mod) return mod;
  mod = await require.async('../pkg-data-cet4/service/index.js') as DataModule;
  return mod;
}
```

不满足基础库版本时，退化为：**数据服务与数据分片同包**，页面通过 `wx.navigateTo` 进入分包页面读取，主包只持有索引。这条降级路径要预留接口，不能临时改。

> `需验证`：`require.async` 跨分包引用时，被引用模块及其 JSON 依赖是否随分包一起下载；若只下载 JS 不下载 JSON，需要把分片改成 `.js` 模块（`export default [...]`）而非 `.json`。**方案默认采用 `.js` 模块形式**，规避该不确定性。

---

## 5. 页面路由结构

### 5.1 页面清单与路由参数

| 路径 | 包 | 参数 | 用途 |
| --- | --- | --- | --- |
| `/pages/home/index` | 主 | 无 | 首页：今日复习、单抽、五连抽、模式入口 |
| `/pages/pack/index` | 主 | `mode=single` `level=CET4\|CET6` `debug=0\|1` | 单抽演出 + 结果 |
| `/pages/draw5/index` | 主 | `mode=five` `fast=0\|1` `level=` | 五连抽演出 + 逐张展示 |
| `/pages/result/index` | 主 | `drawId=<id>` `idx=<n>` `from=pack\|draw5` | 单张结果详情（可左右滑切换） |
| `/pages/collection/index` | 主 | `rarity=N\|R\|SR\|SSR` `status=all\|owned\|learning\|mastered` `page=` | 图鉴网格 |
| `/pages/word/index` | 主 | `id=cet4:abandon` `from=` `mode=basic\|pro\|master` | 卡片详情 + 三档入口 |
| `/pages/stats/index` | 主 | 无 | 本地统计（抽卡数、掌握数、连续天数） |
| `/pages/settings/index` | 主 | 无 | 音效、低动态、离线包安装、清空数据 |
| `/pkg-study-pro/pages/spell/index` | 分包 | `id=` | 进阶：拼写测试 |
| `/pkg-study-pro/pages/follow/index` | 分包 | `id=` | 进阶：跟读（录音 + 自评） |
| `/pkg-study-master/pages/dictation/index` | 分包 | `id=` | 精通：听写 |
| `/pkg-study-master/pages/sentence/index` | 分包 | `id=` | 精通：造句模板填空 |
| `/pkg-study-master/pages/confusable/index` | 分包 | `id=` | 精通：易混词辨析 |
| `/pkg-review/pages/queue/index` | 分包 | `filter=due\|wrong` | 复习队列 |
| `/pkg-review/pages/quiz/index` | 分包 | `scope=` | 阶段测试 |

### 5.2 路由跳转与状态传递原则

- **演出页不接收卡片数据**，只接收 `mode` / `level` / `fast`；卡片在演出页内由 `gacha.drawCards()` 现抽，抽完立即 `storage.appendDrawResult(drawId, cards)`。这样即使页面被系统回收，结果也可从 Storage 还原。
- 结果页只接收 `drawId` + `idx`，从 Storage 读。**不通过 URL 传卡片内容**（URL 长度与编码问题，且会暴露答案）。
- 页面间回退：演出页 `wx.redirectTo` 到结果页（避免用户回退时重放动画）；结果页返回首页用 `wx.reLaunch` 或 `navigateBack`（按来源）。

### 5.3 五连抽交互状态机

```
                    ┌──────────┐
                    │  IDLE    │ onLoad: 抽卡 → 预加载
                    └────┬─────┘
                         │ assets ready
                    ┌────▼─────┐
                    │  OPENING │ 卡包入场 + 提示彗星；等待手势
                    └────┬─────┘
            手势提交 │           │ autoSlice / 超时 8s
                    ┌────▼─────┐
                    │  BURST   │ 裂包 + 粒子
                    └────┬─────┘
                    ┌────▼─────┐
                    │  DEALING │ 5 张依次升起（stagger 70ms）
                    └────┬─────┘
                    ┌────▼─────┐        tap / 600ms 自动
                    │REVEALING │◄──────────────┐
                    │  (i=0..4)│               │ i < 4
                    └────┬─────┘───────────────┘
                         │ i == 4 且 hold 结束
                    ┌────▼─────┐
                    │ SUMMARY  │ 网格总览 + 最高稀有度强调
                    └────┬─────┘
                         │ 用户点"看详情" / 返回
                    ┌────▼─────┐
                    │  DONE    │ redirectTo 结果页 或 reLaunch 首页
                    └──────────┘

任意状态 + [跳过] ──► REVEAL_ALL（全部翻面 260ms 淡入）──► SUMMARY
```

| 状态 | 进入动作 | 允许输入 | 超时/自动转移 | 触发事件 |
| --- | --- | --- | --- | --- |
| IDLE | 抽卡、读 Storage、预解码纹理 | 无 | 资源 1.5s 未就绪 → 降级到 SUMMARY 直接展示 | `ready` |
| OPENING | 卡包浮入 150ms，起提示循环 | 划动、点击"直接开" | 8s 无操作 → `autoSlice()` | `interactionStart` / `committed` |
| BURST | 粒子爆发、盖子飞出 | 仅"跳过" | 420ms → DEALING | `opened` |
| DEALING | 5 张同步升起 | 仅"跳过" | 全部就位 → REVEALING(0) | `cardRise` |
| REVEALING(i) | 翻面 300ms + 定格 380ms | 点击任意处进入下一张；"跳过" | 680ms 后自动 i+1 | `cardRevealed{index}` |
| REVEAL_ALL | 5 张同时翻面 | 无 | 260ms → SUMMARY | `allRevealed{skipped:true}` |
| SUMMARY | 网格排布 + 最高稀有度放大 | 点击某张看详情 / 返回 | 无 | `summary` |
| DONE | 写 Storage 标记演出完成 | — | — | `done` |

状态机实现要点：

- **单一状态字段** `this.state`，所有转移集中在一个 `transition(next, payload)` 方法里，禁止在动画回调里零散 `setData`；
- **`skip` 是"补发事件"而不是"取消"**：跳过时按序补发未发送的 `cardRevealed`，每条带 `skipped: true`，与 pack-opener 的 `skipToEnd()` 语义保持一致（见 `src/core/index.ts` 注释）；
- 页面 `onHide` 时暂停帧循环（`stage.pause()`），`onShow` 恢复，避免后台耗电。

---

## 6. 动画引擎方案（原生 Canvas 2D）

### 6.1 舞台分层

```
┌─────────────────────────────────────────┐
│ WXML 文本层（绝对定位覆盖在 canvas 上）    │  ← 单词、释义、按钮、进度（避免 canvas 绘制中文）
├─────────────────────────────────────────┤
│ canvas 2d                                │
│  ├ bgLayer   离屏 canvas，只绘制一次       │  背景渐变 + 光斑 + 噪点
│  ├ glowLayer 每帧 clearRect               │  稀有度三层光效（贴图 + lighter）
│  ├ fxLayer   每帧 clearRect               │  粒子、刀光、碎片
│  └ cardLayer 每帧重绘局部                  │  卡包 / 卡牌 / 盖子 / 翻转
└─────────────────────────────────────────┘
```

**关键取舍**：文字一律不进 canvas。Canvas 2D 绘制中文需要整段 `fillText`，中文字形复杂，在低端安卓上单帧成本可达 3–6ms；改用 WXML 文本层后，动画帧只处理图形与贴图。

### 6.2 完整演出时间轴（单抽）

坐标约定：`packW × packH` 为卡包显示尺寸（默认 `min(stageW*0.56, stageH*0.34)` 宽，比例 3:4）；所有数值为基准值，可被 `motion.speed` 整体缩放。**时间原点**：P0/P1 以"进入演出"为 0；P3 之后以"用户提交（committed）"为 0，因此总时长按"提交 → 终态"计为 1.73s（不含入场与待机）。

| 阶段 | 起(ms) | 止(ms) | 时长 | 画面内容 | 上报事件 | 音效 |
| --- | --- | --- | --- | --- | --- | --- |
| P0 入场 | 0 | 150 | 150 | 卡包 `scale 0.94→1`、`alpha 0→1`、`translateY 12→0`，`outCubic` | `ready` → `phase(intro)` | 无 |
| P1 待机 | 150 | ∞ | 循环 | 卡包浮动（±2px，周期 2400ms）；提示彗星沿封口线扫过：扫 900ms + 停 700ms | `phase(hint)` 每次循环 | 无 |
| P2 划口 | 手势 | — | 跟手 | 刀光沿触点轨迹；封口从起点裂开，开口宽度 `gap = f(progress)` | `interactionStart`；进度按 8% 步长上报 `tick{progress}` | `swish`（首次移动时，延迟 0ms） |
| P3 收刀 | 0 | 280 | 280 | 轨迹外推至包边；火花 12 颗；库仑抖动 1.5px | `committed`（此时是"开包 API"时机，本地即写 Storage） | `pack-open`（提前 60ms 起播） |
| P4 裂包 | 0 | 420 | 420 | 盖子沿 `throwX=0.9packW / throwY=-0.7packH / spin=0.7rad` 飞出并淡出；包装下沉 0.25packH；粒子 32 颗（速度 120–260px/s，重力 0.14） | `phase(open)` → `opened` | `burst-impact`（裁剪版） |
| P5 升起 | 180 | 660 | 480 | 卡背从包口升起：`translateY -0.35packH → 0`，`outBack(1.2)`；同时包体淡出 | `phase(charge)` | 无（留给 P6 冲击音） |
| P6 翻转 | 660 | 1020 | 360 | `scaleX 1→0.04→1`，中点换正面纹理；整体亮度 1→0.62→1；高端机叠加 20 条竖条透视 | `phase(flip)` → `impact`（中点） | `impact`（对齐中点） |
| P7 落位 | 1020 | 1180 | 160 | 卡牌下压 6px 回弹；稀有度光效 `alpha 0→目标值`，240ms 淡入 | `phase(land)` | 无 |
| P8 定格 | 1180 | 1620 | 440 | 卡牌静止；稀有度光效呼吸（周期 1800ms）；扫光 1 次（600ms） | `phase(hold)` → `revealed` | `rarity-chime`（SSR 才播） |
| P9 收尾 | 1620 | 1730 | 110 | 支架/按钮淡入；帧率降至 `sleepFps` | `done` | 无 |

总时长 ≈ **1.73s**（`speed=1`）；`speed=2` ≈ 0.87s；`skipToEnd()` ≈ 220ms 收束到终态。

**五连抽时间轴**

| 阶段 | 时长 | 说明 |
| --- | --- | --- |
| 入场 + 划口 + 裂包 | 150 + 手势 + 420 | 与单抽共用 |
| 发牌 | 5 × 70 stagger + 320 | 5 张卡背从包口呈扇形升起，落位到 5 个网格槽 |
| 逐张翻面 | 5 × (300 + 380) | 每张：翻转 300ms + 定格 380ms；点击可提前进入下一张 |
| 汇总 | 320 | 网格重排（2-2-1），最高稀有度卡放大 8% 并加强光效 |
| **常规合计** | **≈ 4.6s** | 570（入场 150 + 裂包 420）+ 670（发牌 320 + 4×70）+ 3,400（5×680）+ 280（汇总） |
| **快速模式**（`fast=1`） | **≈ 3.3s** | 570 + 520（发牌 320 + 4×50）+ 1,900（5×(200+180)）+ 280 |
| **跳过** | 260 + 240 | **≈ 0.5s** |

### 6.3 手势：划封口

复用 pack-opener `interaction` 分组的语义（字段名一致，便于对齐参数）：

| 参数 | 默认 | 含义 |
| --- | --- | --- |
| `activation` | 8 | 水平位移超过 8px 才算手势开始 |
| `completeFraction` | 0.62 | 需覆盖卡包宽度的 62% 才算提交 |
| `trailStep` | 5 | 轨迹采样间距（px） |
| `trailMaxPoints` | 48 | 轨迹最多保留点数（超出丢弃最早点） |
| `gapRatio` | 0.035 | 完全开口的半宽（pack-height 单位） |
| `edgeJitter` | 0.35 | 开口边缘的锯齿占比 |
| `band` | `{top:0.18, bottom:0.42}` | 允许划过的纵向带（相对卡包高度） |
| `finishMs` | 280 | 提交后刀光跑出包边的时长 |
| `tickStep` | 0.08 | 进度上报步长 |

实现要点：

1. `touchstart` 记录起点，`touchmove` 逐点压入轨迹（超过 `trailStep` 才采样一次），`touchend` 判定；
2. **取消语义**：`touchcancel`（来电、系统手势抢占）与"松手但未达 `completeFraction`"都走 `retract`——刀光回缩、封口复原，动画 240ms，且**不消耗抽卡次数**（抽卡在 `committed` 才落盘）；
3. 开口绘制：以轨迹中点为轴，构造上下两条边缘折线（加 `edgeJitter` 随机偏移），用 `ctx.save()` + 路径 + `clip()` 限制在卡包矩形内，再 `clearRect` 出"洞"，露出内层卡背；
4. 每帧重建路径的成本：≤48 个点，实测应 ≤1.2ms（`需验证` 低端机）。若超预算，改为**只在轨迹新增点时重建**并缓存 `Path`（用 `ctx.beginPath` 重建，不依赖 `Path2D`，因为 `Path2D` 在小程序端的支持情况 `需验证`）。

### 6.4 伪 3D 翻转

Canvas 2D 没有透视矩阵。三级实现：

| 等级 | 实现 | 成本 | 启用条件 |
| --- | --- | --- | --- |
| L0 | 竖条透视：把卡面切成 24 条，每条按 `cos(θ)` 计算宽度与纵向偏移，逐条 `drawImage` | 24 次 drawImage/帧，约 4–6ms | `benchmarkLevel ≥ 30` 或 iOS 且帧率稳定 |
| L1 | `scaleX` 挤压 + 明暗：`scaleX = max(0.04, abs(cos θ))`，中点换面，亮度线性降到 0.62 | 1 次 drawImage/帧 | 默认 |
| L2 | 交叉淡入：正面 `alpha 0→1`、背面 `alpha 1→0`，无缩放 | 2 次 drawImage/帧 | 降级模式 |

翻转的"厚度"感由边缘暗化补偿：在 `scaleX < 0.25` 时给卡面叠加一条 2px 的深色竖线（模拟侧边）。

### 6.5 稀有度光效

pack-opener 用 WebGL 的三层光（`bloom` / `rim` / `halo`）实现，Canvas 2D 用**预渲染贴图 + 加色混合**近似：

| 层 | 贴图 | 绘制方式 | 参数 |
| --- | --- | --- | --- |
| bloom（底光） | 512×512 径向渐变（白→透明） | `globalCompositeOperation='lighter'`，`globalAlpha = rarity.bloomAlpha`，`scale = 1.6` | 随稀有度增大 |
| rim（描边光） | 卡牌轮廓带模糊的环形贴图 | `lighter`，`globalAlpha = rarity.rimAlpha`，脉动 ±6% | 周期 1800ms |
| halo（外晕） | 1024×1024 双重径向渐变 | `lighter`，`globalAlpha = rarity.haloAlpha`，`scale = 2.4` | SSR 追加缓慢旋转的星芒 |

稀有度参数表（`待产品确认`：颜色与强度为设计假设）：

| 稀有度 | 主色 | 辅色 | bloomAlpha | rimAlpha | haloAlpha | 粒子数 | 附加效果 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| N | `#94A3B8` | `#CBD5E1` | 0.16 | 0.10 | 0.06 | 0 | 无 |
| R | `#3B82F6` | `#93C5FD` | 0.28 | 0.22 | 0.14 | 8 | 光晕呼吸 |
| SR | `#A855F7` | `#D8B4FE` | 0.40 | 0.34 | 0.24 | 16 | 呼吸 + 单次扫光 |
| SSR | `#F59E0B` | `#FDE68A` | 0.56 | 0.48 | 0.38 | 28 | 呼吸 + 星芒旋转 + 金色余烬 + 卡面扫光 2 次 |

**禁区**：`ctx.shadowBlur` 与 `ctx.filter`。前者在半透明大图上开销极高（低端机单帧 +8ms 以上），后者在小程序 Canvas 2D 的支持度不一致（`需验证`）。所有模糊效果一律预烘焙进贴图。

### 6.6 帧预算与降级

**每帧预算（33.3ms，目标 30fps）**

| 项 | 预算 |
| --- | --- |
| JS 逻辑（时间轴 + 状态 + 布局） | ≤ 4 ms |
| 路径构造（切口、粒子） | ≤ 3 ms |
| `drawImage` 调用次数 | ≤ 40 次 |
| 粒子数 | ≤ 56（SSR 峰值） |
| 每帧新建对象 | 0（全部对象池） |
| 画布物理像素 | ≤ 390 × 2 = 780 宽（`dpr` 上限 2；低端 1.5） |
| 全屏半透明层 | ≤ 2 层 |
| 单次 GC 停顿 | < 4 ms |

**降级策略（运行时看门狗）**

```ts
// animation/stage.ts 片段
const TIERS = ['L0', 'L1', 'L2'] as const;
export type QualityTier = typeof TIERS[number];

export class QualityGuard {
  private samples: number[] = [];
  private tier: QualityTier;
  constructor(initial: QualityTier) { this.tier = initial; }

  /** 每帧调用；连续 20 帧滑动均值超阈值则降一级 */
  tick(frameMs: number): QualityTier {
    this.samples.push(frameMs);
    if (this.samples.length > 20) this.samples.shift();
    if (this.samples.length < 20) return this.tier;
    const avg = this.samples.reduce((a, b) => a + b, 0) / this.samples.length;
    const limit = this.tier === 'L0' ? 40 : this.tier === 'L1' ? 55 : Infinity;
    if (avg > limit) this.demote();
    return this.tier;
  }
  private demote() {
    const i = TIERS.indexOf(this.tier);
    if (i < TIERS.length - 1) {
      this.tier = TIERS[i + 1];
      this.samples = [];
    }
  }
  get current() { return this.tier; }
}
```

初始等级判定：

```ts
function pickInitialTier(): QualityTier {
  const info = wx.getSystemInfoSync();
  const level = Number(info.benchmarkLevel); // Android 有值，iOS 常为 -1（需验证）
  if (info.platform === 'ios') return 'L1';
  if (!isFinite(level) || level < 0) return 'L1';
  if (level >= 30) return 'L0';
  if (level >= 15) return 'L1';
  return 'L2';
}
```

L2 兜底：**不播放逐帧动画**，改为 3 帧关键画面（卡包 / 裂开 / 成品卡）各 120ms 交叉淡入，随后直接进结果页。宁可"不好看"，也不允许卡顿或白屏。

### 6.7 首帧加载

1. `onLoad` 阶段并行：`wx.createSelectorQuery().select('#stage').fields({node:true, size:true})` 取 canvas 节点 + `storage` 读进度 + `gacha` 抽卡 + 纹理 `canvas.createImage()` 预解码；
2. 页面初始渲染一块 **WXML 静态卡包骨架图**（主包内 30KB webp），`canvas` 初始 `opacity:0`；
3. 纹理全部 `onload` 后，用 2 帧时间绘制静态首帧，再把 canvas `opacity` 过渡到 1、骨架图淡出（120ms 交叉）；
4. 若 1.5s 内纹理未就绪，直接进入 SUMMARY 态展示结果卡（WXML 渲染，无动画），保证"永远有可用输出"；
5. `onShow` 恢复时若检测到上下文丢失（`ctx === null` 或首帧空白），重新初始化一次，仍失败则降级 L2。

---

## 7. 数据层设计

### 7.1 卡片数据模型

**运行时模型（TypeScript）**

```ts
// models/word.ts
export type Level = 'CET4' | 'CET6';
export type Rarity = 'N' | 'R' | 'SR' | 'SSR';

export interface WordCard {
  id: string;          // `${level}:${word}`，如 cet4:abandon
  word: string;
  phonetic: string;    // IPA，含重音符号
  pos: string;         // v. / n. / adj. / adv. / phr.
  zh: string;          // 中文释义，多义用「；」分隔
  example: string;     // 英文例句
  exampleZh?: string;  // 中文翻译（可选，见 12.3 体积取舍）
  level: Level;
  freqRank: number;    // 词频排名，1 = 最高频
  rarity: Rarity;      // 构建期确定，见 7.4
}
```

**存储格式（紧凑分片，构建期生成）**

```jsonc
{
  "v": 1,
  "level": "CET4",
  "shard": "a-c",
  "fields": ["w", "p", "ps", "zh", "ex", "exZh", "freq", "r"],
  "pos": ["n.", "v.", "adj.", "adv.", "prep.", "conj.", "phr."],   // 词性字典，词条内用索引
  "rarity": "NRSS",                                                  // 稀有度字典：N/R/SR/SSR
  "words": [
    ["abandon", "əˈbændən", 1, "放弃；抛弃", "They abandoned the plan.", "他们放弃了计划。", 1204, 1],
    ["ability", "əˈbɪləti", 0, "能力；才能", "She has the ability to lead.", "她有领导才能。", 980, 0]
  ]
}
```

体积对比（以 1 条词为例）：

| 形式 | 字节数 |
| --- | --- |
| 完整对象 `{"word":"abandon","phonetic":...}` | ≈ 285 |
| 元组 + 字典（上方格式） | ≈ 150–175 |
| 元组 + 去例句中文 | ≈ 110 |

去掉键名可省约 40%；`pos` 与 `rarity` 字典化再省 3–5%。

### 7.2 数据规模估算

| 项 | 数量 | 单条（元组格式） | 小计 |
| --- | --- | --- | --- |
| CET-4 词条 | 4,300 | ≈ 190 B | 0.78 MB |
| CET-6 新增词条（与 CET-4 去重后） | 2,300 | ≈ 190 B | 0.42 MB |
| 合计 | **6,600** | | **1.20 MB** |
| 加 25% 预留（多义项、例句加长） | | | **1.50 MB** |
| 分片后（每片 90–160KB，共 7 片） | | | 1.50 MB |
| 索引（主包） | 6,600 × 14 B | | 0.09 MB |
| 种子卡完整数据（主包） | 300 × 190 B | | 0.05 MB |

与预算表对照：`pkg-data-cet4` 1.25MB（4 片）+ `pkg-data-cet6` 0.98MB（3 片）= 2.23MB，覆盖 1.50MB 数据 + 各包内的服务模块/页面/预留，余量充足。

> `待产品确认`：CET-4 4,300 / CET-6 新增 2,300 为公开大纲的常见口径；若采用含超纲词的"大词库"，规模会上升到 8,000–10,000，需要重新做分片与预算（每增加 1,000 词约 +0.19MB）。

### 7.3 压缩与分片方案

1. **按首字母分片**：`a-c` / `d-l` / `m-r` / `s-z`（CET-4），`a-f` / `g-p` / `q-z`（CET-6）。首页/抽卡只需按抽中词的首字母加载对应分片，避免一次性解析 1MB JSON。
2. **分片文件用 `.js` 模块**：`export default {...}`，配合分包异步化，绕开"分包内 JSON 能否被主包读取"的不确定性。
3. **懒加载 + LRU 缓存**：最多同时缓存 3 个分片（约 0.45MB 内存），超出释放。
4. **可选二期：LZ4 自定义解压**。可再省 35–40%（1.50MB → 0.92MB），代价是 +40KB 解压模块和首片解压约 40–80ms。**一期不做**，只在预算告急时启用（`需验证` 低端机解压耗时）。
5. **不做**：词典级压缩算法（Huffman/算术编码）——收益与复杂度不匹配，且调试困难。

### 7.4 抽卡概率与稀有度映射

**基础概率（`待产品确认`）**

| 稀有度 | 概率 | 词池规模 |
| --- | --- | --- |
| N | 52% | 2,000 |
| R | 30% | 2,300 |
| SR | 14% | 1,800 |
| SSR | 4% | 500 |

**词条 → 稀有度（构建期固化，运行期只读）**

稀有度不由人手工标注，而由"学习难度分"的分位切分，保证 6,600 词全部有归属、且池子大小与上表一致：

```text
难度分 score = 0.55 × norm(freqRank) + 0.25 × (level === 'CET6' ? 1 : 0) + 0.20 × min(len(word), 12) / 12
   norm(freqRank) = 1 - 1 / ln(freqRank + 2)   // 词频越靠后越接近 1

按 score 升序排序后取分位：
```

| 稀有度 | 分位区间 | 词池规模 | 典型词 |
| --- | --- | --- | --- |
| N | 0–30% | 2,000 | CET-4 高频（`abandon`、`ability`） |
| R | 30–65% | 2,300 | CET-4 中频 |
| SR | 65–92% | 1,800 | CET-4 低频 + CET-6 常用 |
| SSR | 92–100% | 500 | CET-6 低频长词、学术词 |

这样"稀有度"与"学习难度"严格单调正相关：抽到 SSR 意味着这个词更难，天然形成"稀有 = 值得收藏"的认知，也避免"稀有但简单"的违和感。分位切分在 `tools/build-data.mjs` 中执行，结果写入分片字段 `r`，前端不再计算。

**保底（`待产品确认`）**

| 规则 | 数值 |
| --- | --- |
| 5 抽内必出 R 及以上 | 计数器 `sinceR` |
| 25 抽内必出 SR 及以上 | 计数器 `sinceSR` |
| 80 抽内必出 SSR | 计数器 `sinceSSR` |
| 五连抽保底 | 一次五连至少 1 张 R 及以上 |

保底计数器持久化在 Storage（`dc:gacha`），抽卡时先判保底再判随机，保证可复现、可解释。

**去重与已拥有**

- 抽到已拥有卡：60% 概率保留（转化为"复习次数 +1"，并在结果页标注"重复卡 → 已转为复习次数"），40% 概率重抽（最多重抽 3 次，仍未命中新卡则保留重复）；
- 已掌握卡（`mastery ≥ 2`）权重降为 0.3，优先抽未掌握词；
- 同一批五连内不重复（按 `id` 去重）。

### 7.5 本地存储设计

微信 Storage：单 key ≤ 1MB，单小程序 ≤ 10MB。设计如下：

| key | 内容 | 预估大小 | 写入时机 |
| --- | --- | --- | --- |
| `dc:meta` | 版本号、设置、离线包就绪标记、抽卡统计 | ≤ 4 KB | 变更时 |
| `dc:gacha` | 保底计数器、总抽数、drawId 序列 | ≤ 2 KB | 每次抽卡 |
| `dc:inv:<shard>` | 已拥有卡：`[wordId, count, firstAt, lastAt, mastery]` 紧凑数组 | 1,600 × 18 B ≈ 28 KB / 片 | 抽卡后节流 500ms |
| `dc:srs:<shard>` | 复习记录：`[wordId, dueAt, interval, ease, streak]` | 1,600 × 16 B ≈ 26 KB / 片 | 答题后节流 500ms |
| `dc:draw:<drawId>` | 单次抽卡结果（含卡片 id 列表），保留最近 20 次 | 5 × 60 B ≈ 0.3 KB / 次 | 抽卡后立即 |
| `dc:stats` | 每日学习量、连续天数、错题计数 | ≤ 8 KB | 每日一次 |

合计约 **180 KB**，远低于 10MB；真正的风险不是容量，而是**写入频率**（每次答题都 `setStorageSync` 会阻塞 JS 线程 3–8ms）。因此：

- 所有学习记录**内存优先 + 节流落盘**（500ms 合并一次，`onHide`/`onUnload` 强制 flush）；
- 分片 key 避免单 key 超 1MB；
- `settings` 提供"清空学习数据"，同时 `wx.removeStorageSync` 全部 `dc:*`。

进度记录模型：

```ts
// models/progress.ts
export interface WordProgress {
  id: string;
  count: number;       // 抽到次数
  firstAt: number;     // 首次获得时间戳
  lastAt: number;      // 最近复习时间戳
  mastery: 0 | 1 | 2 | 3;  // 0 未学 1 入门通过 2 进阶通过 3 精通通过
  streak: number;      // 连续答对次数
  wrong: number;       // 累计答错次数
  nextDueAt: number;   // SRS 下次到期时间
}
```

---

## 8. 已安装 Skill 的调用方式与接口适配说明

> 本章所有接口名、字段名、常量名均取自本机已安装源码，未做臆造。无法确认可用性的部分逐条标 `需验证`。

### 8.1 pack-opener：真实接口清单

**包信息**：`pack-opener-js` 0.10.1，MIT（代码），音效 CC0（Kenney / Freesound，见 `assets/sounds/CREDITS.md`）。

**三个入口**

| 入口 | 真实 API | 本次是否使用 |
| --- | --- | --- |
| `pack-opener-js` | `createPackOpener(target: HTMLElement, options: PackOpenerOptions, {onEvent}?: CreateOptions): Promise<PackOpenerInstance>` | 仅参考 |
| `pack-opener-js/react` | `<PackOpener options onOpenComplete onRevealComplete ... />` | 不使用 |
| `pack-opener-js/native` | `<PackOpener options disabled hint topSlot bottomSlot renderFallback onHaptic onInteractionStart onProgress onCommitted onInteractionCancel onOpenComplete onRevealComplete onError onPhase onTimeline />` | 仅参考其桥接设计 |

**`PackOpenerInstance` 方法（15 个）**：`setOptions`、`autoSlice`、`shuffle`、`start`、`setCards`、`setSpeed`、`skipToEnd`、`markSold`、`markVaulted`、`stack`、`shake`、`cue`、`reset`、`setEnabled`、`destroy`（按 `src/core/index.ts` 的 `PackOpenerInstance` 定义）。

**变体与预设**：`slice`(classic)、`burst`(charged)、`carousel`(showcase)、`royalSlice`(showdown)、`climb`(spectrum)、`deck`(neon)。

**消息协议**（`src/core/config/protocol.ts`）：

`MESSAGES`：`ready`、`interactionStart`、`tick`、`committed`、`opened`、`revealed`、`retracted`、`impact`、`phase`、`timeline`、`layout`、`cardSettled`、`cardRevealed`、`hitsRevealed`、`allRevealed`、`cardTap`、`stacked`、`cue`、`error`
`COMMANDS`：`autoSlice`、`shuffle`、`reset`、`setEnabled`、`setOptions`

### 8.2 与 pack-opener 的映射关系

| pack-opener 真实接口/字段 | 小程序侧对应 | 说明 |
| --- | --- | --- |
| `createPackOpener(target, options, {onEvent})` | `playPackOpening(opts): Promise<Controller>` | `target` 改为 `{canvas, ctx, width, height, dpr}` |
| `PackOpenerInstance.autoSlice()` | `controller.autoSlice()` | 语义一致：无手势直接开 |
| `setOptions()` → `'applied' \| 'deferred' \| 'scene'` | `controller.setOptions()`，保留三态 | `'scene'` = 换卡包图/换机制，需重建舞台 |
| `skipToEnd()` | `controller.skipToEnd()` | 补发 `skipped: true` 事件，顺序一致 |
| `setSpeed(1..4)` | `controller.setSpeed()` | 仅影响五连抽节奏与滚轮，不影响翻面时长 |
| `reset()` / `destroy()` / `setEnabled()` | 同名 | |
| `markSold` / `markVaulted` / `stack` | 不实现 | 无购买/留存语义 |
| `shake(strength)` | `controller.shake()` | SSR 落位时 0.35 强度 |
| `cue(name)` | `controller.cue(name)` | 播放指定音效 |
| `variant: 'slice'` | 单抽剧场 `scenes/single.ts` | 保留"切封口 → 盖子飞出 → 卡牌升起 → 翻面"四段 |
| `variant: 'climb'` | 五连抽 `scenes/five.ts` | 借其"网格 + 逐个停格"的编排思路，去掉价格/combo/滚轮 |
| `theme.glow / rim / bloom / beam / spark / seam / hint` | `theme` 同名 7 色 | Canvas 2D 用预渲染光晕贴图着色近似 |
| `motion.speed / open.ms / open.lid / open.lidThrowX / open.lidSpin / reveal.holdMs / reveal.spinFlatness / reveal.spinShade / reveal.glowDuring / reveal.glowFadeMs` | 同名（`spinFlatness`→`flip.flatness`，`spinShade`→`flip.shade`） | 直接影响第 6.2 节时间轴 |
| `interaction.activation / completeFraction / trailStep / trailMaxPoints / gapRatio / edgeJitter / band / finishMs / tickStep / autoArc` | 同名 | 手势与切口参数直接照搬 |
| `layout.pack.widthRatio / offsetY / anchor`、`layout.card.heightRatio / packWidthRatio / spinAt`、`layout.pedestal.*` | 同名 | 布局计算照搬 |
| `hint.loopMs / idleMs / sweep / headRadius / tail / tailFalloff` | 同名 | 提示彗星 |
| `performance.maxFps / idleFps / sleepFps / resolutionCap / antialias` | 同名（`antialias` 忽略） | `sleepFps` 用于结果页静态停留 |
| `assets.card.timeoutMs` | 同名 | 卡面纹理加载超时，超时用纯色卡兜底 |
| `sound.{enabled, volume, muted, badge, samples}` | `sound.{enabled, volume}` | `samples`（data URI）不可用，见 8.3 |
| `MESSAGES.*` | 同名常量（`animation/protocol.ts`） | 字符串完全一致，便于日志对齐与回归对比 |

**无法映射、必须接受降级的能力**（评审需知情）：

1. PixiJS 的 `Application` + WebGL 渲染管线（`antialias`、`resolutionCap` 的真实抗锯齿、`preference: 'webgl'`）；
2. 着色器级 bloom / 颜色溢出（`theme.beam` 的"沿轮廓跑的光带"在 2D 里退化为描边贴图 + 遮罩滑动）；
3. `assets.pedestal` 的默认支架纹理 `DEFAULT_PEDESTAL_URI`（`src/core/variants/shared/defaultPedestal.js`，约 25.7KB 的 data URI）——体积可接受，但 2D 里没必要整图，改为自绘支架（8 行 canvas 代码，约 0 体积）；
4. `setCards` 的"卡图异步到达、卡先停格后翻面"能力——我们改为"先全部预解码再开演"，因为本地文件解码是毫秒级，无需异步等待；
5. `carousel` 的 `facts` / `badge`（释义先行再翻面）——本期不做，二期可用"先出释义卡再翻面"复刻。

### 8.3 pack-opener 音效能否直接用

| 项 | 事实 | 结论 |
| --- | --- | --- |
| 音频总量 | `assets/sounds/` 共 40 个 mp3，合计 **916KB** | 只挑 4 条 |
| 烘焙产物 | `src/core/sound/samples.js` **1.1MB**（全部转 data URI） | **不可用**，体积与解析成本都不可接受 |
| 单文件体积 | `pack-open-1.mp3` 12.5KB、`swish.mp3` 11.5KB、`whoosh-deep.mp3` 11.5KB、`ring-whoosh.mp3` 14.3KB、`chime.mp3` 20KB、`impact.mp3` 53KB、`burst-impact.mp3` 64KB、`reveal-sweep.mp3` 87KB | 选 4 条并重编码：`pack-open`(12.5→8KB)、`burst-impact`(64→18KB 裁剪 0.6s)、`swish`(11.5→7KB)、`chime`(20→12KB)，合计约 **45KB** |
| 许可 | 代码 MIT；音频 CC0（`CREDITS.md` 明示"MIT 不覆盖音频文件"） | 可商用，但需在"关于"页保留 CC0 来源说明 |
| 播放方式 | `wx.createInnerAudioContext()`，`src` 指向包内相对路径 | 可行；需预创建 4 个实例并复用，避免每次 `new` 造成 50–120ms 延迟 |

### 8.4 pokemon-cards-css：可复用的与不可复用的

| 项 | 真实内容（源码位置） | 处置 |
| --- | --- | --- |
| DOM 骨架 | `.card` / `.card__translater` / `.card__rotator` / `.card__front` / `.card__shine` / `.card__glare`（`public/css/cards/base.css`，351 行） | **不复用 DOM**，但把 4 层语义搬到 Canvas 图层：卡基 / 扫光 / 眩光 / 箔纹 |
| CSS 变量契约 | `--pointer-x/y`、`--pointer-from-center`、`--rotate-x/y`、`--background-x/y`、`--card-opacity`、`--seedx/seedy/cosmosbg`（`src/lib/components/Card.svelte`） | 改为一个 `CardTilt` 状态对象，由手势写入，Canvas 每帧读取 |
| 倾斜数学 | `rotate = -center.x / 3.5`、`center.y / 3.5`；`adjust(percent, 0,100, 37,63)` / `(…, 33, 67)`；弹簧 `stiffness 0.066 / damping 0.25`，回位 `0.01 / 0.06` | **可直接照搬**（数学映射，非代码复制） |
| 稀有度样式 | 22 个 CSS 文件（`regular-holo` / `cosmos-holo` / `rainbow-holo` / `secret-rare` 等） | 只提炼 4 档（N/R/SR/SSR），用 Canvas 合成实现 |
| 纹理 | `public/img/grain.webp` 60KB、`glitter.png` 112KB、`cosmos.png` **1.7MB**、`rainbow.jpg` 1.1MB、`galaxy-source.png` 564KB（合计 4.8MB） | 只取 `grain` / `glitter` 两张，重采样到 256×256 webp，各 ≈8KB / 14KB；`cosmos` 1.7MB 直接放弃 |
| CSS 特性 | `mix-blend-mode`、`clip-path`、`filter: blur()`、`backdrop-filter` | WXSS 支持度不一致（`需验证`），且 Canvas 本身也不支持 `filter`——统一改为 Canvas 合成与预烘焙 |
| 许可 | **GPL-3.0**（`LICENSE`，Copyright (C) 2022 Simon Goellner） | **不复制任何 CSS/JS 源文件**。只参考公开的数学公式与分层思路；如要复用代码，须先过法务评估（传染性会影响小程序代码闭源） |

### 8.5 四个 Skill 的调用方式（工程化）

**pack-opener（仅作参考实现与参数来源）**

```bash
cd /data/user/skills/pack-opener
pnpm install          # Node ≥ 20
pnpm build            # = build:scene + build:dist
pnpm playground       # Vite 演示：/index.html 与 /react.html
pnpm verify:scene     # 校验 sceneBundle.js 与源码一致（CI 门禁）
```

用途：录制"划封口 + 翻面 + 稀有度光效"的参考视频，作为原生重写的视觉验收基线；读取 `src/core/config/types.ts`（1207 行）逐字段对照我们自己的 options。

> 注意：`src/native/sceneBundle.js`（1.9MB）与 `src/core/sound/samples.js`（1.1MB）是提交在仓库里的**生成物**，改动 `src/core/**` 或 `assets/sounds/` 后必须重跑 `pnpm build:scene` / `pnpm build:sounds`，否则 `verify:scene` 失败。

**pokemon-cards-css（仅作卡面视觉参考）**

```bash
cd /data/user/skills/pokemon-cards-css
npm i && npm run dev   # 本地演示（Vite + Svelte）
```

用途：对照 `public/css/cards/base.css` 的分层与 `src/lib/components/Card.svelte` 的变量写入时机，复刻"倾斜—扫光—眩光"的手感；纹理只取 `public/img/grain.webp` 与 `public/img/glitter.png` 做重采样。

**interaction-design（取数值，改成 JS）**

可用的具体数值：

| 场景 | 时长 | 缓动 |
| --- | --- | --- |
| 微反馈（按压、选中） | 100–150ms | `cubic-bezier(0.16, 1, 0.3, 1)`（`--ease-out`） |
| 小过渡（开关、弹层） | 200–300ms | 同上 |
| 中过渡（页面、卡片展开） | 300–500ms | `cubic-bezier(0.65, 0, 0.35, 1)`（`--ease-in-out`） |
| 编排型动画（拆卡） | 500ms+ | 弹性 `cubic-bezier(0.34, 1.56, 0.64, 1)`（`--spring`） |

Canvas 需要数值函数，转写如下（对应 `animation/easing.ts`）：

```ts
export const linear = (t: number) => t;
export const outCubic = (t: number) => 1 - Math.pow(1 - t, 3);
export const inOutCubic = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
/** 对应 cubic-bezier(0.34, 1.56, 0.64, 1)：过冲后回落 */
export const outBack = (t: number, overshoot = 1.2) => {
  const c = overshoot;
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
};
/** 临界阻尼弹簧的离散近似；stiffness/damping 语义与 skill 中的 0.066/0.25 对齐 */
export function springStep(value: number, target: number, vel: number, stiffness = 0.066, damping = 0.25) {
  const force = (target - value) * stiffness;
  const nextVel = (vel + force) * (1 - damping);
  return { value: value + nextVel, vel: nextVel };
}
```

另外两条来自该 Skill 的硬性建议必须落到验收项：**可中断**（演出任意阶段可跳过）与 **尊重减少动态效果**（小程序无 `prefers-reduced-motion`，改为 `settings` 内"低动态模式"开关，开启后走 L2）。

**ui-ux-pro-max（取配色与规范，字体必须替换）**

实际执行（本机）：

```bash
cd /data/user/skills/ui-ux-pro-max
python3 scripts/search.py "education gamified vocabulary card learning" --design-system
```

输出要点（原文摘要）：

- 风格：**Claymorphism**（柔和 3D、厚边框 3–4px、圆角 16–24px、双层阴影；标注"Best For: Educational apps"，且"cost: low"）；
- 配色：`--color-primary: #4F46E5`、`--color-secondary: #818CF8`、`--color-accent: #EA580C`、`--color-background: #EEF2FF`、`--color-foreground: #1E1B4B`、`--color-card: #FFFFFF`、`--color-border: #C7D2FE`；
- 字体：`Baloo 2 / Comic Neue`，并给出 Google Fonts 的 `@import url(...)`；
- 反模式：避免深色模式滥用、避免复杂术语；清单要求"不用 emoji 当图标""触控区 ≥44×44""正文对比度 ≥4.5:1"。

适配结论：

| 输出 | 小程序处置 |
| --- | --- |
| 配色 | **采用**，写成 WXSS 自定义属性（`--color-primary` 等）。`需验证` Skyline 渲染下 `var()` 的兼容性，必要时编译期直接内联 |
| 字体 | **不可用**（Google Fonts 需要网络）。中文用系统字族 `-apple-system, "PingFang SC", "HarmonyOS Sans SC", sans-serif`；标题若要"圆润卡通感"，用 1 张 60KB 的位图字（仅"拆词记"三字）+ 系统字体；IPA 音标单独用 20KB 的 OFL 子集字体，避免安卓缺字形 |
| 阴影/厚边框 | 采用到 WXML 卡片上；Canvas 内不用 `shadowBlur`，用预烘焙投影贴图 |
| 触控 44×44 / 对比度 4.5:1 | 写入验收清单（第 13 章） |

### 8.6 技能适配结论（一句话版）

**四个 Skill 没有一个能"直接调用"进小程序**：`pack-opener` 是 WebGL + DOM 库，只能作为接口契约与参数范本重写；`pokemon-cards-css` 是 GPL 的 Web CSS，只能参考数学与分层；另外两个是知识与设计库，产出的是数值和配色，需要人工翻译成 Canvas/WXSS。任何"完整调用已安装拆卡 Skill"的说法在小程序端都不成立，**验收标准应改为"按 pack-opener 的接口契约与时间轴实现等效演出"**（`待产品确认`）。

---

## 9. 关键代码框架

### 9.1 对外门面：`playPackOpening`

```ts
// animation/packOpening.ts
import { Stage } from './stage';
import { buildSingleScene } from './scenes/single';
import { buildFiveScene } from './scenes/five';
import type { WordCard } from '../models/word';
import type { QualityTier } from './stage';

export type DrawMode = 'single' | 'five';

export type StageEvent =
  | { type: 'ready' }
  | { type: 'interactionStart' }
  | { type: 'tick'; progress: number }
  | { type: 'committed' }
  | { type: 'opened' }
  | { type: 'phase'; name: string; durationMs: number }
  | { type: 'impact' }
  | { type: 'cardRevealed'; index: number; skipped?: boolean }
  | { type: 'allRevealed'; skipped?: boolean }
  | { type: 'revealed' }
  | { type: 'done' }
  | { type: 'error'; message: string };

export interface PlayPackOpeningOptions {
  canvas: any;                 // Canvas 节点（type="2d"）
  width: number;               // css px
  height: number;
  dpr: number;
  cards: WordCard[];           // single: 1 张；five: 5 张
  mode: DrawMode;
  fast?: boolean;              // 五连抽快速模式
  tier?: QualityTier;          // 不传则按机型判定
  assets: {
    pack: string;              // 包内路径，如 '/assets/pack/cet4.webp'
    cardBack: string;
    cardFaces: Record<string, string>;  // rarity -> 底图
    fxAtlas: string;
  };
  theme?: { glow?: string; rim?: string; spark?: string };
  onEvent?: (e: StageEvent) => void;
}

export interface PackOpeningController {
  autoSlice(): void;
  setOptions(patch: Partial<PlayPackOpeningOptions>): 'applied' | 'deferred' | 'scene';
  setSpeed(multiplier: number): void;
  skipToEnd(): void;
  shake(strength?: number): void;
  cue(name: string): void;
  reset(): void;
  setEnabled(value: boolean): void;
  destroy(): void;
}

export async function playPackOpening(
  opts: PlayPackOpeningOptions,
): Promise<PackOpeningController> {
  const stage = await Stage.init(opts, opts.canvas);  // 初始化 canvas / 预解码纹理 / 首帧
  const scene = opts.mode === 'five' ? buildFiveScene(opts, stage) : buildSingleScene(opts, stage);
  stage.attach(scene);
  stage.start();
  return {
    autoSlice: () => scene.autoSlice(),
    setOptions: (patch) => scene.setOptions(patch),
    setSpeed: (n) => scene.setSpeed(n),
    skipToEnd: () => scene.skipToEnd(),
    shake: (s) => stage.shake(s ?? 1),
    cue: (name) => stage.cue(name),
    reset: () => scene.reset(),
    setEnabled: (v) => stage.setEnabled(v),
    destroy: () => { scene.destroy(); stage.destroy(); },
  };
}
```

调用方式（`pages/pack/index.ts`）：

```ts
const { canvas, width, height, dpr } = await this.queryCanvas('#stage');
const controller = await playPackOpening({
  canvas, width, height, dpr,
  cards: [card],
  mode: 'single',
  assets: ASSETS,
  onEvent: (e) => this.onStageEvent(e),
});
this.controller = controller;
```

### 9.2 时间轴

```ts
// animation/timeline.ts
export interface PhaseSpec {
  name: string;
  start: number;                 // ms，相对演出起点
  dur: number;                   // ms
  onEnter?: () => void;
  onUpdate?: (p: number) => void; // p: 0..1，已按缓动处理
  onExit?: () => void;
  ease?: (t: number) => number;
}

export class Timeline {
  private phases: PhaseSpec[] = [];
  private entered = new Set<number>();
  private t = 0;
  private speed = 1;
  private ended = false;
  onPhase?: (name: string, dur: number) => void;
  onEnd?: () => void;

  add(spec: PhaseSpec) {
    this.phases.push(spec);
    return this;
  }
  setSpeed(v: number) {
    this.speed = Math.max(0.25, Math.min(4, v));
  }
  update(dtMs: number) {
    if (this.ended) return;
    this.t += dtMs * this.speed;
    let maxEnd = 0;
    this.phases.forEach((p, i) => {
      const end = p.start + p.dur;
      maxEnd = Math.max(maxEnd, end);
      if (this.t >= p.start && !this.entered.has(i)) {
        this.entered.add(i);
        p.onEnter?.();
        this.onPhase?.(p.name, p.dur / this.speed);
      }
      if (this.t >= p.start) {
        const raw = Math.min(1, (this.t - p.start) / Math.max(1, p.dur));
        p.onUpdate?.(p.ease ? p.ease(raw) : raw);
      }
    });
    if (this.t >= maxEnd && !this.ended) {
      this.ended = true;
      this.onEnd?.();
    }
  }
  /** 跳到终态：按 start 顺序补跑 onEnter + onUpdate(1)，保证状态完整 */
  skipToEnd() {
    const ordered = [...this.phases].sort((a, b) => a.start - b.start);
    ordered.forEach((p) => {
      p.onEnter?.();
      p.onUpdate?.(1);
      p.onExit?.();
    });
    this.ended = true;
    this.onEnd?.();
  }
  get time() { return this.t; }
  get finished() { return this.ended; }
}
```

### 9.3 舞台

```ts
// animation/stage.ts
export class Stage {
  private canvas: any;
  private ctx: any;
  private dpr: number;
  private raf = 0;
  private last = 0;
  private guard: QualityGuard;
  private running = false;
  private scene: any;

  private constructor(canvas: any, ctx: any, w: number, h: number, dpr: number, tier: QualityTier) {
    this.canvas = canvas;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.scale(dpr, dpr);
    this.ctx = ctx;
    this.dpr = dpr;
    this.guard = new QualityGuard(tier);
  }

  static async init(opts: PlayPackOpeningOptions, canvas: any) {
    const ctx = canvas.getContext('2d');
    const tier = opts.tier ?? pickInitialTier();
    const stage = new Stage(canvas, ctx, opts.width, opts.height, Math.min(opts.dpr, 2), tier);
    const urls = [
      opts.assets.pack,
      opts.assets.cardBack,
      opts.assets.fxAtlas,
      ...Object.values(opts.assets.cardFaces),
    ];
    await preloadImages(canvas, urls);   // 预解码，避免首帧卡顿
    return stage;
  }

  attach(scene: any) { this.scene = scene; }
  start() {
    this.running = true;
    const loop = (ts: number) => {
      if (!this.running) return;
      const dt = this.last ? Math.min(50, ts - this.last) : 16;
      this.last = ts;
      const t0 = Date.now();
      this.scene?.update(dt);
      this.scene?.draw(this.ctx, this.guard.current);
      const before = this.guard.current;
      this.guard.tick(Date.now() - t0);
      if (this.guard.current !== before) this.scene?.onQualityChange?.(this.guard.current);
      this.raf = this.canvas.requestAnimationFrame(loop);
    };
    this.raf = this.canvas.requestAnimationFrame(loop);
  }
  pause() { this.running = false; this.canvas.cancelAnimationFrame(this.raf); this.last = 0; }
  resume() { if (!this.running) this.start(); }
  destroy() { this.pause(); this.scene?.destroy?.(); this.scene = null; }
}
```

### 9.4 抽卡服务

```ts
// services/gacha.ts
import type { WordCard, Rarity } from '../models/word';

const BASE_RATE: Record<Rarity, number> = { N: 0.52, R: 0.30, SR: 0.14, SSR: 0.04 };
const PITY = { r: 5, sr: 25, ssr: 80 };

export interface GachaState {
  sinceR: number;
  sinceSR: number;
  sinceSSR: number;
  total: number;
}

export function rollRarity(state: GachaState): Rarity {
  state.sinceSSR += 1; state.sinceSR += 1; state.sinceR += 1;
  if (state.sinceSSR >= PITY.ssr) return 'SSR';
  if (state.sinceSR >= PITY.sr) return 'SR';
  if (state.sinceR >= PITY.r) return 'R';
  const r = Math.random();
  let acc = 0;
  for (const key of ['SSR', 'SR', 'R', 'N'] as Rarity[]) {
    acc += BASE_RATE[key];
    if (r < acc) return key;
  }
  return 'N';
}

/** 从词池按稀有度抽一张，避开本批已有 id；已掌握词权重降为 0.3 */
export function pickWord(
  pool: WordCard[],
  rarity: Rarity,
  excludeIds: Set<string>,
  masteryOf: (id: string) => number,
): WordCard | null {
  const candidates = pool.filter(w => w.rarity === rarity && !excludeIds.has(w.id));
  if (!candidates.length) return null;
  const weighted = candidates.map(w => ({ w, k: masteryOf(w.id) >= 2 ? 0.3 : 1 }));
  const total = weighted.reduce((s, x) => s + x.k, 0);
  let r = Math.random() * total;
  for (const x of weighted) {
    r -= x.k;
    if (r <= 0) return x.w;
  }
  return weighted[weighted.length - 1].w;
}

export function drawCards(count: number, deps: {
  pool: WordCard[];
  state: GachaState;
  owned: Set<string>;
  masteryOf: (id: string) => number;
}): WordCard[] {
  const out: WordCard[] = [];
  const batch = new Set<string>();
  for (let i = 0; i < count; i++) {
    let card: WordCard | null = null;
    for (let attempt = 0; attempt < 3 && !card; attempt++) {
      const rarity = rollRarity(deps.state);
      card = pickWord(deps.pool, rarity, batch, deps.masteryOf);
      if (card && deps.owned.has(card.id) && Math.random() < 0.4) card = null; // 40% 重抽
    }
    if (!card) card = pickWord(deps.pool, 'N', batch, deps.masteryOf) ?? deps.pool[0];
    batch.add(card.id);
    out.push(card);
  }
  deps.state.total += count;
  return out;
}
```

### 9.5 五连抽队列（演出侧）

```ts
// animation/scenes/five.ts（核心节选）
type State = 'idle' | 'opening' | 'burst' | 'dealing' | 'revealing' | 'revealAll' | 'summary' | 'done';

export function buildFiveScene(opts: PlayPackOpeningOptions, stage: Stage) {
  const cards = opts.cards.slice(0, 5);
  const queue = { index: 0 };
  const timeline = new Timeline();
  let state: State = 'idle';
  const emit = opts.onEvent ?? (() => {});

  const transition = (next: State, payload?: Record<string, unknown>) => {
    state = next;
    emit({ type: 'phase', name: next, durationMs: 0 });
    if (payload) Object.assign(queue, payload);
  };

  // 发牌
  timeline.add({
    name: 'deal', start: 570, dur: 320 + 70 * (cards.length - 1), ease: outCubic,
    onUpdate: (p) => { /* 5 张卡的 rise 进度按 stagger 插值 */ },
  });

  // 逐张翻面：每张一个 phase，点击可提前结束 hold
  cards.forEach((card, i) => {
    const base = 890 + i * 680;
    timeline.add({
      name: `flip-${i}`, start: base, dur: 300, ease: outCubic,
      onEnter: () => transition('revealing', { index: i }),
      onUpdate: (p) => { /* scaleX / 换面 / 光效 */ },
    });
    timeline.add({
      name: `hold-${i}`, start: base + 300, dur: opts.fast ? 180 : 380,
      onEnter: () => emit({ type: 'cardRevealed', index: i }),
      onUpdate: () => {},
    });
  });

  timeline.add({
    name: 'summary', start: 890 + cards.length * 680, dur: 320,
    onEnter: () => { transition('summary'); emit({ type: 'allRevealed' }); },
  });
  timeline.onEnd = () => { transition('done'); emit({ type: 'done' }); };

  return {
    update: (dt: number) => timeline.update(dt),
    draw: (ctx: any, tier: QualityTier) => { /* 按 queue.index 与各 phase 进度绘制 */ },
    autoSlice: () => { /* 跳到 opening 末尾 */ },
    skipToEnd: () => {
      timeline.skipToEnd();
      cards.forEach((_, i) => emit({ type: 'cardRevealed', index: i, skipped: true }));
      emit({ type: 'allRevealed', skipped: true });
    },
    setSpeed: (n: number) => timeline.setSpeed(n),
    setOptions: () => 'deferred' as const,
    reset: () => { queue.index = 0; state = 'idle'; },
    destroy: () => {},
  };
}
```

### 9.6 三档模式判定

```ts
// services/study.ts
export type StudyMode = 'basic' | 'pro' | 'master';

export interface StudyPolicy {
  showWord: boolean;
  showPhonetic: boolean;
  showPos: boolean;
  showZh: boolean;
  showExample: boolean;
  playWordAudio: boolean;
  followRead: 'off' | 'self' | 'score';   // 跟读：关闭 / 自评 / 录音自评打分
  spelling: 'off' | 'hint' | 'blank';    // 拼写：关闭 / 给首字母 / 全空白
  dictation: boolean;                     // 听写（播放发音 → 拼写）
  sentence: boolean;                      // 造句模板填空
  confusable: boolean;                    // 易混词辨析
  srsIntervals: number[];                 // 分钟
  passScore: number;                      // 0..1
}

export const STUDY_MATRIX: Record<StudyMode, StudyPolicy> = {
  basic: {
    showWord: true, showPhonetic: true, showPos: false, showZh: true, showExample: false,
    playWordAudio: false, followRead: 'off', spelling: 'off', dictation: false,
    sentence: false, confusable: false,
    srsIntervals: [10, 1440, 4320], passScore: 0.6,
  },
  pro: {
    showWord: true, showPhonetic: true, showPos: true, showZh: true, showExample: true,
    playWordAudio: true, followRead: 'self', spelling: 'hint', dictation: false,
    sentence: false, confusable: false,
    srsIntervals: [10, 1440, 4320, 10080, 21600], passScore: 0.75,
  },
  master: {
    showWord: true, showPhonetic: true, showPos: true, showZh: true, showExample: true,
    playWordAudio: true, followRead: 'score', spelling: 'blank', dictation: true,
    sentence: true, confusable: true,
    srsIntervals: [10, 1440, 4320, 10080, 21600, 43200, 86400], passScore: 0.85,
  },
};

/** 模式解锁：mastery 决定可选上限（待产品确认） */
export function unlockedModes(mastery: number): StudyMode[] {
  if (mastery >= 2) return ['basic', 'pro', 'master'];
  if (mastery >= 1) return ['basic', 'pro'];
  return ['basic'];
}

/** 单次作答 → 进度更新 */
export function applyAnswer(
  p: WordProgress,
  correct: boolean,
  mode: StudyMode,
  now = Date.now(),
): WordProgress {
  const policy = STUDY_MATRIX[mode];
  const next: WordProgress = { ...p, lastAt: now };
  if (correct) {
    next.streak = p.streak + 1;
    const idx = Math.min(next.streak - 1, policy.srsIntervals.length - 1);
    next.nextDueAt = now + policy.srsIntervals[idx] * 60_000;
    if (mode === 'basic' && next.streak >= 2 && next.mastery < 1) next.mastery = 1;
    if (mode === 'pro' && next.streak >= 3 && next.mastery < 2) next.mastery = 2;
    if (mode === 'master' && next.streak >= 3 && next.mastery < 3) next.mastery = 3;
  } else {
    next.streak = 0;
    next.wrong = p.wrong + 1;
    next.nextDueAt = now + 10 * 60_000;
  }
  return next;
}
```

### 9.7 页面代码（单抽）

```json
// pages/pack/index.json
{ "navigationStyle": "custom", "disableScroll": true }
```

```html
<!-- pages/pack/index.wxml -->
<view class="stage-wrap" bind:touchstart="onTouchStart" bind:touchmove="onTouchMove" bind:touchend="onTouchEnd" bind:touchcancel="onTouchCancel">
  <image class="skeleton {{ready ? 'hide' : ''}}" src="{{assets.pack}}" mode="aspectFit" />
  <canvas id="stage" type="2d" class="stage" style="opacity: {{ready ? 1 : 0}}"></canvas>

  <!-- 文本层：不进入 canvas -->
  <view class="hint {{started ? 'hide' : ''}}">
    <text class="hint-text">沿封口线划开</text>
  </view>
  <view class="progress" wx:if="{{cutting}}">
    <view class="progress-bar" style="width: {{progress * 100}}%"></view>
  </view>
  <view class="actions">
    <button class="btn-ghost" bindtap="onSkip">跳过</button>
    <button class="btn-primary" wx:if="{{showNext}}" bindtap="onNext">查看释义</button>
  </view>
</view>
```

```css
/* pages/pack/index.wxss */
.stage-wrap {
  position: relative;
  width: 100vw;
  height: 100vh;
  background: var(--color-background, #EEF2FF);
  overflow: hidden;
}
.stage { position: absolute; inset: 0; width: 100%; height: 100%; }
.skeleton { position: absolute; inset: 0; transition: opacity 120ms ease-out; }
.hide { opacity: 0; pointer-events: none; }
.hint { position: absolute; left: 0; right: 0; top: 18%; text-align: center; transition: opacity 200ms ease-out; }
.hint-text {
  font-size: 14px;
  color: #475569;
  padding: 8px 16px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.72);
}
.progress { position: absolute; left: 10%; right: 10%; top: 74%; height: 4px; border-radius: 2px; background: rgba(79, 70, 229, 0.12); }
.progress-bar { height: 100%; border-radius: 2px; background: #4F46E5; transition: width 60ms linear; }
.actions { position: absolute; left: 0; right: 0; bottom: 48px; display: flex; justify-content: center; gap: 12px; }
.btn-primary, .btn-ghost { min-width: 44px; min-height: 44px; line-height: 44px; padding: 0 24px; border-radius: 999px; font-size: 15px; }
.btn-primary { background: #4F46E5; color: #fff; }
.btn-ghost { background: rgba(255, 255, 255, 0.8); color: #1E1B4B; }
```

```ts
// pages/pack/index.ts
import { playPackOpening, type PackOpeningController, type StageEvent } from '../../animation/packOpening';
import { drawCards } from '../../services/gacha';
import { getDictModule } from '../../services/dict';
import { ASSETS } from '../../services/asset';

Page({
  data: { ready: false, started: false, cutting: false, progress: 0, showNext: false },

  async onLoad(query: Record<string, string>) {
    this.level = query.level === 'CET6' ? 'CET6' : 'CET4';
    const dict = await getDictModule();
    const state = await this.readGachaState();
    const cards = drawCards(1, {
      pool: await dict.pool(this.level),
      state,
      owned: await this.readOwned(),
      masteryOf: (id) => this.masteryOf(id),
    });
    await this.saveDrawResult(cards);           // committed 前就落盘，保证可恢复
    this.cards = cards;
    await this.mountStage(cards[0]);
  },

  async mountStage(card) {
    const { canvas, width, height, dpr } = await this.queryCanvas('#stage');
    this.controller = await playPackOpening({
      canvas, width, height, dpr, cards: [card], mode: 'single',
      assets: ASSETS,
      onEvent: (e) => this.onStageEvent(e),
    });
    this.setData({ ready: true });
  },

  onStageEvent(e: StageEvent) {
    switch (e.type) {
      case 'interactionStart': this.setData({ started: true, cutting: true }); break;
      case 'tick': this.setData({ progress: e.progress }); break;
      case 'committed': wx.vibrateShort({ type: 'medium' }); break;
      case 'opened': wx.vibrateShort({ type: 'heavy' }); break;
      case 'revealed': this.setData({ cutting: false, showNext: true }); break;
      case 'done': this.markDrawPlayed(); break;
      case 'error': this.fallbackToStatic(); break;
    }
  },

  async queryCanvas(selector: string) {
    return new Promise<any>((resolve, reject) => {
      wx.createSelectorQuery().in(this).select(selector)
        .fields({ node: true, size: true })
        .exec((res) => {
          if (!res?.[0]?.node) return reject(new Error('canvas not found'));
          const { node, width, height } = res[0];
          resolve({ canvas: node, width, height, dpr: wx.getSystemInfoSync().pixelRatio });
        });
    });
  },

  onSkip() { this.controller?.skipToEnd(); },
  onNext() { wx.redirectTo({ url: `/pages/result/index?drawId=${this.drawId}&idx=0` }); },
  onHide() { this.stagePaused = true; },
});
```

### 9.8 五连抽结果页状态机（伪代码）

```ts
// pages/draw5/index.ts（节选）
type UiState = 'IDLE' | 'OPENING' | 'BURST' | 'DEALING' | 'REVEALING' | 'REVEAL_ALL' | 'SUMMARY' | 'DONE';

Page({
  data: { cards: [], revealed: [] as boolean[], state: 'IDLE' as UiState, fast: false },

  transition(next: UiState) {
    const prev = this.data.state;
    this.setStateGuard(prev, next);           // 非法转移直接抛错，单测覆盖
    this.setData({ state: next });
  },

  setStateGuard(prev: UiState, next: UiState) {
    const legal: Record<UiState, UiState[]> = {
      IDLE: ['OPENING'],
      OPENING: ['BURST', 'REVEAL_ALL'],
      BURST: ['DEALING', 'REVEAL_ALL'],
      DEALING: ['REVEALING', 'REVEAL_ALL'],
      REVEALING: ['REVEALING', 'REVEAL_ALL', 'SUMMARY'],
      REVEAL_ALL: ['SUMMARY'],
      SUMMARY: ['DONE'],
      DONE: [],
    };
    if (!legal[prev].includes(next)) throw new Error(`illegal ${prev} -> ${next}`);
  },

  onCardTap() {
    if (this.data.state !== 'REVEALING') return;
    this.controller.advance();                // 提前结束当前 hold
  },

  onSkip() {
    this.controller.skipToEnd();              // 内部补发 skipped 事件
    this.transition('REVEAL_ALL');
    this.setData({ revealed: this.data.cards.map(() => true) });
    setTimeout(() => this.transition('SUMMARY'), 260);
  },
});
```

---

## 10. 三档学习模式定义（全部为自建，待产品确认）

### 10.1 功能矩阵

| 环节 | 入门 basic | 进阶 pro | 精通 master |
| --- | --- | --- | --- |
| 展示单词 | ✓ | ✓ | ✓ |
| 展示音标 | ✓ | ✓ | ✓ |
| 展示词性 | — | ✓ | ✓ |
| 展示中文释义 | ✓ | ✓ | ✓ |
| 展示英文例句 | — | ✓ | ✓ |
| 单词发音 | —（静音包时可播） | ✓ | ✓ |
| 例句朗读 | — | —（见 12.3） | —（见 12.3） |
| 例句跟读 | — | 自评（录音回放 + 用户勾选"像不像"） | 录音 + 自评打分（0–3 星） |
| 拼写测试 | — | 给首字母提示，填空 | 全空白拼写 |
| 听写 | — | — | ✓（先播发音，再拼写） |
| 造句 | — | — | ✓（模板填空，3 选 1 连接词） |
| 易混词辨析 | — | — | ✓（2 选 1，给语境句） |
| SRS 复习 | ✓（3 档间隔） | ✓（5 档） | ✓（7 档） |
| 单次通过线 | 60% | 75% | 85% |
| 卡片展示形态 | 极简卡（词 + 释义） | 完整卡（全字段） | 完整卡 + 辨析抽屉 |

### 10.2 解锁与切换规则（`待产品确认`）

| 规则 | 定义 | 理由 |
| --- | --- | --- |
| 初始解锁 | 仅入门 | 降低首日认知负荷 |
| 解锁进阶 | `mastery ≥ 1`（入门连续答对 2 次，且两次间隔 ≥ 4 小时） | 防止"连点通过" |
| 解锁精通 | `mastery ≥ 2`（进阶连续答对 3 次，且包含至少 1 次拼写正确） | 拼写是精通的必要条件 |
| 精通判定 | 听写 ≥ 80% 且 辨析 ≥ 70% 且 造句 ≥ 70%（近 5 次滑动窗口） | 三项都是产出型能力 |
| 切换 | 任意已解锁模式可随时切换；切换不重置进度，但**降级复习不清除已有 mastery** | 允许用户回退巩固 |
| 抽卡影响 | 抽到新卡默认停在入门；抽到已掌握卡则展示"已掌握 · 可直达精通" | 避免重复劳动 |
| 每日上限 | 入门 60 张 / 进阶 40 张 / 精通 25 张（`待产品确认`） | 控制疲劳与时长 |

### 10.3 判定状态机（单词级）

```
   [新获得]
      │ 进入入门，答对 2 次（间隔≥4h）
      ▼
   mastery=1 ──解锁进阶──► 进阶：拼写(提示) 连续 3 次正确
      │                          │
      │ 任一环节连续 2 次错       ▼
      └──────────────► 回退 basic  mastery=2 ──解锁精通──► 精通：听写/辨析/造句达标
                                 │                          │
                                 └──── 回退 pro ◄───────────┘（滑动窗口不达标）
                                                          ▼
                                                     mastery=3（已掌握）
```

三类"回退"都只改 `mastery`，不删除 `count / firstAt`，卡片仍留在图鉴里。

---

## 11. 离线资源打包与体积优化

### 11.1 音频

| 类型 | 方案 | 单条体积 | 总量 |
| --- | --- | --- | --- |
| UI 音效 | 4 条：`pack-open` / `burst-impact`（裁 0.6s）/ `swish` / `chime`；22.05kHz 单声道 32kbps mp3 | 7–18KB | 45KB（主包） |
| 单词发音 | 预生成 TTS（本地开源模型，如 Piper / VITS 的中英混合或英文模型），22.05kHz 单声道 24kbps，0.5–0.9s | ≈2.2KB | 1,200 词 ≈ 2.6MB（按 1.85MB/包 × 2 个分包做上限，余量留给多音节长词与更高码率） |
| 例句朗读 | **不做**。6,600 句 × 约 120KB = 792MB，任何压缩都救不回来 | — | — |

关于"本地 TTS 预生成"：

- 可行，但是**构建期离线生成**，运行期不可能（小程序无 TTS API；微信同声传译插件需联网，违反离线要求）。
- 需要确认 TTS 模型许可允许商用分发（`待产品确认` + 法务）。
- 只覆盖高频 1,200 词，其余词显示"静音"标识；这是明确的产品取舍，不能假装全量都有。

**例句朗读的替代方案（三选一，需产品拍板）**：

| 方案 | 体积 | 体验 | 备注 |
| --- | --- | --- | --- |
| A. 不做（推荐） | 0 | 只有文字例句 | 与"完全离线 + 20MB"最兼容 |
| B. 只给 SSR 卡做 | 500 张 × 120KB ≈ 60MB | 稀有感强 | **超 20MB，不可行**；除非减到 120 张（14MB） |
| C. 词块拼接 | 词块库 3,000 条 ≈ 6MB | 机械感明显 | 工程复杂度高，效果差，不建议 |

结论：**A**。文档中所有涉及"例句朗读"的验收项，默认按"不实现"处理；若产品坚持，必须重新做 20MB 预算。

### 11.2 图片

| 资源 | 格式 | 尺寸 | 体积 | 备注 |
| --- | --- | --- | --- | --- |
| 卡背 | webp q80 | 375×525 | 26KB | 主包 |
| N/R/SR 卡面底图 | webp q75 | 375×525 | 34KB × 3 | 主包；边框/花纹用 Canvas 绘制叠加 |
| SSR 卡面 | webp q78 | 750×1050 | 120KB × 6 | `pkg-art-ssr`；仅在卡面放大时使用 |
| 特效图集 | webp q70 | 1024×1024 | 90KB | 光晕/星芒/粒子/噪点打包为一张，减少 HTTP-equivalent 解码次数 |
| UI 图集 | webp q75 | 512×512 | 26KB | 图标（也保留 iconfont 作为文本图标） |
| 雕刻纹理（grain/glitter） | webp q60 | 256×256 | 8KB + 14KB | 从 pokemon-cards-css 重采样 |
| 首屏插画 | webp q80 | 750×1000 | 48KB | 主包 |

规则：

1. **一律 webp**，仅对 iOS 低版本（<14）保留 2 张 png 兜底（`需验证` 目标用户机型分布；若不达标，皮肤降级为纯色）；
2. **不存大图**：所有卡面都是 375×525 基准，放大用 Canvas 双线性缩放（`imageSmoothingQuality` 支持度 `需验证`），只在 SSR 详情页换 750×1050；
3. **禁止序列帧**：爆炸/光效全部程序化 + 图集，唯一例外是 SSR 的 12 帧入场（12 × 512×512 webp ≈ 144KB，放 `pkg-art-ssr`）；
4. **构建期自动压缩**：`tools/build-atlas.mjs` 调 `sharp`（构建机依赖，不进小程序）生成 webp 并输出体积报告。

### 11.3 字体

| 用途 | 方案 | 体积 |
| --- | --- | --- |
| 中文正文/标题 | 系统字族：`-apple-system, "PingFang SC", "HarmonyOS Sans SC", "Noto Sans CJK SC", sans-serif` | 0 |
| 数字/英文标题 | 系统字族 + `font-weight: 600` 模拟品牌感 | 0 |
| IPA 音标 | OFL 许可的 IPA 子集字体（仅 `əˈɪʊæɑɔɜðθʃʒŋˈˌː` 等字符），用 `@font-face` + 包内文件（`需验证` 小程序是否要求 base64 内联） | 20KB |
| 品牌三字"拆词记" | 位图字（webp 透明，3 字 1 张） | 18KB |

**不做**：中文字体子集化（常用 3,500 字子集约 1.2–2MB，主包放不下）；远程字体（禁止）。

### 11.4 动画帧

| 做法 | 是否采用 | 原因 |
| --- | --- | --- |
| 序列帧（PNG/WebP 序列） | 仅 SSR 12 帧 | 体积增长线性于帧数，30fps 下 1 秒要 30 张 |
| 程序化绘制（路径 + 变换） | 主用 | 体积 0，可随分辨率缩放 |
| 图集 + 变换 | 主用 | 一次解码，多次 `drawImage` 子矩形 |
| Lottie | **不采用** | 运行时约 60–80KB，且复杂特效的 JSON 体积不比图集小；纯 Canvas 自绘更可控 |
| GIF | 不采用 | 无法与手势/时间轴同步，且体积大 |

### 11.5 2MB 主包下的取舍清单（按优先级）

必须留：动画引擎（0.07）、卡背与 N/R/SR 底图（0.17）、特效图集（0.10）、4 条音效（0.06）、词库索引 + 300 张种子卡（0.14）、8 个页面代码（0.26）。

可以砍（按顺序）：首屏插画（0.05，改纯 CSS 渐变）→ UI 图集（0.026，改 iconfont）→ IPA 字体（0.02，改系统字体 + 极少数缺字用图片）→ 品牌位图字（0.018）→ 音效减到 2 条（省 0.02）。

绝不砍：引擎、卡面、种子卡、页面代码。砍到这些，产品就不成立了。

---

## 12. 风险与限制

### 12.1 技术风险

| 风险 | 影响 | 概率 | 应对 |
| --- | --- | --- | --- |
| **Skill 不可直接复用** | "完整调用已安装拆卡 Skill"的验收标准无法达成，效果与 pack-opener 有 15–20% 差距 | 确定发生 | 验收标准改为"按接口契约与时间轴等效实现"；用 playground 录屏做视觉基线（`待产品确认`） |
| Canvas 2D 无 WebGL 滤镜 | bloom / 光束 / 颜色溢出只能用贴图近似，SSR 光效"不够炸" | 高 | 预烘焙多层光晕 + `lighter`；SSR 追加 12 帧高光序列（`pkg-art-ssr`） |
| 低端机帧率不达标 | 30fps 目标在 benchmarkLevel < 15 的机型上可能只有 18–24fps | 中高 | 三级画质 + 运行时看门狗 + L2 静态兜底；真机矩阵（第 13 章）必须覆盖红米/荣耀入门机 |
| `globalCompositeOperation` / `Path2D` / `imageSmoothingQuality` 兼容性 | 个别机型光效错乱或路径画不出 | 中 | `需验证`；提供特性探测 + 降级分支；避免依赖 `Path2D` |
| 分包未下载导致离线不可玩 | 首启无网时抽到"空卡" | 高 | 主包内置 300 张种子卡；首页静默预下载；设置页"离线包安装"；验收用例覆盖"飞行模式首启" |
| iOS 内存 | 多张 1024² 贴图 + 750×1050 卡面同时解码，可能触发内存警告 | 中 | 纹理总数上限 8 张；离开页面 `destroy()`；SSR 大图按需加载、用完释放 |
| 首帧白屏 | canvas 初始化 + 纹理解码耗时 | 中 | 静态骨架图 + 120ms 交叉淡入 + 1.5s 超时降级 |
| Storage 写入阻塞 | 频繁 `setStorageSync` 造成掉帧 | 中 | 内存优先 + 500ms 节流 + `onHide` flush |
| 微信审核对"抽卡/盲盒"敏感 | 可能被要求提供概率公示或调整类目 | 中 | 免费、无付费抽卡、设置页公示概率与保底规则；不出现"充值""购买卡包"字样 |
| **WebView 路线被备案/审核阻断** | 若改用 `web-view`，业务域名需 ICP 备案、内容需与类目一致、个人主体不可用，且全屏覆盖无法与原生 UI 混排 | 高（一旦选错路线） | 本期直接不采用 `web-view`；只在设计评审时用本地 playground 录参考视频 |
| **主包体积超限** | 后续加图/加音效容易悄悄突破 2MB，导致无法上传 | 中 | `check-size.mjs` 作为 CI 硬门禁；预算表逐项对账；单文件 >150KB 直接失败；新资源先进分包评审 |

### 12.2 内容与版权风险

| 项 | 风险 | 处置 |
| --- | --- | --- |
| CET 词表 | 考试大纲词表本身属公开信息，但**释义、例句、音标标注**若直接抓取商业词典，侵权风险高 | 释义与例句必须自研或采购授权；音标用开源词典数据（如 CMUdict 转 IPA，需核对许可）；建立"来源台账" |
| pack-opener 音效 | CC0，可商用，但 MIT 不覆盖音频 | 保留 `CREDITS.md` 署名页；重编码后仍属 CC0 |
| pokemon-cards-css | GPL-3.0 + 宝可梦 IP（卡面图、名称） | **不复制代码、不使用宝可梦素材**；只参考数学与分层；纹理自行用噪声生成器生成（避免同源争议） |
| TTS 音频 | 模型许可可能限制商用 | 选 Apache-2.0 / CC-BY 模型并记录；音频文件随包分发属于"再分发"，需确认条款 |
| 教育类目资质 | 若被判定为学科培训，需办学许可 | 定位为"英语词汇学习工具"，不设课程/教师/直播；准备类目说明材料 |

### 12.3 产品层面的明确取舍

1. **例句朗读不做**（见 11.1）。这是硬约束推导出的结论，不是遗漏。
2. **发音只覆盖 1,200 高频词**。其余词只能看音标。
3. **跟读评分是"自评"而非"机器评分"**。离线做不了 ASR；`master` 模式的 `followRead: 'score'` 实际是"录音回放 + 用户自评 0–3 星"，命名需在 UI 上避免暗示"AI 评分"（否则涉嫌虚假宣传）。
4. **三档模式是自建**，没有历史包袱，也没有历史依据；上线后需按数据迭代。

### 12.4 需产品确认的假设清单

| 编号 | 假设 | 影响面 |
| --- | --- | --- |
| A1 | 三档模式为"入门/进阶/精通"，功能矩阵如 10.1 | 全部学习流程 |
| A2 | 解锁条件：入门答对 2 次 → 进阶；进阶答对 3 次 → 精通 | 用户升级路径 |
| A3 | 稀有度概率 N52/R30/SR14/SSR4 | 抽卡体验、合规公示 |
| A4 | 保底 5/25/80 抽 | 同上 |
| A5 | 稀有度按"难度分"分位切分（词频 + 级别 + 词长），池 2,000/2,300/1,800/500 | 卡片价值感 |
| A6 | 重复卡 60% 保留 / 40% 重抽 | 收集节奏 |
| A7 | 每日上限 60/40/25 张 | 时长与留存 |
| A8 | 例句朗读不做 | 进阶/精通功能完整性 |
| A9 | 发音仅覆盖 1,200 词 | 学习体验 |
| A10 | 跟读为自评而非机器评分 | 文案与预期管理 |
| A11 | 五连抽 = 一包出 5 张（而非 5 包） | 演出编排与动效 |
| A12 | 主包内置 300 张种子卡 | 离线首启可玩性 |

### 12.5 需真机/文档验证的技术点

| 编号 | 待验证项 | 验证方式 |
| --- | --- | --- |
| V1 | `web-view` 是否确实无法加载包内 html | 官方文档 + 真机尝试 |
| V2 | `require.async` 跨分包引用时，同包 `.json` 是否可用 | 真机 + 分包异步化文档 |
| V3 | Canvas 2D 是否支持 `Path2D`、`imageSmoothingQuality`、`filter` | 机型矩阵脚本 |
| V4 | `globalCompositeOperation` 的 `lighter` / `multiply` / `destination-out` 在 iOS/Android 表现一致 | 机型矩阵脚本 |
| V5 | `canvas.requestAnimationFrame` 的实际节流行为（后台、低电量模式） | 真机日志 |
| V6 | `benchmarkLevel` 在 iOS 的返回值（常为 -1） | 真机 |
| V7 | `InnerAudioContext` 播放包内 mp3 的首帧延迟 | 真机（目标 < 80ms） |
| V8 | `wx.miniProgram.postMessage` 的真实触发时机 | 若走路线 A 才需要 |
| V9 | WXSS `var()` 在 Skyline 下的兼容性 | 开发者工具 + 真机 |
| V10 | 750×1050 webp 在低端安卓的解码耗时与内存 | 真机（目标 < 60ms，峰值 < 12MB） |
| V11 | 48 点切口路径的重建耗时 | 真机（目标 < 1.2ms） |
| V12 | 分包预下载在弱网/飞行模式下的行为与失败码 | 真机 |

---

## 13. 实施顺序与验收

### 13.1 实施阶段（按依赖排序，不含工期）

| 阶段 | 交付物 | 准出标准 |
| --- | --- | --- |
| M0 骨架 | 工程初始化、CI、`check-size.mjs`、双分包空跑 | 主包 ≤1.0MB；`npm run typecheck` 通过 |
| M1 数据 | 词库清洗脚本、紧凑分片、`build-data.mjs`、稀有度映射 | 6,600 词分片生成；抽 100 次无重复 id、概率偏差 < 2% |
| M2 引擎 | `stage` / `timeline` / `gesture` / `particles` / `glow` / `flip` | 单抽完整时间轴跑通；中端机 ≥30fps；`skipToEnd` 事件序列与契约一致 |
| M3 演出 | `single.ts` / `five.ts` / 三个页面 | 五连抽状态机单测全通过；非法转移抛错；跳过补发事件 |
| M4 学习 | 三档模式、SRS、存储、分包页面 | 三档解锁/回退路径覆盖；Storage 峰值 < 300KB |
| M5 资源与优化 | 图集、音频、字体、离线包安装 | 全量 9.58MB ± 5%；飞行模式首启可完整玩一局 |
| M6 提审 | 概率公示、隐私协议、类目材料 | 审核通过 |

### 13.2 验收门禁（可执行）

```json
// package.json（节选）
{
  "scripts": {
    "typecheck": "tsc --noEmit",
    "lint": "eslint src --ext .ts",
    "test": "jest --coverage",
    "build:data": "node tools/build-data.mjs",
    "build:atlas": "node tools/build-atlas.mjs",
    "build": "npm run build:data && npm run build:atlas && node tools/build-mp.mjs",
    "check:size": "node tools/check-size.mjs",
    "verify": "npm run typecheck && npm run lint && npm run test && npm run build && npm run check:size"
  }
}
```

`check-size.mjs` 的判定规则：

| 规则 | 阈值 |
| --- | --- |
| 主包总字节 | ≤ 2,097,152（2MB），且 ≤ 1.05MB 时输出"预算健康" |
| 单个分包 | ≤ 2,097,152 |
| 全部分包合计 | ≤ 20,971,520（20MB） |
| 主包内最大单文件 | ≤ 150KB（防止误把大图丢进主包） |
| 未使用资源 | 构建产物中不得出现 `*.source.json`、`*.png`（除白名单） |

### 13.3 性能验收

| 指标 | 目标 | 测量方式 |
| --- | --- | --- |
| 拆卡演出帧率 | 中端机（benchmarkLevel ≥ 20）p50 ≥ 45fps，p95 帧间隔 ≤ 40ms | 页面内埋点统计 `frameMs`，仅本地日志（不上传） |
| 低端机 | benchmarkLevel < 15 时自动 L2，无卡死、无白屏 | 真机矩阵 |
| 首帧 | 从 `onLoad` 到 canvas 首帧 ≤ 300ms（预热命中）/ ≤ 800ms（冷启） | 本地时间戳 |
| 内存峰值 | ≤ 120MB | 开发者工具 + 真机 |
| 包体积 | 主包 1.00MB、全量 9.58MB | `check-size` |
| 冷启动 | 首页可交互 ≤ 1.2s（中端机） | 真机 |

### 13.4 真机矩阵（最少覆盖）

| 档位 | 机型示例 | 关注点 |
| --- | --- | --- |
| 低端安卓 | 红米数字系列 / 荣耀 Play 系列（benchmarkLevel 10–20） | 帧率、L2 降级、webp 解码 |
| 中端安卓 | 小米数字系列 / OPPO Reno 系列 | 30–45fps、内存 |
| iPhone 旧机 | iPhone SE2 / iPhone 11 | Canvas 2D 合成、音频首帧 |
| iPhone 新机 | iPhone 14 及以上 | L0 竖条透视、SSR 光效 |
| 弱网/飞行模式 | 任意 | 离线首启、分包未装兜底 |

### 13.5 单测与回归

- `timeline`：阶段顺序、`speed`、`skipToEnd` 补发、事件时序 —— 纯逻辑，jest 可测；
- `gacha`：概率分布（10 万次抽样）、保底触发、去重、重复卡逻辑；
- `study`：三档解锁/回退、SRS 间隔、通过线；
- `five` 状态机：合法/非法转移、跳过补发；
- `compact` 解码：分片字段顺序变更时的向后兼容（版本号 `v`）。

---

## 14. 附：一页速查

| 问题 | 答案 |
| --- | --- |
| 能不能直接用 pack-opener？ | 不能。PixiJS + DOM + WebGL，小程序无对应环境。只能按接口契约重写。 |
| 能不能用 web-view 塞 H5 包？ | 不能离线。业务域名必须 https + 备案，web-view 全屏且通信单向。 |
| 推荐方案 | 原生 Canvas 2D + 自研时间轴引擎 + WXML 文本层。 |
| 主包多大？ | 预算 1.00MB，硬上限 2MB。 |
| 全量多大？ | 9.58MB（主包 1.00 + 分包 8.58），余量 10.42MB。 |
| 帧率目标 | ≥30fps（33.3ms/帧），三级降级 + 运行时看门狗。 |
| 单词量 | 6,600（CET-4 4,300 + CET-6 新增 2,300），按首字母分 7 片。 |
| 抽卡概率 | N52% / R30% / SR14% / SSR4%，保底 5/25/80 抽（待确认）。 |
| 三档模式 | 入门/进阶/精通，自建，功能矩阵见 10.1，解锁规则见 10.2（待确认）。 |
| 发音 | 1,200 高频词预生成 TTS，22.05kHz 单声道 24kbps。 |
| 例句朗读 | 不做（体积不可承受）。 |
| 存储 | 约 180KB，分片 key + 500ms 节流。 |
| 最大风险 | Skill 不可复用（效果差距 15–20%）+ 分包未下载导致离线不可玩。 |
