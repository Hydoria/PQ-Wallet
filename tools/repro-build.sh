#!/usr/bin/env bash
# 可复现构建核对：把当前源码（已跟踪与未忽略的文件）复制到两个不同路径的干净目录，
# 各自独立构建 WASM 核心与扩展（不共享 target/、node_modules/），比较产物逐文件 SHA-256。
#
#   bash tools/repro-build.sh [输出报告路径]
#
# 前提：rustup（按 rust-toolchain.toml 自动选 1.97.0）、wasm-bindgen-cli（版本同 Cargo.toml）、
# Node 22 + pnpm（按 pnpm-lock.yaml 冻结安装；可用离线缓存）。
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$(pwd)"
REPORT="${1:-}"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/pqw-repro.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT

export SOURCE_DATE_EPOCH="$(git log -1 --format=%ct)"
export TZ=UTC LC_ALL=C

build_in() {
  local dir="$1"
  mkdir -p "$dir"
  git ls-files -z -co --exclude-standard | (cd "$ROOT" && xargs -0 tar -cf - --) | tar -xf - -C "$dir"
  (
    cd "$dir"
    CARGO_TARGET_DIR="$dir/target" bash tools/build-wasm.sh >/dev/null
    pnpm install --frozen-lockfile --prefer-offline --silent >/dev/null
    cd apps/extension && pnpm exec wxt build >/dev/null
  )
  (cd "$dir/apps/extension/.output/chrome-mv3" && find . -type f -print0 | sort -z | xargs -0 shasum -a 256)
}

echo "构建 A …" >&2
build_in "$WORK/a/src" > "$WORK/a.sha"
echo "构建 B（不同路径）…" >&2
build_in "$WORK/bb/另一个 目录" > "$WORK/b.sha"

if diff -u "$WORK/a.sha" "$WORK/b.sha" > "$WORK/diff.txt"; then
  RESULT="一致"
else
  RESULT="不一致"
fi
SUM="$(shasum -a 256 "$WORK/a.sha" | cut -d' ' -f1)"
WASM="$(grep ' ./core.wasm$' "$WORK/a.sha" | cut -d' ' -f1)"

{
  echo "源码提交：$(git rev-parse --short HEAD)$(git diff --quiet HEAD -- . ':!docs' || echo '（含未提交改动）')"
  echo "工具链：$(rustc --version)；$(wasm-bindgen --version)；node $(node --version)；pnpm $(pnpm --version)；$(uname -sm)"
  echo "结果：两次独立构建 ${RESULT}（$(wc -l < "$WORK/a.sha" | tr -d ' ') 个文件）"
  echo "core.wasm SHA-256：${WASM}"
  echo "文件清单 SHA-256：${SUM}"
  echo
  cat "$WORK/a.sha"
  if [[ "$RESULT" == "不一致" ]]; then echo; echo "差异："; cat "$WORK/diff.txt"; fi
} | tee "${REPORT:-/dev/null}"

[[ "$RESULT" == "一致" ]]
