#!/usr/bin/env bash
# 构建扩展使用的 Rust 核心（crates/bindings-wasm）：
#   apps/extension/wasm-pkg/   wasm-bindgen 生成的 JS 胶水（不入库）
#   apps/extension/public/core.wasm   随扩展打包的 WASM（不入库）
set -euo pipefail
cd "$(dirname "$0")/.."
# 可复现：把源码与依赖的绝对路径映射为固定前缀，产物不含本机路径（路径可能含空格，用 ENCODED 形式）
ROOT="$(pwd)"
CARGO_HOME_DIR="${CARGO_HOME:-$HOME/.cargo}"
RUSTUP_HOME_DIR="${RUSTUP_HOME:-$HOME/.rustup}"
export CARGO_ENCODED_RUSTFLAGS="--remap-path-prefix=${ROOT}=/pqw"$'\x1f'"--remap-path-prefix=${CARGO_HOME_DIR}=/cargo"$'\x1f'"--remap-path-prefix=${RUSTUP_HOME_DIR}=/rustup"
WASM_BINDGEN_WANT="$(sed -n 's/^wasm-bindgen = "=\(.*\)"/\1/p' crates/bindings-wasm/Cargo.toml)"
if [[ "$(wasm-bindgen --version)" != "wasm-bindgen ${WASM_BINDGEN_WANT}" ]]; then
  echo "需要 wasm-bindgen-cli ${WASM_BINDGEN_WANT}（与 Cargo.toml 锁定版本一致）" >&2
  exit 1
fi
cargo build --locked --release --target wasm32-unknown-unknown -p bindings-wasm
OUT=apps/extension/wasm-pkg
rm -rf "$OUT" && mkdir -p "$OUT" apps/extension/public
wasm-bindgen --target web --no-typescript --out-dir "$OUT" "${CARGO_TARGET_DIR:-target}/wasm32-unknown-unknown/release/bindings_wasm.wasm"
wasm-bindgen --target web --out-dir "$OUT" "${CARGO_TARGET_DIR:-target}/wasm32-unknown-unknown/release/bindings_wasm.wasm"
mv "$OUT/bindings_wasm_bg.wasm" apps/extension/public/core.wasm
rm -f "$OUT/bindings_wasm_bg.wasm.d.ts"
ls -l apps/extension/public/core.wasm
shasum -a 256 apps/extension/public/core.wasm
