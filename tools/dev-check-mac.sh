#!/usr/bin/env bash
# 本机（macOS）一键检查：Rust 测试、WASM 构建、S01 WASM 实测、扩展构建与端到端测试。
# 用法：在项目根目录执行  bash tools/dev-check-mac.sh
# 结果写入 results/dev-check-<时间>.txt，便于回传分析。
set -uo pipefail
cd "$(dirname "$0")/.."
mkdir -p results
OUT="results/dev-check-$(date +%Y%m%d-%H%M%S).txt"
step() { echo; echo "===== $* ====="; }
run() { echo "\$ $*"; "$@"; echo "[退出码 $?]"; }

{
  step 环境
  uname -a; sysctl -n machdep.cpu.brand_string 2>/dev/null || true
  command -v rustup cargo node pnpm forge || true
  rustc --version 2>/dev/null; node --version 2>/dev/null; pnpm --version 2>/dev/null

  step "官方向量（ACVP）"
  run bash tools/fetch-vectors.sh

  step "Rust：格式、静态检查、测试（原生）"
  run cargo fmt --all --check
  run cargo clippy --workspace --all-targets
  run cargo test --workspace --release

  step "依赖审计（漏洞公告、许可证、来源）"
  run cargo deny check
  command -v pnpm >/dev/null && run pnpm audit --prod

  step "Rust：WASM 构建（浏览器目标）"
  run cargo build --release --target wasm32-unknown-unknown -p wallet-encoding -p crypto-api -p crypto-pq -p crypto-registry -p key-vault -p chain-evm -p signer
  ls -l target/wasm32-unknown-unknown/release/*.rlib 2>/dev/null | head

  if [ -f internal/spikes/s01-ml-dsa/run-s01.sh ]; then
    step "S01：ML-DSA WASM 实测"
    run bash internal/spikes/s01-ml-dsa/run-s01.sh
  fi

  step "扩展：安装依赖与构建"
  if command -v pnpm >/dev/null; then
    run pnpm install --frozen-lockfile
    run pnpm build:ext
    if [ -n "${CHROME_PATH:-}" ]; then
      step "扩展：端到端测试（CHROME_PATH=$CHROME_PATH）"
      run pnpm test:ext
    else
      echo "跳过端到端测试：未设置 CHROME_PATH。品牌版 Chrome 137+ 不支持 --load-extension，"
      echo "可安装 Chrome for Testing：npx @puppeteer/browsers install chrome@stable，然后把可执行文件路径设为 CHROME_PATH。"
    fi
  else
    echo "未找到 pnpm：corepack enable && corepack prepare pnpm@10.28.0 --activate"
  fi
} 2>&1 | tee "$OUT"

echo
echo "完成，结果已保存到 $OUT"
