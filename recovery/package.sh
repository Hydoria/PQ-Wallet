#!/usr/bin/env bash
# Local unsigned bundle. Never takes wallet data or signing credentials.
set -euo pipefail
cd "$(dirname "$0")/.."
cargo build --locked --release -p pqw-backup --bin pqw-recovery
bin="${CARGO_TARGET_DIR:-target}/release/pqw-recovery"
"$bin" self-test
node recovery/build.mjs
out=dist/recovery
cp "$bin" "$out/pqw-recovery"
cp recovery/{README.md,format.cddl} LICENSE "$out/"
cp docs/PQ-WALLET-BACKUP-V3.zh-CN.md "$out/"
(
  cd "$out"
  files=(PQ-Wallet-Offline.html pqw-recovery README.md format.cddl LICENSE PQ-WALLET-BACKUP-V3.zh-CN.md)
  shasum -a 256 "${files[@]}" > SHA256SUMS.txt
  shasum -a 256 -c SHA256SUMS.txt
  tar -czf "../PQ-Wallet-Recovery-3.1-$(uname -s)-$(uname -m).tar.gz" "${files[@]}" SHA256SUMS.txt
)
