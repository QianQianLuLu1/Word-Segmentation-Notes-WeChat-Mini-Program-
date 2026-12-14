#!/usr/bin/env bash
# 重新下载词库原始文件（体积较大，默认不随仓库分发）。
# 用法：bash scripts/fetch-sources.sh
set -euo pipefail
cd "$(dirname "$0")/.."

mkdir -p data-source/wordlists data-source/ecdict

KB_BASE="https://raw.githubusercontent.com/KyleBing/english-vocabulary/731240a848dca14e2cf17510f384312b788863c1/full_line_jsonl/sentence/%E6%AD%A3%E5%BA%8F"
curl -fL --retry 3 -o data-source/wordlists/KyleBing-CET4.jsonl "$KB_BASE/%E5%9B%9B%E7%BA%A7.jsonl"
curl -fL --retry 3 -o data-source/wordlists/KyleBing-CET6.jsonl "$KB_BASE/%E5%85%AD%E7%BA%A7.jsonl"
curl -fL --retry 3 -o data-source/wordlists/KyleBing-LICENSE \
  "https://raw.githubusercontent.com/KyleBing/english-vocabulary/731240a848dca14e2cf17510f384312b788863c1/LICENSE"

curl -fL --retry 3 -o data-source/ecdict/ecdict.csv \
  "https://raw.githubusercontent.com/skywind3000/ECDICT/39cfb9672c0906b63569e0453c2e6abfb9ab182a/ecdict.csv"
curl -fL --retry 3 -o data-source/ecdict/LICENSE \
  "https://raw.githubusercontent.com/skywind3000/ECDICT/39cfb9672c0906b63569e0453c2e6abfb9ab182a/LICENSE"

echo "== sha256（应与 SOURCES.md 记录一致）"
sha256sum data-source/ecdict/ecdict.csv data-source/wordlists/KyleBing-CET4.jsonl data-source/wordlists/KyleBing-CET6.jsonl

node scripts/prepare-sources.mjs
node scripts/build-data.mjs
