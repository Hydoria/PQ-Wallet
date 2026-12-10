#!/usr/bin/env python3
"""验签合约自审的参考实现（只用 Python 标准库 hashlib，与被测代码无共同来源）。
输出 0x 开头的十六进制，供 Foundry vm.ffi 读取。

  shake <hex> <outLen>      SHAKE256
  ball <ctilde32>           FIPS 204 算法 29 SampleInBall（τ=39），256 字节：0、1、2（2 表示 −1）
  ballfb <ctilde32>         同上，但第一个输出块（136 字节）换成全 0xff，用来走到合约里的后备路径
"""
import hashlib, sys

def ball(stream, tau=39):
    signs = int.from_bytes(stream[:8], "little")
    pos = 8
    c = [0] * 256
    for i in range(256 - tau, 256):
        while True:
            j = stream[pos]
            pos += 1
            if j <= i:
                break
        c[i] = c[j]
        c[j] = 2 if signs & 1 else 1
        signs >>= 1
    return bytes(c)

cmd = sys.argv[1]
if cmd == "shake":
    data = bytes.fromhex(sys.argv[2][2:])
    out = hashlib.shake_256(data).digest(int(sys.argv[3]))
elif cmd == "ball":
    out = ball(hashlib.shake_256(bytes.fromhex(sys.argv[2][2:])).digest(136 * 8))
elif cmd == "ballfb":
    s = hashlib.shake_256(bytes.fromhex(sys.argv[2][2:])).digest(136 * 8)
    out = ball(b"\xff" * 136 + s[136:])
else:
    sys.exit(2)
sys.stdout.write("0x" + out.hex())
