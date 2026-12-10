#!/usr/bin/env bash
# 下载 NIST ACVP 官方向量（ML-DSA / SLH-DSA / ML-KEM）并校验 SHA-256（向量较大，不纳入仓库）。
set -euo pipefail
cd "$(dirname "$0")/.."
BASE=https://raw.githubusercontent.com/usnistgov/ACVP-Server/master/gen-val/json-files
while read -r dir name sha; do
  [ -n "$dir" ] || continue
  mkdir -p "tests/vectors/acvp/$dir"
  f="tests/vectors/acvp/$dir/$name.json"
  [ -f "$f" ] || curl -fsSL -o "$f" "$BASE/$name/internalProjection.json"
  got=$( (command -v sha256sum >/dev/null && sha256sum "$f" || shasum -a 256 "$f") | cut -d' ' -f1)
  if [ "$got" != "$sha" ]; then
    echo "校验失败：$f（上游可能已更新，需人工复核后更新本脚本中的哈希）" >&2
    exit 1
  fi
  echo "OK $f"
done <<'LIST'
ml-dsa ML-DSA-keyGen-FIPS204 d4f2771fcb883f8cb77503b6e10416b0e2d4f7c20f5cd4998fa387a3b8ac9c8c
ml-dsa ML-DSA-sigGen-FIPS204 ba88872cab864233a00a440bd8702fc6592ab28c46f556d608c82e36a6b0d3b6
ml-dsa ML-DSA-sigVer-FIPS204 4854f7925098fab1a5d934ad9d18c7173588257fded326749977630d5fe9173a
slh-dsa SLH-DSA-keyGen-FIPS205 37e3005b8c9592ea602157e46eb7d9cd17d95455b9c5fc0c1a1a4726609c8592
slh-dsa SLH-DSA-sigVer-FIPS205 fc63f0985992bad1e68d24a74b3eec2b82199b4a94b06ba7195b61c44ec092d0
ml-kem ML-KEM-keyGen-FIPS203 1708c2d54d17a53577cd56694c002ef7a6687baaf05d567a077fee770a56d713
ml-kem ML-KEM-encapDecap-FIPS203 42d4cf0816c9998fd43259ffd28773944be096a94dff2140346fa3f6de75f055
LIST
