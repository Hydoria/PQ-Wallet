#!/usr/bin/env bash
# 核对锁定副本：① 由本目录源码重新编译，初始化代码与随附产物逐字节相同；② 随附产物 + CREATE2 推出的地址
# 与 deployments/*.json 里已部署的验签合约、Keccak 辅助合约一致；③ 辅助合约运行时代码哈希与验签合约内写死的一致。
set -euo pipefail
cd "$(dirname "$0")"
CAST="${CAST:-$HOME/.foundry/bin/cast}"
DEPLOYER=0x4e59b44847b379578588920cA78FbF26c0B4956C
SALT=$("$CAST" keccak "pqw-safe-vault/v1")
forge build -q src/ZKNOX_dilithium.sol
python3 - "$CAST" "$DEPLOYER" "$SALT" <<'PY'
import json, subprocess, sys, glob
cast, deployer, salt = sys.argv[1:4]
built = json.load(open('out/ZKNOX_dilithium.sol/ZKNOX_dilithium.json'))['bytecode']['object']
pinned = json.load(open('artifact/ZKNOX_dilithium.json'))['bytecode']['object']
assert built == pinned, '重新编译的初始化代码与锁定产物不同'
runtime = open('artifact/f1600_170.hex').read().strip()
n = len(runtime) // 2
helper_init = '0x61' + format(n, '04x') + '8061000b5f395ff3' + runtime
k = lambda h: subprocess.check_output([cast, 'keccak', h], text=True).strip()
assert k('0x' + runtime) == '0x4afb4435879cdf8e50474c7aab2bc3a679caed432550ad6dba64f509309a817b', '辅助合约代码哈希不符'
def c2(init):
    h = k('0xff' + deployer[2:] + salt[2:] + k(init)[2:])
    return subprocess.check_output([cast, 'to-check-sum-address', '0x' + h[-40:]], text=True).strip()
helper = c2(helper_init)
verifier = c2(pinned + helper[2:].lower().rjust(64, '0'))
for f in sorted(glob.glob('../../deployments/*.json')):
    d = json.load(open(f))
    assert d['f1600Helper'].lower() == helper.lower(), f'{f}: 辅助合约地址不符'
    assert d['verifier'].lower() == verifier.lower(), f'{f}: 验签合约地址不符'
print('ok', 'helper', helper, 'verifier', verifier)
PY
