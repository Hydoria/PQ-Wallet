// 字节与编码工具。只做格式转换，不做任何安全判断。

export type Hex = `0x${string}`;

export function isHex(s: unknown, bytes?: number): s is Hex {
  if (typeof s !== 'string' || !/^0x([0-9a-fA-F]{2})*$/.test(s)) return false;
  return bytes === undefined || s.length === 2 + bytes * 2;
}

export function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const h = hex.startsWith('0x') ? hex.slice(2) : hex;
  if (h.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(h)) throw new Error('HEX');
  const out = new Uint8Array(h.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(2 * i, 2 * i + 2), 16);
  return out;
}

export function bytesToHex(b: ArrayBuffer | Uint8Array): Hex {
  const u = b instanceof Uint8Array ? b : new Uint8Array(b);
  let s = '0x';
  for (const x of u) s += x.toString(16).padStart(2, '0');
  return s as Hex;
}

export function utf8ToHex(s: string): Hex {
  return bytesToHex(new TextEncoder().encode(s));
}

export function b64url(bytes: ArrayBuffer | Uint8Array): string {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (const b of u) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromB64url(s: string): Uint8Array<ArrayBuffer> {
  const t = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  const out = new Uint8Array(t.length);
  for (let i = 0; i < t.length; i++) out[i] = t.charCodeAt(i);
  return out;
}

export function b64(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

export function fromB64(s: string): Uint8Array<ArrayBuffer> {
  const t = atob(s);
  const out = new Uint8Array(t.length);
  for (let i = 0; i < t.length; i++) out[i] = t.charCodeAt(i);
  return out;
}

/** 0x 十六进制数量 → bigint（JSON-RPC quantity）。 */
export function quantity(q: unknown): bigint {
  if (typeof q !== 'string' || !/^0x[0-9a-fA-F]{1,64}$/.test(q)) throw new Error('RPC_QUANTITY');
  return BigInt(q);
}

export function toQuantity(n: bigint | number): Hex {
  return `0x${BigInt(n).toString(16)}` as Hex;
}
