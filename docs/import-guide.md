# 拆词记 · 导入与配置指南

本文件面向「拿到导入包、要把它在微信开发者工具里跑起来」的人。静态门禁（`npm run verify`）已通过，但 **DevTools 编译与真机预览尚未执行**，逐项验收见 [manual-acceptance.md](manual-acceptance.md)。

导入包对应目录：`chaiciji-miniprogram-import/`（解压后即为项目根，根目录有 `project.config.json`）。

---

## 1. 导入步骤

1. 打开**微信开发者工具**（使用当前稳定版即可，需支持 `useCompilerPlugins: ["typescript"]`）。
2. 首页选择「小程序 → 导入项目」。
3. 目录选择 **`chaiciji-miniprogram-import/` 文件夹本身**（不是它的上级目录，也不是 `miniprogram/` 子目录）。
4. AppID 一栏保留 `touristappid`（与 `project.config.json` 一致），或按第 2 节替换。
5. 项目名称随意；「不使用云服务」保持勾选（本项目无云开发）。
6. 点击「导入」，等待首次编译。

导入后的几个事实：

- 项目根有 `project.config.json`，其中 `miniprogramRoot` 指向 `miniprogram/`，`compileType` 为 `miniprogram`。
- **不需要 `npm install`**。运行期零依赖，仓库里的 `package.json` 只用于本地 `tsc` 类型检查与 Node 侧测试，导入包里不包含它。
- **TypeScript 由开发者工具自带编译插件处理**（`setting.useCompilerPlugins: ["typescript"]`）。该插件用 Babel 仅剥离类型注解，**不读取 `tsconfig.json`、不做类型检查**；根目录的两个 tsconfig 只服务于仓库内的 `npm run typecheck`，导入包里保留它们是为了让人能在完整源码包中复跑检查。
- 报错排查优先看「调试器 → Console」与「编译」面板；`require.async` 相关的失败会在页面上以 toast 提示，不会静默。

---

## 2. AppID

| 场景 | AppID | 说明 |
| --- | --- | --- |
| 导入 / 模拟器编辑 | `touristappid` | 游客模式，可直接导入、在模拟器里点完整流程 |
| 真机预览 / 真机调试 / 上传 | 必须换成真实 AppID | 「详情 → 基本信息 → AppID」修改，或在导入时填写；团队可写到 `project.private.config.json`（已 gitignore） |

- `touristappid` **不能**真机预览、不能上传体验版，也不能完整验证录音授权与隐私弹窗。
- **不要伪造 AppID**，也不要借用他人 AppID：上传的代码与主体绑定，且隐私接口按 AppID 校验。
- 换 AppID 后如果录音/剪贴板报 `errno 112` 或 `privacy api banned`，说明第 4 节的隐私声明还没配。

---

## 3. 基础库

- `project.config.json` 已把 `libVersion` 固定为 **3.18.2**。
- 分包异步化 `require.async` 需要基础库 **2.11.2+**；本项目其它能力的最低版本更高（`getWindowInfo`/`getDeviceInfo`/`getAppBaseInfo` 2.20.1、隐私接口拦截 2.32.3），所以不要往下调。
- 若本机开发者工具尚未缓存 3.18.2：在「详情 → 本地设置 → 调试基础库」临时选同代稳定版即可先跑起来，但**上传前必须改回 3.18.2**，并同步 `project.config.json`。

---

## 4. 隐私声明（上线前必做）

路径：微信公众平台 → **设置 → 服务内容声明 → 用户隐私保护指引** → 新增/编辑，勾选并填写以下两项。文案可直接粘贴：

**麦克风**

> 用于进阶/精通模式跟读环节的本地录音与回放，录音仅保存在用户设备，不上传服务器，不用于识别或评分。

**剪切板**

> 用于复制资源自检与诊断报告，便于用户反馈问题。

补充说明（供填写「收集目的/使用场景」时参考，不必逐字照抄）：

- 录音由 `RecorderManager` 产生，写入本地临时文件后仅用 `InnerAudioContext` 回放，**没有任何上传路径**（全仓无 `wx.request` / `wx.uploadFile` / 云开发调用）。
- 剪贴板仅在用户主动点「复制诊断报告」时写入，内容是资源自检状态、帧率与存储占用，不含个人信息。
- 未在后台声明时，基础库 ≥ 2.32.3 会拦截这两个接口；页面会提示「后台未声明…」，功能不可用，属预期行为而非代码 bug。

---

## 5. 离线说明

- 全仓**无 `wx.request`、无 `wx.cloud.*`、无云托管/`callContainer`、无外部 CDN、无远程字体或图片**；所有插画与卡面由 Canvas 程序化绘制。`check:project` 与 `project.config.json` 的 `urlCheck: true` 双重约束，新增网络调用会直接被门禁拦住。
- 词库与发音都打包在小程序分包里，但**分包内容由微信平台下发，首次使用某一分包前需要一次联网下载**（这是微信分包机制，不是本项目发起网络请求）：
  - 主包自带 300 张种子卡（33KB），完全离线首启也能抽卡、学习、看图鉴的种子部分。
  - 7 个词库分片（6,661 词）与 2 个音频分包（1,200 条发音）首次命中时按 id `require.async` 懒加载；失败会回退种子卡并提示。
  - 首页预下载 `pkg-data-cet4-a-c`、图鉴预下载 `pkg-data-cet4-d-l`（`preloadRule`，`network: all`）。
- 想一次性备齐：打开「设置 → 资源自检与诊断」（或首页入口），点「**全部下载**」逐项拉取 7 个数据分片 + 2 个音频分包；每项下载进度是**按耗时估算**，不是真实字节进度，「已就绪」表示本次会话已成功加载。
- 系统可能清理分包缓存；长期离线场景需重新联网拉取一次。

---

## 6. 常见问题

**Q1：为什么真机预览按钮是灰的 / 提示游客模式？**
`appid` 还是 `touristappid`。按第 2 节换成真实 AppID 后重启工具即可；游客模式只能导入与模拟器编辑。

**Q2：`wx.getUpdateManager` 在小程序里没反应？**
更新管理器只在**正式版**（已发布版本）生效；开发版、体验版、模拟器都不触发 `onUpdateReady`。代码已做能力检测与单次注册，属预期行为，不需要改。

**Q3：录音授权被拒了怎么再打开？**
首次点击「开始录音」会弹系统授权；拒绝后不会再次自动弹窗。到「小程序右上角 … → 设置 → 麦克风」开启，或让用户在微信「设置 → 隐私 → 授权管理」里恢复，然后回页面重试。代码对拒绝有提示与引导文案，不会卡在「录音中」。

**Q4：Canvas 帧率看起来不高 / 与别的机型差别大？**
帧率受设备 GPU、屏幕分辨率、后台占用影响，属正常。引擎已按帧耗时做 T1/T2/T3 动态降级（先 L1 起步 + 帧看门狗降档），并对 Canvas 单边做 1365px 上限反算 dpr（平板横屏 1024×2 会被压到约 1.33）。可到「资源自检与诊断」用 3 秒帧率自测看当前数值；不同页面、不同机型的数值不可直接横比。

**Q5：改了 `.ts` 但报错说找不到类型 / 类型检查和工具里不一致？**
开发者工具的 TS 编译插件**只剥离类型、不读 `tsconfig.json`、不做类型检查**，所以工具里能跑不等于类型正确。类型检查要在完整源码包里跑 `npm run typecheck`（`tsconfig.typecheck.json`，`typescript 5.6.3` + `miniprogram-api-typings 4.0.7`）。`miniprogram/types/runtime.d.ts` 没有 import，会被工具标成「未使用文件」，但它是 `performance` 的唯一全局声明，删了 `tsc` 会直接失败，必须保留。

**Q6：导入包里为什么没有 `package.json` / `tests` / `scripts`？**
这是**运行期导入包**，只保留小程序运行所需文件与 4 份文档，避免缺脚本的 `package.json` 误导「先 npm install」。完整源码、构建脚本、测试与词库源在另一个 zip（`chaiciji-miniprogram-final.zip`）。

---

## 7. 导入包自检清单（发布者用）

- `project.config.json` 可解析，`miniprogramRoot` = `miniprogram/`，`appid` = `touristappid`。
- `app.json` 注册的 25 个页面（主包 9 + 分包 16）均有 `.ts/.json/.wxml/.wxss`。
- `miniprogram/` 与仓库副本 `diff -r` 为空。
- 1,200 条 mp3 与 `data/audio-manifest.ts` 一一对齐。
- 无 `wx.request` / `wx.cloud` 命中。
- zip 解压后顶层目录为 `chaiciji-miniprogram-import/`。
