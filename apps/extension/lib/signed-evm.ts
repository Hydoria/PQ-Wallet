/** 读已签的 EIP-1559 交易（0x02 开头）里的 to、value、data。格式不对就返回 null，不猜。 */
export function decodeSignedEip1559(raw: string): { to: string | null; value: bigint; data: string } | null {
  if (!/^0x02([0-9a-fA-F]{2})+$/.test(raw)) return null;
  const b = raw.slice(4);
  let pos = 0;
  const byte = () => {
    if (pos + 2 > b.length) throw new Error('RLP');
    const v = parseInt(b.slice(pos, pos + 2), 16);
    pos += 2;
    return v;
  };
  const len = (n: number) => {
    if (n > 4) throw new Error('RLP');
    let v = 0;
    for (let i = 0; i < n; i++) v = v * 256 + byte();
    return v;
  };
  /** 读一项的头：返回内容长度和是否列表 */
  const head = () => {
    const p = byte();
    if (p < 0x80) {
      pos -= 2;
      return { list: false, size: 1 };
    }
    if (p < 0xb8) return { list: false, size: p - 0x80 };
    if (p < 0xc0) return { list: false, size: len(p - 0xb7) };
    if (p < 0xf8) return { list: true, size: p - 0xc0 };
    return { list: true, size: len(p - 0xf7) };
  };
  const str = () => {
    const h = head();
    if (h.list || pos + h.size * 2 > b.length) throw new Error('RLP');
    const v = b.slice(pos, pos + h.size * 2);
    pos += h.size * 2;
    return v;
  };
  try {
    const outer = head();
    if (!outer.list || pos + outer.size * 2 !== b.length) return null;
    for (let i = 0; i < 5; i++) str(); // chainId、nonce、优先费、最高费、gas
    const to = str();
    const value = str();
    const data = str();
    if (to.length !== 0 && to.length !== 40) return null;
    return { to: to ? `0x${to}` : null, value: value ? BigInt(`0x${value}`) : 0n, data: `0x${data}`.toLowerCase() };
  } catch {
    return null;
  }
}
