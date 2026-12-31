// 从链上读取代币的精度与符号。元数据不可信：净化后使用，可疑符号加标注。
import { SEL, decodeAbiString } from '../lib/abi';
import type { Hex } from '../lib/hex';
import * as rpc from '../lib/rpc';
import { sanitizeText, symbolSuspicious } from '../lib/text-safety';
import type { Network } from '../lib/types';

export async function readTokenMeta(net: Network, addr: string): Promise<{ symbol: string; decimals: number }> {
  const dec = await rpc.ethCall(net, { to: addr, data: SEL.decimals as Hex });
  const decimals = Number(BigInt(dec.slice(0, 66)));
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) throw new Error('BAD_DECIMALS');
  const symRaw = decodeAbiString(await rpc.ethCall(net, { to: addr, data: SEL.symbol as Hex }));
  const symbol = sanitizeText(symRaw ?? '?', 16) || '?';
  return { decimals, symbol: symbolSuspicious(symbol) ? `⚠${symbol}` : symbol };
}
