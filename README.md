# 拆词记 · 微信小程序（完整词库版）

完全离线、原生 TypeScript + WXML/WXSS 的「拆卡式背单词」小程序。动画为自研 Canvas 2D 引擎，**不依赖 pack-opener / PixiJS / 任何 npm 运行时依赖**，不请求网络、不使用 CDN、远程字体或图片。开发期仅使用 2 个固定版本 devDependencies（`typescript 5.6.3`、`miniprogram-api-typings 4.0.7`）做 `tsc --noEmit` 类型检查，均不打入小程序包。

当前词库：**CET-4 4,543 + CET-6 新增 2,118 = 6,661 词**，按 7 个首字母分片放在分包里，主包只带 68KB 索引 + **300 张离线种子卡（33KB）**。另有 **1,200 词离线发音**（CET-4 1,176 / CET-6 24）与听写闭环，音频分 2 个分包。**A12 种子卡已实现（300 张，按词频前 300）。**

> 本工程**尚未在微信开发者工具与真机上验证**。已通过的 Node 侧校验（含 `tsc` 类型检查与静态项目门禁）见第 7 节，真机兼容性项见第 11 节。

---

## 1. 快速开始

1. 微信开发者工具 → 导入项目 → 选择本仓库根目录（含 `project.config.json`）。
2. AppID 已写为 `touristappid`（测试号）。
3. 运行小程序本身**不需要 `npm install`**（运行时零依赖）；只有本地类型检查需要：`npm install && npm run typecheck`（2 个固定版本 devDependencies，不会打入小程序包；`miniprogramRoot` 仍为 `miniprogram/`）。
4. TypeScript 由开发者工具的编译插件转译（`setting.useCompilerPlugins: ["typescript"]`）：插件用 Babel 仅剥离类型，**不读取 `tsconfig.json`、不做类型检查**；类型检查走 `npm run typecheck`（`tsconfig.typecheck.json`）。
5. 打开后：首页 → 单抽 / 五连抽（会按词 id 懒加载对应词库分包）→ 结果页 → 图鉴（按分片展开）→ 学习中心。
6. 首次未联网也能抽卡/学习：命中主包 300 张种子卡；联网后到「设置 / 首页 → 资源自检与诊断」逐项下载 7 个数据分片与 2 个音频分包，之后完全离线可用。

`require.async`（分包异步化）需要基础库 **2.11.2+**。`project.config.json` 已把 `libVersion` 固定为 **3.18.2**，覆盖项目实际用到的全部能力（`lazyCodeLoading` 2.11.1、`onUnhandledRejection` 2.10.0、`getWindowInfo/getDeviceInfo/getAppBaseInfo` 2.20.1、隐私接口拦截 2.32.3）。若本机开发者工具尚未缓存该基础库，可在「详情 → 本地设置」临时改选同代稳定版，并同步回该字段。

---

## 2. 目录结构

```
chaiciji-miniprogram/
├── project.config.json            appid=touristappid, miniprogramRoot=miniprogram/, libVersion=3.18.2, urlCheck=true
├── tsconfig.json                  TypeScript 基础配置（types: []），供 tsconfig.typecheck.json extends；编译插件不读取
├── tsconfig.typecheck.json        tsc --noEmit 类型检查配置（加载 miniprogram-api-typings）
├── package.json / package-lock.json  开发期脚本 + 2 个固定版本 devDependencies
├── data-source/                   词库原始文件、许可证、构建报告（运行期不读取）
│   ├── SOURCES.md                 来源 URL、commit、sha256、字段与构建规则、合规提示
│   ├── build-report.json          逐词 id/rank/score/稀有度/分片（6,661 条，测试与审计用）
│   ├── build-summary.json         词数、分布、分片体积、缺失字段
│   ├── audio/                     1,200 词选词清单（selected-words.json）与音频汇总
│   ├── wordlists/                 KyleBing CET4/CET6 jsonl + LICENSE（BSD-3）
│   └── ecdict/                    ecdict-cet.csv（192KB）+ LICENSE（MIT）；完整 66MB CSV 不入库
├── scripts/
│   ├── build-data.mjs             生成 7 个分片 + 主包索引 + 300 张种子卡 + 构建报告
│   ├── prepare-sources.mjs        从 ECDICT 完整 CSV 抽取 CET 子集
│   └── fetch-sources.sh           重新下载原始文件（含 sha256 校验）
├── tools/check-size.mjs           主包 2MB / 分包 2MB / 合计 20MB 门禁
├── tools/check-syntax.mjs         类型擦除后语法 + 相对 import 解析
├── tools/check-project.mjs        项目静态门禁：app.json / 页面文件 / WXML / WXSS / 离线 / 分包异步 / 预览隔离
├── tests/                         gacha / timeline / study / data / practice / dictation / audio / seed / resources / storage / engine.smoke
├── docs/visual-prototype/         拆卡演出视觉原型（HTML + Canvas 2D 源码 + 报告 + 预览），只作参考，不进运行包
├── docs/unit-policy.md            WXSS 单位口径：px / rpx 换算、保留 px 的例外清单、新增样式规则
├── docs/import-guide.md           导入开发者工具、AppID / 基础库、隐私声明、离线与常见问题
├── docs/manual-acceptance.md      人工验收清单（M-01…M-03、V-01…V-09，可逐项勾选）
└── miniprogram/
    ├── app.ts / app.json / app.wxss / sitemap.json
    ├── types/runtime.d.ts         performance 全局补充声明（官方 typings 未覆盖；无运行期引用但不可删，见 §7）
    ├── data/index.ts              68KB 索引：7 分片词表 + 稀有度编码 + 计数 + 分片反查
    ├── data/seed.ts               主包种子卡 300 张（33KB，A12）
    ├── data/audio-manifest.ts      音频 manifest：wordId → 分包/路径/时长/字节
    ├── services/data.ts           三态（full/seed/missing）：懒加载 + 种子回退 + 同 id 合并
    ├── services/audio.ts          发音：require.async 分包 + InnerAudioContext + 失败兜底
    ├── services/resources.ts      资源自检状态机（idle/loading/ready/failed）
    ├── services/diagnostics.ts    诊断报告格式化
    ├── engine/fps.ts              3 秒帧率统计（纯逻辑）
    ├── pages/resources/           资源自检与诊断（主包）
    ├── services/gacha.ts          纯 TS 抽卡（可在 Node 跑）
    ├── services/study.ts          三档模式、SRS、解锁、听写评分（纯 TS）
    ├── services/storage.ts        内存优先 + 500ms 节流落盘
    ├── engine/ceremony.ts         设计稿几何（1080×1920）、五阶段时间轴、镜头曲线、T1/T2/T3 预算
    ├── engine/art.ts              程序化材质烘焙：卡包 / 卡面 / 卡背 / 光晕 / 背景（离屏 Canvas）
    ├── engine/scenes/ceremony.ts  演出渲染器：撕口、爆开、升起、翻转、定格、粒子与镜头
    ├── engine/                    时间轴、粒子闭式解、画质降级与帧看门狗
    ├── models/                    word.ts（WordCard + CompactShard 解码）/ progress.ts（学习进度）
    ├── pages/                     home / pack / result / collection / study / dictation / review / settings / resources
    ├── pkg-data-cet4-a-c/         分包：shards/cet4-a-c.ts + 占位页
    ├── pkg-data-cet4-d-l/
    ├── pkg-data-cet4-m-r/
    ├── pkg-data-cet4-s-z/
    ├── pkg-data-cet6-a-f/
    ├── pkg-data-cet6-g-p/
    ├── pkg-data-cet6-q-z/
    ├── pkg-study-pro/             拼写（首字母）+ 跟读自评（RecorderManager）
    ├── pkg-study-master/          听写入口 / 造句 / 辨析；data/ 下为 50 题原创题库与 1,200 对辨析
    ├── pkg-cards/                 占位：卡面资源说明
    ├── pkg-audio-a/               发音分包 A：前 600 词的 mp3 + marker.ts
    └── pkg-audio-b/               发音分包 B：第 601–1200 词的 mp3 + marker.ts
```

---

## 3. 数据来源与许可

| 来源 | 许可 | 用途 |
| --- | --- | --- |
| [KyleBing/english-vocabulary](https://github.com/KyleBing/english-vocabulary) @ `731240a8` | BSD-3-Clause | 词表、音标、词性、中文释义、英文例句 |
| [skywind3000/ECDICT](https://github.com/skywind3000/ECDICT) @ `39cfb967` | MIT | 词频（`frq`/`bnc`）、音标兜底、词性兜底 |
| [Piper](https://github.com/OHF-Voice/piper1-gpl) + `en_US-libritts_r-medium` | MIT / CC BY 4.0（LibriTTS-R） | 1,200 条单词发音，见 [AUDIO-LICENSE.md](AUDIO-LICENSE.md) |

- 原始文件、字段说明、sha256 见 [data-source/SOURCES.md](data-source/SOURCES.md)。
- 构建脚本未调用任何生成式模型，未抓取网页，未使用 Tatoeba。
- **合规提示**：两个仓库的 LICENSE 覆盖其仓库内容，但词典/例句类数据可能由上游聚合自第三方，商用前需法务确认释义与例句的原始权利（详见 SOURCES.md 第 5 节）。

### 实际词数

| 项 | 数量 |
| --- | --- |
| CET-4 | 4,543 |
| CET-6 新增（六级独有） | 2,118 |
| 合计 | **6,661** |
| 剔除 | 1（`reservior`，无任何来源音标且疑似拼写错误） |

### 稀有度（A5 公式 + 30/65/92 分位）

| 稀有度 | 实际 | 目标 |
| --- | --- | --- |
| N | 1,999 | 2,000 |
| R | 2,331 | 2,300 |
| SR | 1,799 | 1,800 |
| SSR | 532 | 500 |

### 字段缺失（如实统计）

| 字段 | 缺失 | 比例 | 处理 |
| --- | --- | --- | --- |
| 英文例句 | 206 | 3.09% | 留空，卡片显示「暂未匹配到开源例句」 |
| 词性 | 3（`okay`、`reverse`、`misled`） | 0.05% | 标 `—`，不猜测 |
| 音标 | 0 | 0 | 无音标词条直接剔除（不编造） |
| 词频 | 26 | 0.39% | 按 60,000 计（最稀有档） |

---

## 4. 已实现

| 模块 | 内容 |
| --- | --- |
| 词库 | 6,661 词，7 个字母分片；元组化压缩，主包索引 68KB，分片合计 780KB |
| 种子卡 | 主包内置 300 张（按词频前 300），与分片同 schema / 同 id / 同稀有度；分片未就绪时抽卡、结果、图鉴、入门学习自动回退，分片加载后同 id 合并 |
| 懒加载 | 首页只加载索引；抽卡/图鉴/学习按 id `require.async` 对应分包并缓存；失败有提示与种子回退 |
| 抽卡 | 52/30/14/4 概率；5/25/80 保底（重抽不推进保底）；五连必出 ≥1 张 R；同批不重复；重复卡 60/40；掌握卡权重 0.3 |
| 动画 | 单抽 6.0s / 五连 12.4s（快速 ×0.56）五阶段：划口 → 碎裂 → 升起 → 翻转 → 定格；包体 460×702（0.655）、卡牌 292×335、26 竖切片翻转、稀有度材质、扫光/镜面高光、bloom、粒子拖尾、景深视差与镜头缓动；T1/T2/T3 降级 + 帧看门狗 |
| 五连 | 一包 5 张，两侧先翻、主角最后压轴；快速 / 跳过；事件 `cardRevealed` 逐张上报 |
| 学习 | 三档矩阵、通过线 60/75/85、SRS 3/5/7、4h + 连对 2/3 解锁；入门练习可交互；学习页显示精通三项进度 |
| 进阶 | 拼写（首字母提示 + 完整例句）、跟读自评（RecorderManager 录音 / 回放 / 像不像）；每日 40 张软上限；答对推进 SRS 5 档 |
| 精通 | 全空白拼写、听写、造句（50 题原创 3 选 1）、易混词辨析（1,200 对，2 选 1）；三项窗口同时达标才 `mastery=2` |
| 错题本 | 拼写 / 造句 / 辨析 / 听写错题本地留存（≤100 条），学习页入口，可清空 |
| 图鉴 | 7 个分片分组 + 「离线种子卡」分组；分片未下载时展开显示该片内种子卡，分片加载后自动合并 |
| 发音 | 1,200 词离线发音（Piper + LibriTTS-R），2 个音频分包各 600 条；播放/停止/失败兜底；设置页「自动发音」 |
| 听写 | 仅对 1,200 词开放；播放 → 输入 → 判定 → 近 5 次窗口 ≥80% 达标；SRS 5 档推进；无音频词禁用并说明原因 |
| 资源自检 | 主包页面：7 个数据分片 + 2 个音频分包四态（未下载/下载中/已就绪/失败），逐项或全部触发 `require.async`，按耗时估算进度并展示错误；不调用任何网络 API |
| 诊断 | 基础库、系统、机型、屏幕、存储占用、种子/分片/音频覆盖数；Canvas 3 秒帧率自测（页面不可见自动停止）；一键复制报告 |
| 离线 | 无网络 API、无 CDN、无远程字体/图片；卡面、特效与发音全部本地；首次联网下载分包后完全离线可用。`project.config.json` 的 `setting.urlCheck` 已置 `true`（项目无任何网络请求，不影响运行），与 `check:project` 的离线门禁（`wx.request`/`uploadFile`/`downloadFile`/`connectSocket`/`wx.cloud.*`/外链）形成双重拦截 |

### 4.1 拆卡演出（从视觉原型移植）

原型见 [docs/visual-prototype/](docs/visual-prototype/index.html)，报告见 [report.html](docs/visual-prototype/report.html)。移植只替换渲染与演出层，抽卡概率、保底、分片、音频 manifest、学习判定与 A1–A11 数值均未改动。

| 项 | 原型（1080×1920） | 小程序实现 |
| --- | --- | --- |
| 卡包 | 460×702（0.655） | 同一设计稿坐标，整体按屏宽缩放 |
| 卡牌 | 292×335（0.872） | 同上；主角放大 1.95× |
| 卡面 | 5 张程序化卡面 + 卡背 | `engine/art.ts` 启动时烘成离屏精灵，再按卡数据生成 |
| 翻转 | 26 竖切片透视 | T1 26 切片；T2 `scaleX` 挤压；T3 交叉淡化 |
| 光效 | 加法混合 glow / 扫光 / 金环 | 预烘 glow 精灵 + `lighter`，不用 `filter: blur` |
| 粒子 | 220 纸屑 / 46 星光 / 10 飘带 / 34 尘埃 / 26 光点 | 闭式解粒子，按 T1/T2/T3 取 100% / 55% / 27% |
| 镜头 | 1→1.045 推近 + 爆开/定格震动 | 设计坐标内变换，T3 完全关闭镜头与震动 |
| 五连时间轴 | 12.4s | 12.4s（快速 ×0.56 ≈ 6.94s） |
| 单抽时间轴 | — | 6.0s（同一五阶段，S3 收短） |

降级策略（`engine/ceremony.ts` 的 `budgetFor`）：

| 档位 | 触发 | 切片 | 粒子 | 镜头 | 尘埃/光点 |
| --- | --- | --- | --- | --- | --- |
| T1（`L0`） | Android benchmark ≥ 30 | 26 | 220 / 46 / 10 | 推近 + 震动 | 34 / 26 |
| T2（`L1`） | iOS 或未知 / benchmark 15–29 | 0（`scaleX`） | 120 / 24 / 6 | 推近 + 爆开震动 | 16 / 12 |
| T3（`L2`） | benchmark < 15 或看门狗降级 | 0（交叉淡化） | 60 / 12 / 3 | 关闭 | 0 / 0 |

与原型相比的已知差异：

1. 不复制原型里的第三方素材；卡面由 `word / phonetic / zh / rarity` 重新生成，卡包字标改为「拆词记」。
2. 原型画在 Canvas 上的顶部 logo、状态胶囊、底部状态条与片尾 CTA 不再绘制，由小程序页面自身的顶栏与「查看释义 / 再抽一次」按钮承担；片尾只保留品牌卡。
3. 原型没有 `Rect`/`DOM` 依赖，但用了 `createConicGradient` 与 `createPattern`；小程序侧对 conic 做了存在性守卫，噪点改为确定性点阵，避免基础库差异。
4. 原型 60fps 是桌面浏览器数据；小程序真机帧率仍需用「资源自检与诊断」页的 3 秒帧率自测复核。

---

## 5. 未实现 / 占位

| 项 | 状态 |
| --- | --- |
| 例句朗读 | 不做（体积不可承受，A8） |
| 造句题库规模 | 50 题（原创）；未做母语审校，仅语法规则自校 + 抽查 |
| 录音相关 | 录音/回放已实现，但无 ASR；权限流程未真机验证 |
| 图鉴搜索 / 按稀有度全局筛选 | 未实现（当前按分片浏览） |
| 音效、SSR 真实卡面 | 未接入 |
| tabBar 图标 | 未配置（纯文字，微信允许）；门禁已预留存在性与体积校验 |
| WXML/WXSS 渲染级检查 | 仅做标签闭合、绑定语法、事件函数、`@import` 与 class 引用；视觉效果需 DevTools / 真机确认 |

---

## 6. 已锁定常量（A1–A11）

| 常量 | 值 | 位置 |
| --- | --- | --- |
| 稀有度概率 | N 52% / R 30% / SR 14% / SSR 4% | `services/gacha.ts` `RARITY_RATE` |
| 保底 | 5 / 25 / 80 | `PITY` |
| 重复卡 | 60% 保留 / 40% 重抽（≤3 次）/ 掌握权重 0.3 | `DUPLICATE` |
| 通过线 | 60% / 75% / 85% | `services/study.ts` `PASS_LINE` |
| SRS | 3 / 5 / 7 档 | `SRS_INTERVALS` |
| 解锁 | 连对 2 次 + 间隔 4h；进阶连对 3 次 + 拼写正确 | `UNLOCK` |
| 每日上限 | 60 / 40 / 25 | `DAILY_LIMIT` |
| 发音覆盖 | 1,200 词 | `constants/index.ts` |
| 跟读 | 纯自评（无 ASR） | `FOLLOW_READ` |
| 五连抽 | 一包 5 张 | `FIVE_DRAW_COUNT` / `FIVE.count` |
| 精通判定 | 听写 ≥80% 且 辨析 ≥70% 且 造句 ≥70%（各近 5 次窗口） | `MASTERY` / `maybePromoteMastery` |
| 种子卡（A12） | 300 张，按词频前 300 | `data/seed.ts` / `SEED_COUNT` |

---

## 7. 校验命令与实测结果

```bash
npm install                            # 仅类型检查需要；2 个 devDependencies 已钉版本
npm run typecheck                      # tsc -p tsconfig.typecheck.json（noEmit）：0 错误
node tools/check-syntax.mjs            # 71 个 .ts：语法 0 错、引用 0 错
node tools/check-project.mjs           # 项目静态门禁：app.json / WXML / WXSS / 离线（含 wx.cloud.*）/ 分包异步
node scripts/build-data.mjs            # 生成 7 分片 + 索引 + 构建报告（全部产物字节可复现，报告不含时间戳，跑完工作区仍干净）
node tests/gacha.test.mjs              # 10 项
node tests/timeline.test.mjs           # 16 项
node tests/study.test.mjs              # 11 项
node tests/data.test.mjs               # 9 项
node tests/practice.test.mjs           # 14 项（造句题库/辨析引用/窗口/精通链/降级/队列）
node tests/dictation.test.mjs          # 8 项（听写窗口/门槛/SRS 5 档/A2 阻塞项）
node tests/audio.test.mjs              # 8 项（manifest↔文件、分包体积、MP3 头、抽样 ffprobe）
node --experimental-loader ./tests/ts-loader.mjs tests/seed.test.mjs       # 8 项（300 张唯一/字段/id/稀有度/体积）
node --experimental-loader ./tests/ts-loader.mjs tests/resources.test.mjs  # 12 项（三态/合并/状态机/进度/帧率/报告/配额阈值）
node --experimental-loader ./tests/ts-loader.mjs tests/storage.test.mjs    # 3 项（错题本/每日计数/学习进度清理边界）
node --experimental-loader ./tests/ts-loader.mjs tests/engine.smoke.mjs   # 5 项
node tools/check-size.mjs              # 体积门禁

npm run verify                         # 一键：build:data → typecheck → check:syntax → check:project → test → check:size
```

本机（Node v22.23.4）实测：`npm ci && npm run verify` **exit 0**，**104 项断言全部通过**（0 失败、0 跳过；明细见下方各测试项），`check-project` 0 错误 0 警告。

- `typecheck`：`tsc -p tsconfig.typecheck.json` **0 错误**。使用官方 `miniprogram-api-typings 4.0.7`；`types/runtime.d.ts` 只补官方未覆盖的 `performance` 全局声明。运行期 `.ts` 共 351 处 `any`（手写 302 + 自动生成分片 49），集中在页面 `this: any`、Canvas 句柄与分片解码。**注意**：`types/runtime.d.ts` 没有任何 import，会被开发者工具「未使用文件」提示命中，但它是 `performance` 的唯一全局类型声明，删除后 `tsc` 直接失败，必须保留。
- `check-syntax`：**71** 个 `.ts`，语法错误 0，相对引用错误 0。
- `check-project`：25 个注册页面（主包 9 / 分包 16）、25 个 WXML（662 个标签、110 处事件绑定）、26 个 WXSS、**149** 个运行期文件、9 个 `require.async` 入口、7 个词库分片、1,200 条音频 manifest；**离线违规 0 项**（含 `wx.request`/`uploadFile`/`downloadFile`/`connectSocket`/`wx.cloud.init`/`callContainer`/`callFunction`/`database`/`uploadFile`/`downloadFile`/`deleteFile`/`getTempFileURL` 与外链，扫描前先抹掉注释），事件处理函数 0 处缺失，`preloadRule` 2 条均在单页 2MB 限制内。
- `tabBar` 当前未配置图标（纯文字，微信允许）；门禁已支持校验图标存在性、png/jpg 与 ≤40KB、81×81 建议尺寸，后续补图标即可被覆盖。
- `gacha`：10/10（10 万次基础概率偏差 <1pp、5/25/80 保底、五连不重复、重抽不推进保底）。
- `timeline`：16/16（卡包/卡牌比例、五阶段时间码、翻转错峰、镜头与 T1/T2/T3 预算、倍速、skipToEnd、看门狗、62% 手势提交）。
- `study`：11/11（4h、连对 2/3、拼写、SRS、每日上限；精通不再由进阶连对直接触发）。
- `data`：9/9（6,661 词唯一、字段完整、逐词重算 A5 公式与分位、索引与文件逐词对齐、区间无遗漏、体积上限）。
- `practice`：14/14（50 题造句字段与引用、1,200 对辨析引用、拼写判定、5 次窗口裁剪、三项达标才精通、降级保留、软上限、队列与洗牌）。
- `dictation`：8/8（近 5 次窗口、80% 门槛、不足 5 次不达标、SRS 5 档升降、A2 阻塞项）。
- `audio`：8/8（1,200 条一一对应、各 600 条/包且 ≤1.85MB、MP3 头、时长/字节、40 条抽样 ffprobe）。
- `seed`：8/8（300 张唯一、必填字段、id/稀有度/难度与全量索引一致、按 rank 取词、33.0KB ≤120KB）。
- `resources`：12/12（三态、同 id 合并去重、资源四态与进度、汇总、帧率统计与 3 秒计时、诊断报告无 undefined、配额阈值纯函数）。
- `storage`：3/3（清空错题本 / 每日计数 / 学习进度的 key 边界，图鉴、收藏、设置与统计按预期保留）。
- `engine.smoke`：5/5（mock canvas 实跑单抽/跳过/五连/快速，事件顺序正确）。
- 全量 `ffprobe`：1,200 条全部 `mp3 / 22050Hz / 1ch`，失败 0；全量 `volumedetect` 的 mean_volume 为 -22.8 ~ -8.8 dB（中位 -15.9 dB，非静音）。

### 体积（源文件，未经 DevTools 编译）

| 包 | 体积 |
| --- | --- |
| 主包 | 0.498 MB（522,174 B，含 68KB 索引 + 33KB 种子卡 + 106KB 音频 manifest + 资源自检页 + 拆卡演出引擎） |
| pkg-data-cet4-a-c | 0.128 MB（133,954 B） |
| pkg-data-cet4-d-l | 0.176 MB（184,994 B） |
| pkg-data-cet4-m-r | 0.129 MB（135,192 B） |
| pkg-data-cet4-s-z | 0.082 MB（86,335 B） |
| pkg-data-cet6-a-f | 0.088 MB（92,313 B） |
| pkg-data-cet6-g-p | 0.083 MB（87,287 B） |
| pkg-data-cet6-q-z | 0.079 MB（83,128 B） |
| pkg-audio-a（600 条） | 1.196 MB（1,253,863 B） |
| pkg-audio-b（600 条） | 1.281 MB（1,343,365 B） |
| pkg-study-pro | 0.019 MB（19,965 B） |
| pkg-study-master | 0.152 MB（159,047 B，含 50 题造句 + 1,200 对辨析） |
| pkg-cards | 0.001 MB（1,063 B） |
| **合计** | **3.913 MB（4,102,680 B）** |

主包 2MB 上限内仍有约 1.51MB 余量；单分包最大 1.281MB；总计 3.913MB，距离 20MB 上限很远。`docs/visual-prototype/` 位于 `miniprogram/` 之外，不计入任何包体（`check-size` 与 `check-project` 均有提示/校验）。导入开发者工具后请用「详情 → 代码依赖分析」复核编译后体积。

---

## 8. 重建词库

```bash
# 首次：下载原始文件（约 78MB）并抽取 ECDICT 子集
bash scripts/fetch-sources.sh

# 日常：仅重新生成分片与索引（不读 66MB 完整 CSV）
node scripts/prepare-sources.mjs   # 仅当词表变化、需要重抽 ECDICT 子集时
node scripts/build-data.mjs
```

`build-data.mjs` 产出：

- `miniprogram/pkg-data-<shard>/shards/<shard>.ts`（7 个）
- `miniprogram/data/index.ts`（索引：词表、稀有度编码、计数、`shardNameOf` 反查）
- `miniprogram/data/seed.ts`（A12 种子卡 300 张，按词频 rank 前 300；超过 120KB 会构建失败）
- `data-source/build-report.json` / `build-summary.json`（含 seed 数量、体积、稀有度分布）

新增/调整分片时需要同步三处：`scripts/build-data.mjs` 的 `SHARDS`、`miniprogram/app.json` 的分包声明、`services/data.ts` 的 `LOADERS`（7 个静态 `require.async`）。

---

## 9. 发音与听写

### 9.1 选词与生成

- 选词：按 `build-report.json` 的 `rank` 升序取前 1,200 词（含 CET-6），实际 **CET-4 1,176 / CET-6 24**，清单在 `data-source/audio/selected-words.json`。
- 引擎/声音：`piper-tts 1.3.0`（MIT）+ `en_US-libritts_r-medium`（LibriTTS-R，CC BY 4.0），speaker 0、length_scale 1.0、noise 0.667 / noise_w 0.8，输出 22.05kHz 单声道 24kbps mp3。
- 固定版本：模型 sha256 `10bb85e0…3195`、配置 sha256 `b471dc60…afb3`，脚本启动时校验；模型文件不入库、不入包。
- 复现：`.venv/bin/python scripts/audio/generate_audio.py --list data-source/audio/selected-words.json --out .build/audio`，再 `node scripts/audio/build_audio_manifest.mjs`。
- 许可与校验记录：见 [AUDIO-LICENSE.md](AUDIO-LICENSE.md)。

| 项 | 实际 |
| --- | --- |
| 条数 | 1,200（各包 600） |
| 音频字节 | pkg-audio-a 1,223.7KB / pkg-audio-b 1,311.1KB |
| 时长 min / p50 / max | 128 / 569 / 987 ms |
| 500–900ms 区间 | 839 条（69.9%） |
| 解码 | 1,200/1,200 `mp3 · 22050Hz · 1ch` |
| 响度 | mean_volume -22.8 ~ -8.8 dB（中位 -15.9），非静音 |

短于 500ms 的多为 `by`、`a` 等单音节功能词，按自然语速生成，未做静音填充或变速。

### 9.2 运行时接入

- 主包只有 `data/audio-manifest.ts`（wordId → 分包 / 相对路径 / 时长 / 字节；voice 为 manifest 级常量）。
- `services/audio.ts`：`playWord` 先 `require.async` 对应分包的 `marker.js` 确保分包就绪，再用 `InnerAudioContext` 播放；返回 `ok / no-audio / pkg-failed / play-failed`，页面据此 toast，不静默失败。
- 入口：结果页单词卡、学习页练习卡、听写页均可播放；设置页「自动发音」开关（Storage `audioEnabled`）开启后，结果页/学习页切换卡片时自动播放。
- 无音频词（5,461 个）在听写页显示禁用原因，按钮不进入流程。

### 9.3 听写闭环

1. 播放（可重播）→ 2. 输入拼写 → 3. 判定（大小写/首尾空格不敏感）→ 4. 记录近 5 次窗口 → 5. 推进 SRS。
- 达标：窗口满 5 次且正确率 ≥80%（A2 的听写分量）。
- SRS：听写单独维护 `dictationStep` 0–4，间隔复用 5 档 `10min / 1d / 3d / 7d / 15d`；答对进一档、答错退一档，并写 `dictationDueAt`。A1 的 3/5/7 档总表未改动。
- A2 精通：听写达标只是三个分量之一，还需辨析与造句各自 ≥70%；三项同时达标才把 `mastery` 提升到 2，页面明确显示还差哪些分量。

---

## 10. 进阶 / 精通练习

### 10.1 功能矩阵（A1，未改动数值）

| 环节 | 入门 | 进阶 | 精通 |
| --- | --- | --- | --- |
| 单词 / 音标 / 释义 | 有 | 有 | 有 |
| 词性 / 完整例句 | 无 | 有 | 有 |
| 拼写 | 无 | 首字母提示 | 全空白 |
| 跟读 | 无 | 录音 + 自评「像不像」 | 同进阶（自评） |
| 听写 | 无 | 无 | 有（需音频） |
| 造句（3 选 1 连接词） | 无 | 无 | 有 |
| 易混词辨析（2 选 1） | 无 | 无 | 有 |
| 通过线 / SRS / 每日 | 60% / 3 档 / 60 | 75% / 5 档 / 40 | 85% / 7 档 / 25 |

### 10.2 精通判定链路（A2）

- 三个独立窗口，各取最近 5 次：听写 ≥80%、辨析 ≥70%、造句 ≥70%；不足 5 次一律不算达标。
- 三项**同时**达标 → `maybePromoteMastery` 把 `mastery` 提到 2；只升不降，窗口回落也不清除。
- 学习页与听写页显示三条进度条 + 未达标原因（次数、当前正确率、还差几次）。
- 进阶解锁仍按「连对 3 次 + 拼写正确」；精通不再由连对次数直接触发，只由三项窗口决定。`A1` 的通过线/SRS/上限未动。

### 10.3 每日上限（A7）

- 60 / 40 / 25 已在四个入口落地：入门认识/不认识、进阶拼写、进阶跟读、精通听写/造句/辨析。
- A7 未定义超限行为，当前实现为**软上限**：弹窗提示「已达今日上限」，用户可确认继续；继续后页面标注「软上限，可继续」。

### 10.4 造句题库

- 50 题，全部本仓库原创（`pkg-study-master/data/sentences.ts`），非词库摘录。
- 每题 1 个 `___`、3 个互不相同的连接词、唯一正确答案、原创解析；题干不得出现正确选项。
- 正确项覆盖 because/although/however/therefore/unless/while/so that/even if/despite/otherwise/whereas/in order to/before 等 13 类。
- 抽查 s01/s08/s21/s37/s44 语义正确；其余靠规则测试（字段、唯一答案、引用、泄露）兜底，**未做母语审校**。

### 10.5 易混词辨析

- 生成脚本：`node scripts/build-confusables.mjs`，输入为真实词表，运行期不读 `data-source/`。
- 规则：同词性 + 长度差 ≤2 且编辑距离 ≤2（或音标相似 ≥0.75 且距离 ≤4）；分值 `0.7×拼写 + 0.3×音标 ≥ 0.55`；排除形态变化、同音拼写变体、释义 Jaccard > 0.34 的词对；每词最多 2 个搭档。
- 产物：**1,200 对**（候选 2,488，按分数截断），覆盖 **1,623 词**；报告 `data-source/confusables-report.json`。
- 题目只展示词库原文释义与音标，脚本只存 id 与分数；没有合格词对的词会显式提示「已跳过」，不凑题。
- 人工复核：抽查 complement/compliment、preposition/proposition、completion/complexion、expensive/extensive、addiction/addition，符合「形近义异」目标。

### 10.6 状态与兼容

- 新增本地 key：`dc:daily`（按日分档计数）、`dc:wrong`（错题 ≤100 条）；旧 `dc:progress` 由 `normalizeProgress` 补齐 4 个窗口字段，无需迁移。
- 跟读只写 `follow` 窗口用于展示，不参与 A2，也不改 SRS。

---

## 11. 已知限制与待验证

1. **未在开发者工具/真机验证**：当前仅有 Node 侧语法、引用、逻辑、体积校验。导入步骤见 [docs/import-guide.md](docs/import-guide.md)，逐项人工验收（M-01…M-03、V-01…V-09）见 [docs/manual-acceptance.md](docs/manual-acceptance.md)。
2. **`require.async` 需基础库 2.11.2+**（官方分包异步化页面口径；`project.config.json` 的 `libVersion` 已固定为 3.18.2），且分包首次使用前需要下载：完全离线设备首启只能玩已下载的分片。`app.json` 已为首页预下载 `pkg-data-cet4-a-c`、图鉴预下载 `pkg-data-cet4-d-l`；「资源自检与诊断」页可逐项或一次性下载全部数据分包与音频分包，作为离线安装入口。
3. **分包异步化的 TS 编译**：分片源文件是 `.ts`，`require.async` 指向编译后的 `.js`；若开发者工具对分包内 TS 编译路径处理不同，需在真机复核（加载失败会走兜底提示）。
4. **Canvas API 兼容性**：`setTransform`、`roundRect` 路径、`globalCompositeOperation='lighter'`、`drawImage(offscreenCanvas)`、`canvas.requestAnimationFrame` 等需真机验证；引擎已避免 `Path2D`、`filter`、`createPattern`，`createConicGradient` 仅在有该 API 时才绘制，噪点改为点阵。
5. **画布触摸坐标**使用 `e.touches[0].x/y`，个别基础库返回 `clientX` 时需换算。
6. **低动态开关未联动引擎**（只写入 Storage）。
7. **卡面英文/音标画在 Canvas 上**，中文释义在 WXML 层；低端机可把卡面文字上移。
8. **演出总时长**：五连 12.4s（快速 6.94s）、单抽 6.0s，按五阶段累加；如产品要求更短，可整体调 `ceremony.ts` 的 cue 或提高快速模式倍率。
9. **数据合规**：见第 3 节与 SOURCES.md，商用前需法务确认。
10. **A12 种子卡**：主包种子卡 300 张已实现（N 271 / R 20 / SR 9 / SSR 0）；种子池无 SSR，抽到 SSR 时退化为种子池加权抽取。
11. **发音未做人工试听/ASR 回识**：只验证了格式、时长、非静音、可解码；主观音质需人工抽听。
12. **首次播放需下载音频分包**：完全离线设备若从未下载 `pkg-audio-a/b`，播放会返回 `pkg-failed` 并提示；可在「资源自检与诊断」页预先逐项下载。
13. **听写不单独提升精通**：A2 还要求辨析/造句 ≥70%，三者同时达标才提升；学习页显示三项进度。
14. **录音链路未真机验证**：`RecorderManager` 的权限拒绝引导、mp3 参数与回放只在代码层完成，需真机复核。
15. **造句题库未做母语审校**：50 题为原创 + 规则自校 + 5 题人工抽查，正式发布前建议外部审校。
16. **辨析题对为算法生成 + 规则复核**：未逐对人工阅读 1,200 对；若发现歧义，可在脚本中加黑名单后重跑。
17. **静态门禁不能替代真机**：标签闭合、事件函数、`@import`、离线 API、分包异步路径均可静态验证；录音授权回流与 UI、Canvas 真机帧率、分包实际下载耗时、DevTools 编译后体积仍需人工复核。
18. **类型检查依赖开发期 npm 包**：`typescript` 与 `miniprogram-api-typings` 只在本地运行，不进入小程序包；开发者工具编译插件只做转译，不承担类型检查。若换机后需要复跑门禁，请先 `npm install`（版本已钉死，`package-lock.json` 已入库）。
19. **tabBar 未配置图标**：当前为纯文字 tabBar，符合微信规范；补充图标后 `check-project` 会校验文件存在、png/jpg 格式与 ≤40KB。
20. **种子卡回退未真机验证**：三态与同 id 合并有 Node 测试；真机上分包下载失败时的 `require.async` 拒绝时序、动画是否赶在 3 秒超时前完成，仍需真机复核。
21. **资源自检进度是估算值**：微信未提供分包下载字节进度，页面按耗时渐近到 95%；「已就绪」表示本次会话已成功加载，不代表磁盘安装状态。
22. **帧率自测为参考值**：优先用 `canvas.requestAnimationFrame`，不可用时回落 `setTimeout(16)`；不同页面/机型数值不可直接横比。
23. **离线可用性依赖微信分包缓存**：首次联网下载后系统可能清理缓存，需真机验证长期离线场景。

---

## 12. 离线首启、种子卡与资源自检

### 12.1 种子卡（A12）

- 生成：`scripts/build-data.mjs` 按 `data-source/build-report.json` 的 `rank` 升序取前 300 词（并列按单词排序），输出 `miniprogram/data/seed.ts`。
- 结构：与分包相同的 `CompactShard`（字段 `w/p/ps/zh/ex/diff/r/lv`），因此 **id、稀有度、难度分与完整分片完全一致**，不需要额外映射。
- 体积：**33.0KB**（33,843 B），主包 522,174 B，距 2MB 上限约 1.51MB。
- 稀有度分布：N 271 / R 20 / SR 9 / SSR 0。高频词天然集中在 N 档；种子池没有 SSR 时，若 A3 掷出 SSR，`drawCards` 会退化为种子池内加权抽取（这是种子模式的已知偏差，完整分片就绪后不再发生）。
- 三态：`services/data.ts` 的 `cardSourceOf(id)` 返回 `full` / `seed` / `missing`；`resolveCards()` 与 `cardById()` 在分片失败时回退种子卡，`pendingSeedCards()` 会随分片加载自动减少，`mergeCards()` 按 id 去重且完整分片覆盖种子卡。
- 超时：自动加载最多等 3 秒，超时即回退种子卡；资源自检页的显式下载给 15 秒，避免慢网被误判失败。
- UI 标识：抽卡页顶部、结果页、学习页、图鉴「离线种子卡」分组均显示对应标识；图鉴分片展开失败时展示该片内种子卡并说明原因。

### 12.2 资源自检页

- 入口：首页「资源自检与诊断」、设置页「资源自检与诊断」。
- 列表：7 个数据分片 + 2 个音频分包，四态为未下载 / 下载中 / 已就绪 / 失败；支持逐项下载与「全部下载」，失败展示错误原因，可重试。
- 下载方式：数据分片调用 `loadShard()`，音频调用 `warmPackage()`，二者内部都是 `require.async`；**页面不调用 `wx.request` / `uploadFile` / `downloadFile` / `connectSocket`**。
- 文案明确：首次需联网下载分包，下载完成后完全离线可用；进度条按耗时估算，不是真实字节进度。

### 12.3 诊断与帧率

- 诊断项：基础库版本、系统、机型、平台、benchmark、屏幕、存储占用（key 数 / 已用 / 上限）、种子/分片/音频覆盖数、发音 voice、累计抽卡。
- 帧率：`engine/fps.ts` 的 `FpsMeter` 计时 3 秒，页面用 `canvas.requestAnimationFrame` 循环绘制两个方块；`onHide` / `onUnload` 立即停止，页面不可见时不会继续跑。
- 复制：`formatReport()` 生成纯文本，`wx.setClipboardData` 一键复制，便于真机反馈；报告不含任何网络请求。
