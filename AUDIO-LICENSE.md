# 发音音频许可与生成说明

本项目随包分发的 1,200 条单词发音（`miniprogram/pkg-audio-a` / `pkg-audio-b`）全部由本地离线 TTS 生成，不使用任何来源不明的音频、不包含静音或占位片段。

## 1. 引擎与声音

| 项 | 内容 |
| --- | --- |
| 引擎 | `piper-tts 1.3.0`（MIT，https://github.com/OHF-Voice/piper1-gpl ，PyPI 包 `piper-tts`） |
| Voice | `en_US-libritts_r-medium`（904 speakers，22,050Hz） |
| Voice 来源 | https://huggingface.co/rhasspy/piper-voices/tree/main/en/en_US/libritts_r/medium （本环境经 hf-mirror.com 下载，文件哈希一致） |
| 训练数据 | LibriTTS-R，openslr.org/141，**CC BY 4.0** |
| 模型 sha256 | `10bb85e071d616fcf4071f369f1799d0491492ab3c5d552ec19fb548fac13195` |
| 配置 sha256 | `b471dc60d2d8335e819c393d196d6fbf792817f40051257b269878505bc9afb3` |

Piper 代码为 MIT；LibriTTS-R 为 CC BY 4.0，**再分发需署名**。应用内与 README 均需保留：

> 单词发音：Piper 合成，声音数据来自 LibriTTS-R（CC BY 4.0）。

## 2. 固定生成参数

| 参数 | 值 |
| --- | --- |
| speaker | `0` |
| length_scale | `1.0` |
| noise_scale | `0.667` |
| noise_w_scale | `0.8` |
| normalize_audio | 默认 `true`（piper 内置） |
| 输出 | MP3，22,050Hz，单声道，`libmp3lame` 24kbps |

参数写死在 `scripts/audio/generate_audio.py`，命令行不可覆盖；脚本启动时会校验模型/配置 sha256。

## 3. 复现步骤

```bash
# 1) 安装（独立 venv，不进入小程序包）
python3 -m venv .venv && .venv/bin/pip install piper-tts

# 2) 下载 voice（约 75MB，不入库）
mkdir -p .tts-voice && cd .tts-voice
curl -fLO https://hf-mirror.com/rhasspy/piper-voices/resolve/main/en/en_US/libritts_r/medium/en_US-libritts_r-medium.onnx
curl -fLO https://hf-mirror.com/rhasspy/piper-voices/resolve/main/en/en_US/libritts_r/medium/en_US-libritts_r-medium.onnx.json
cd ..

# 3) 生成（先 --limit 20 抽检，再全量）
.venv/bin/python scripts/audio/generate_audio.py \
  --list data-source/audio/selected-words.json --out .build/audio --limit 20
.venv/bin/python scripts/audio/generate_audio.py \
  --list data-source/audio/selected-words.json --out .build/audio

# 4) 整理进分包 + 生成 manifest
node scripts/audio/build_audio_manifest.mjs
```

## 4. 本环境实际校验（客观项）

- 全量 1,200 条：`ffprobe` 全部为 `mp3 / 22050Hz / 1ch`，时长 128–987ms（中位 569ms）。
- 响度：`volumedetect` 的 mean_volume 为 -22.8 ~ -8.8 dB（中位 -15.9 dB），确认不是静音。
- 自动化校验：`tests/audio.test.mjs` 校验文件存在、字节数、时长范围、MP3 帧头、分包体积，并对 40 条抽样 `ffprobe`。

**未做**：人工试听与 ASR 回识。因此本报告只声明“格式/时长/非静音/可解码”通过，不声明主观音质或发音准确率。若需音质验收，请在真机或本地播放器抽听 `data-source/audio/selected-words.json` 中的词。

## 5. 再分发注意

- 音频由 CC BY 4.0 声音数据合成，需保留署名；不得移除应用内“数据来源”说明。
- Piper 模型文件（.onnx/.json）不随小程序包分发，仅分发合成后的音频。
- 若替换 voice，必须重新核对 voice 对应数据集的许可，并更新本文件的 sha256 与署名。
