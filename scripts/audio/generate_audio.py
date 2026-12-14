#!/usr/bin/env python3
"""
用 Piper（MIT）离线生成单词发音，固定 voice / speaker / 参数。

用法：
  .venv/bin/python scripts/audio/generate_audio.py \
      --list data-source/audio/selected-words.json \
      --out .build/audio --limit 20        # 抽检
  .venv/bin/python scripts/audio/generate_audio.py \
      --list data-source/audio/selected-words.json \
      --out .build/audio                   # 全量

输出：<out>/<pkg>/audio/<seq>_<slug>.mp3 + <out>/generated.jsonl
参数固定，禁止在命令行覆盖（保证可复现）。
"""
import argparse
import hashlib
import json
import re
import subprocess
import sys
import wave
from pathlib import Path

from piper import PiperVoice, SynthesisConfig

VOICE_NAME = "en_US-libritts_r-medium"
MODEL_SHA256 = "10bb85e071d616fcf4071f369f1799d0491492ab3c5d552ec19fb548fac13195"
CONFIG_SHA256 = "b471dc60d2d8335e819c393d196d6fbf792817f40051257b269878505bc9afb3"
SPEAKER_ID = 0
LENGTH_SCALE = 1.0
NOISE_SCALE = 0.667
NOISE_W_SCALE = 0.8
MP3_BITRATE = "24k"
SAMPLE_RATE = "22050"

ROOT = Path(__file__).resolve().parents[2]


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def slug(word: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", word.lower()).strip("_")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--list", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--model", default=str(ROOT / ".tts-voice" / f"{VOICE_NAME}.onnx"))
    ap.add_argument("--config", default=str(ROOT / ".tts-voice" / f"{VOICE_NAME}.onnx.json"))
    args = ap.parse_args()

    model = Path(args.model)
    config = Path(args.config)
    if not model.exists() or not config.exists():
        print("[fail] 缺少 voice 模型，见 AUDIO-LICENSE.md", file=sys.stderr)
        return 2
    if sha256(model) != MODEL_SHA256 or sha256(config) != CONFIG_SHA256:
        print("[fail] 模型 sha256 与固定版本不一致", file=sys.stderr)
        return 2

    items = json.loads(Path(args.list).read_text(encoding="utf-8"))
    if args.limit:
        items = items[: args.limit]

    out = Path(args.out)
    (out / "wav").mkdir(parents=True, exist_ok=True)
    voice = PiperVoice.load(str(model), str(config))
    syn = SynthesisConfig(
        speaker_id=SPEAKER_ID,
        length_scale=LENGTH_SCALE,
        noise_scale=NOISE_SCALE,
        noise_w_scale=NOISE_W_SCALE,
    )

    records = []
    for item in items:
        wav_path = out / "wav" / (item["file"].replace(".mp3", ".wav"))
        wav_path.parent.mkdir(parents=True, exist_ok=True)
        with wave.open(str(wav_path), "wb") as wf:
            voice.synthesize_wav(item["word"], wf, syn)
        with wave.open(str(wav_path), "rb") as wf:
            duration_ms = round(wf.getnframes() * 1000 / wf.getframerate())

        mp3_path = out / item["pkg"] / "audio" / item["file"]
        mp3_path.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(
            [
                "ffmpeg", "-y", "-loglevel", "error", "-i", str(wav_path),
                "-ar", SAMPLE_RATE, "-ac", "1", "-c:a", "libmp3lame",
                "-b:a", MP3_BITRATE, str(mp3_path),
            ],
            check=True,
        )
        wav_path.unlink()
        records.append(
            {
                "id": item["id"],
                "word": item["word"],
                "pkg": item["pkg"],
                "file": item["file"],
                "bytes": mp3_path.stat().st_size,
                "durationMs": duration_ms,
                "voice": VOICE_NAME,
                "speaker": SPEAKER_ID,
            }
        )
        print(f"[ok] {item['id']} {duration_ms}ms {mp3_path.stat().st_size}B", flush=True)

    with open(out / "generated.jsonl", "w", encoding="utf-8") as fh:
        for rec in records:
            fh.write(json.dumps(rec, ensure_ascii=False) + "\n")
    print(f"[done] {len(records)} 条 -> {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
