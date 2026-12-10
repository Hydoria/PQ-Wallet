#!/usr/bin/env bash
# 拉取固定版本的第三方合约（不入库，放在 contracts/lib/）。
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p lib
fetch() { # 目录 仓库 提交
  local dir="lib/$1" repo="$2" rev="$3"
  if [ ! -d "$dir/.git" ]; then git clone -q "https://github.com/$repo.git" "$dir"; fi
  git -C "$dir" fetch -q origin "$rev" 2>/dev/null || git -C "$dir" fetch -q origin
  git -C "$dir" checkout -q "$rev"
  git -C "$dir" submodule update -q --init --recursive
  echo "$1 $(git -C "$dir" rev-parse HEAD)"
}
fetch forge-std foundry-rs/forge-std v1.9.7
fetch safe-smart-account safe-global/safe-smart-account 192c7dc67290940fcbc75165522bb86a37187069  # v1.4.1-build.0
fetch openzeppelin-contracts OpenZeppelin/openzeppelin-contracts v5.0.2                          # 测试代币 tUSD 依赖

# ML-DSA 验签合约不再从网上拉取：锁定副本在 vendor/zknox-ethdilithium（核对：vendor/zknox-ethdilithium/verify.sh）
