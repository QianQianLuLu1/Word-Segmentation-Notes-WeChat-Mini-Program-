# 词库数据来源与许可

本目录保存词库构建所需的原始文件、许可证与字段说明。运行期小程序不读取本目录。

## 1. 词表 / 音标 / 词性 / 中文释义 / 例句

| 项 | 内容 |
| --- | --- |
| 仓库 | https://github.com/KyleBing/english-vocabulary |
| 固定提交 | `731240a848dca14e2cf17510f384312b788863c1`（master，2026-12-14 拉取） |
| 许可 | BSD 3-Clause（见 `wordlists/KyleBing-LICENSE`） |
| 使用文件 | `full_line_jsonl/sentence/正序/四级.jsonl`、`.../六级.jsonl` |
| 本地文件名 | `wordlists/KyleBing-CET4.jsonl`（7,403,986 B）、`wordlists/KyleBing-CET6.jsonl`（4,340,935 B） |
| sha256 | CET4 `e70511755f8da283ce25d37dd0662b0db35180aad0735c0767eedb37b8508e98`；CET6 `2c2f65773b7d272334efeb5ad302382b18f791c58bb238a6feb777a7c4b81f8b` |
| 字段 | `word`（词条）、`us`/`uk`（美/英音标）、`translations[].translation`（中文释义）、`translations[].type`（词性）、`sentences[].sentence`（英文例句）、`sentences[].translation`（例句中文，未进入运行期数据） |

原始文件每行一个 JSON 对象：CET-4 7,508 行、CET-6 5,651 行（合计 13,159 行，含短语与重复词条）。过滤为单个英文单词后：CET-4 4,544 个、CET-6 3,991 个、交集 1,873 个、并集 6,662 个。

## 2. 词频 / 音标兜底 / 词性兜底

| 项 | 内容 |
| --- | --- |
| 仓库 | https://github.com/skywind3000/ECDICT |
| 固定提交 | `39cfb9672c0906b63569e0453c2e6abfb9ab182a`（master，2026-12-14 拉取） |
| 许可 | MIT（见 `ecdict/LICENSE`） |
| 使用文件 | `ecdict.csv`（66,009,548 B，sha256 `d1ecbdf9ee2b920afb6f430ca6b6b9ff559588cf0dff86e04bd255f9390843cc`），**体积原因不入库/不随 zip 分发**，可用 `scripts/fetch-sources.sh` 重新下载 |
| 派生文件 | `ecdict/ecdict-cet.csv`（192,806 B，sha256 `a327176fb21afd84f4c4243d3fe7cf0f00ff70261a0daee927b4b700e33b7fa8`，仅含上述 6,662 词）：`word,phonetic,bnc,frq,pos` |
| 用途 | ① 词频（优先 `frq`，其次 `bnc`，都没有时取 60,000 并在报告计数）；② KyleBing 缺音标时的音标兜底（大小写不敏感，如 Mister/Islam/Saturn）；③ 缺词性时用 `pos` 首段兜底 |

## 3. 构建规则（可复核）

1. 只接受 `^[a-z][a-z'\-]*$` 的单词，过滤短语与带空格条目。
2. 以 CET-4 词表优先：出现在 CET-4 记为 `CET4`，仅出现在 CET-6 记为 `CET6`（CET-6 新增）。
3. 音标：KyleBing `us` → `uk` → ECDICT；统一包成 `/.../`。仍无音标的词条**剔除**，不编造。
4. 词性：取第一条 `translations[].type`，`n/v/vt/vi/adj/adv/prep/pron/num/conj/int/art/aux/abbr` 归一为 `n.` `v.` `adj.` 等；无 type 时用 ECDICT `pos` 首段；仍无则记 `—`。
5. 中文释义：最多合并 4 条 translation，`；` 连接，超过 90 字截断加 `…`，不做改写。
6. 英文例句：优先取同时满足「4–24 个词 + 含该词整词」的第一条，否则取该词条第一条；缺失记 0 长度并在构建报告计数。
7. 难度分（A5）：`0.55*(1-1/ln(rank+2)) + 0.25*(CET6) + 0.20*min(len,12)/12`，按分位 30/65/92 切 N/R/SR/SSR。

## 4. 本次构建结果

- 去重后：CET-4 4,543 + CET-6 新增 2,118 = **6,661** 词（较 6,662 少 1，因 `reservior` 无任何来源音标且疑似拼写错误，已剔除）。
- 稀有度：N 1,999 / R 2,331 / SR 1,799 / SSR 532（目标 2,000/2,300/1,800/500）。
- 缺例句 206 条（3.09%），未知词性 3 条（`okay`、`reverse`、`misled`），缺词频 26 条（按 60,000 计）。
- 逐词 `rank/score/rarity` 见 `build-report.json`，汇总见 `build-summary.json`。

## 5. 许可与合规提示（必读）

- 两个上游仓库均在各自 `LICENSE` 中给出上述开源许可，本仓库保留原始文件与许可文本。
- 但词库/例句类数据常由上游从多个词典或工具聚合而来，上游仓库的许可**不必然覆盖**每一条译文与例句的原始著作权。商用或大规模再分发前，请法务确认：
  1. KyleBing 例句与中文释义的原始出处；
  2. ECDICT 词典数据的再分发范围；
  3. CET 词表本身的公开属性（词表事实性内容通常不构成作品，但释义/例句可能构成）。
- 本仓库未使用 Tatoeba、未抓取任何网站、未调用生成式模型补全词条。

## 6. 发音音频

1,200 条单词发音由本地 Piper（MIT）离线合成，声音为 `en_US-libritts_r-medium`，训练数据 LibriTTS-R（CC BY 4.0）。模型哈希、固定参数、复现命令与客观校验记录见项目根目录 `AUDIO-LICENSE.md`；音频清单见 `data-source/audio/selected-words.json` 与 `audio-summary.json`。
