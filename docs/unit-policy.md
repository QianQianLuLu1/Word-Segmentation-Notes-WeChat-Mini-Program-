# WXSS 单位口径（px / rpx）

本项目按 **750 设计宽** 出稿，`1px = 2rpx`（750rpx 恒等于屏宽）。新增或修改 WXSS 时先读这一页，再动手。

## 1. 总则

1. 随屏宽缩放的布局值一律用 `rpx`：字号、行高（数值型）、常规间距（`padding` / `margin` / `gap`）、列表与卡片宽高、按钮与图标的盒模型、圆角。
2. 依赖物理像素精度的值保留 `px`：边框宽度、阴影、`transform` 位移、字距微调，以及与 Canvas / JS 坐标对齐的覆盖层。
3. 换算只做单位替换，不改数值语义：`12px` → `24rpx`，不做四舍五入凑整、不顺带调参。
4. 禁止无差别全文替换：`calc()`、`env()` 混排的行、Canvas 覆盖层必须逐行判断。

## 2. 换算方式

| 场景 | 原值 → 新值 | 说明 |
| --- | --- | --- |
| 字号 | `15px` → `30rpx` | 正文基准 |
| 间距 / 内边距 | `padding: 16px` → `32rpx` | 四值简写逐个乘 2 |
| 盒模型 | `min-height: 48px` → `96rpx` | 按钮、输入框、徽标 |
| 圆角 | `border-radius: 14px` → `28rpx` | 胶囊 `999px` 例外，见 §3 |
| 行高 | `line-height: 40px` → `80rpx` | 仅限纯数值行高；`1.5` / `1.6` 保持无单位 |

## 3. 保留 `px` 的例外清单

### 3.1 边框宽度（发丝线与 clay 描边）

| 文件:行 | 值 | 原因 |
| --- | --- | --- |
| miniprogram/app.wxss:40 | `border: 3px solid #ffffff` | 卡片白色描边宽度，需保持物理像素厚度 |
| miniprogram/app.wxss:95 | `border: 2px solid var(--color-border)` | 同上（ghost 按钮） |
| miniprogram/app.wxss:131 | `height: 1px` | 分隔线发丝线 |
| miniprogram/app.wxss:149 | `border: 2px solid var(--color-border)` | 网格卡片描边 |
| miniprogram/app.wxss:182 | `border: 1px dashed var(--color-border)` | 提示块虚线发丝线 |
| miniprogram/app.wxss:192 | `border: 2px solid var(--color-border)` | 输入框描边 |
| miniprogram/pages/home/index.wxss:30 | `border: 1px solid var(--color-border)` | 标签胶囊发丝线 |
| miniprogram/pages/study/index.wxss:5 | `border: 3px solid #ffffff` | 模式卡片描边 |
| miniprogram/pages/result/index.wxss:15 | `border: 2px solid var(--color-border)` | 缩略卡描边 |
| miniprogram/pages/resources/index.wxss:21 | `border: 2px solid var(--color-border)` | 帧率画布描边 |

### 3.2 阴影、字距、像素级微调

| 文件:行 | 值 | 原因 |
| --- | --- | --- |
| miniprogram/app.wxss:41 | `box-shadow: 0 8px 0 …, 0 12px 24px …` | 阴影偏移与模糊半径依赖像素 |
| miniprogram/app.wxss:27 | `letter-spacing: 1px` | 标题字距微调，rpx 化后小屏会挤压 |
| miniprogram/app.wxss:213 | `letter-spacing: 1px` | 等宽字体字距 |
| miniprogram/pages/home/index.wxss:8 | `letter-spacing: 2px` | 大标题字距 |
| miniprogram/pages/study/index.wxss:6 | `box-shadow: 0 8px 0 …` | 阴影 |
| miniprogram/pages/study/index.wxss:31 | `letter-spacing: 0.5px` | 单词字距 |
| miniprogram/pages/result/index.wxss:30 | `box-shadow: 0 0 0 3px …` | 选中态外发光环 |
| miniprogram/pages/result/index.wxss:38 | `box-shadow: 0 10px 0 …, 0 16px 32px …` | 卡片阴影 |
| miniprogram/pages/result/index.wxss:56 | `letter-spacing: 1px` | 等级字距 |
| miniprogram/pages/result/index.wxss:63 | `letter-spacing: 0.5px` | 单词字距 |

### 3.3 与百分比混用的 `calc()`

| 文件:行 | 值 | 原因 |
| --- | --- | --- |
| miniprogram/app.wxss:143 | `width: calc(50% - 5px)` | 两列网格的中缝；按口径二维码混排表达式保留 px，改动会影响与 50% 的对齐关系 |

### 3.4 胶囊圆角哨兵值

| 文件:行 | 值 | 原因 |
| --- | --- | --- |
| miniprogram/app.wxss:73 | `border-radius: 999px` | 按钮胶囊：`999px` 是「取最大」的哨兵值，不是布局尺寸；改 rpx 无视觉差异且易被误读为真实半径 |
| miniprogram/app.wxss:119 | `border-radius: 999px` | 徽标胶囊 |
| miniprogram/pages/home/index.wxss:31 | `border-radius: 999px` | 标签胶囊 |
| miniprogram/pages/resources/index.wxss:6 | `border-radius: 999px` | 状态徽标胶囊 |

### 3.5 安全区 `env()` / `constant()` 与其中的 px

| 文件:行 | 值 | 原因 |
| --- | --- | --- |
| miniprogram/pages/collection/index.wxss:27 | `padding: 40rpx 36rpx 34px` | 底部值与下面两条安全区覆盖同单位衔接，故保留 px |
| miniprogram/pages/collection/index.wxss:28 | `padding-bottom: calc(34px + constant(safe-area-inset-bottom))` | 安全区表达式 |
| miniprogram/pages/collection/index.wxss:29 | `padding-bottom: calc(34px + env(safe-area-inset-bottom))` | 安全区表达式 |

### 3.6 Canvas / JS 坐标对齐的覆盖层

| 文件:行 | 值 | 原因 |
| --- | --- | --- |
| miniprogram/pages/pack/index.wxss（整文件） | 全部 px | 演出舞台：`.topbar` 的 `padding-top` 由页面注入 `statusBarHeight`（px）；HUD 位置与 Canvas 绘制坐标同一坐标系下对齐，rpx 化会在非 750 宽机型上错位 |
| miniprogram/pages/pack/index.wxss:115-116 | `calc(42px + env(...))` | 安全区叠加在 px 坐标系之上 |
| miniprogram/pages/pack/index.wxss:157-158 | `calc(120px + env(...))` | 同上 |
| miniprogram/pages/resources/index.wxss:18 | `height: 120px` | 帧率画布盒高：页面用 selector query 取 CSS 像素尺寸作绘制坐标系，改 rpx 会改变绘制空间 |

## 4. 新增 WXSS 的规则

1. 先问「这个值要不要随屏宽缩放」：要 → `rpx`；不要（厚度、阴影、字距、坐标）→ `px`。
2. 同一属性在全局与页面里必须同单位。全局定了 `font-size: 34rpx`，页面覆盖就写 `60rpx`，不再写 `30px`。
3. 页面覆盖规则优先复用全局 class，只在必要时覆盖差异项，避免把整块布局尺寸抄一遍。
4. 新增 `env(safe-area-inset-*)` 时，`calc()` 里的常量与相邻回退值保持同单位，并同时写 `constant()` 与 `env()` 两行。
5. 覆盖层（绝对定位 HUD、Canvas 上方的 DOM）默认 `px`，除非确认该层不参与任何像素坐标计算。
6. 提交前自查：

```bash
# 列出所有仍是 px 的位置，逐条对照 §3，新增的 px 必须在例外清单里
grep -rn '[0-9.]\+px' miniprogram --include='*.wxss'

npm run verify
```

## 5. 已知未验证项

本次只做了静态换算与 `npm run verify`，**未在微信开发者工具与真机上做视觉验收**。`rpx` 在平板（宽屏比 > 2:1）与旧内核上的实际观感、`.tap-hover` 的按压回弹手感，均需人工验收。
