import { requireSession } from './session';
import { finishPlan } from './plan-state';
import { saveExecution as save } from './execution-store';
// Bitcoin（X7，ADR-009）：Esplora 查询、地址发现（间隔上限 20）、选币、计划构建、签名后广播与状态跟踪。
// 地址默认 P2WPKH（花费前不暴露公钥）；P2TR 在链上暴露公钥，界面标注。金额一律用聪（bigint / 十进制字符串）。
import { b64, fromB64 } from '../lib/hex';
import { loadCore } from '../lib/core';
import { KV, STORES, audit, get, getAll, kvGet, kvSet, put, update } from '../lib/db';
import { rpcUrlAllowed } from '../lib/networks';
import type { BtcKind, BtcNetworkName, BtcPlan, BtcPlanJson, Execution, RequestSource } from '../lib/types';
import { parseUnits } from '../lib/units';
import { walletEpoch, walletContext, type WalletContext } from '../lib/wallet-epoch';
import { PLAN_TTL_SEC, POLICY_VERSION, nowSec, stagePlan, openConfirm, sourceKey, withPendingSlot } from './plans';
import { signer, signerStatus } from './signer-host';
import { maybeNarrate } from './ai';

export interface BtcConfig {
  network: BtcNetworkName;
  esploraUrl: string;
}

export const DEFAULT_ESPLORA: Record<BtcNetworkName, string> = {
  bitcoin: 'https://mempool.space/api',
  testnet: 'https://mempool.space/testnet/api',
  signet: 'https://mempool.space/signet/api',
  regtest: 'http://127.0.0.1:3002',
};

const GAP_LIMIT = 20;
const TIMEOUT_MS = 15_000;
const KINDS: BtcKind[] = ['p2wpkh', 'p2tr'];
const MAX_FEE_RATE = 1000; // 聪/vB，超过视为异常
export const SATS = 8;

type StoredConfig = BtcConfig & { endpoints?: Partial<Record<BtcNetworkName, string>> };

export async function btcConfig(): Promise<BtcConfig> {
  const { network, esploraUrl } = await kvGet<BtcConfig>(KV.btcConfig) ?? parseBtcConfig({ network: 'bitcoin' });
  return { network, esploraUrl };
}

export function parseBtcConfig(c: Record<string, unknown>): BtcConfig {
  const network = ['bitcoin', 'testnet', 'signet', 'regtest'].includes(c.network as string) ? (c.network as BtcNetworkName) : null;
  if (!network) throw new Error('BTC_NETWORK');
  const esploraUrl = String(c.esploraUrl || DEFAULT_ESPLORA[network]).replace(/\/+$/, '');
  if (!rpcUrlAllowed(esploraUrl)) throw new Error('RPC_URL_NOT_ALLOWED');
  return { network, esploraUrl };
}

export async function setBtcConfig(c: Record<string, unknown>): Promise<BtcConfig> {
  // 切网时省略地址，设置页显式留空才恢复默认服务。
  const next = parseBtcConfig(c);
  const { network, esploraUrl } = await update<StoredConfig>(STORES.kv, KV.btcConfig, current => {
    const endpoints = { ...current?.endpoints };
    if (current) endpoints[current.network] = current.esploraUrl;
    const saved = endpoints[next.network];
    delete endpoints[next.network];
    const config = c.esploraUrl === undefined && saved ? parseBtcConfig({ network: next.network, esploraUrl: saved }) : next;
    return { ...config, endpoints };
  }, walletEpoch());
  await audit('wallet-ui', 'setBtcConfig', `${network} ${esploraUrl}`);
  return { network, esploraUrl };
}

// ---------------------------------------------------------------------------
// Esplora
// ---------------------------------------------------------------------------

async function esplora<T>(cfg: BtcConfig, path: string, init?: RequestInit): Promise<T> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(`${cfg.esploraUrl}${path}`, { ...init, signal: ctl.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    const text = await r.text();
    if (!r.ok) throw new Error(`ESPLORA_HTTP_${r.status}: ${text.slice(0, 200)}`);
    const ct = r.headers.get('content-type') ?? '';
    return (ct.includes('json') ? JSON.parse(text) : text) as T;
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw new Error('ESPLORA_TIMEOUT');
    throw e;
  } finally {
    clearTimeout(t);
  }
}

interface AddrStats {
  chain_stats: { funded_txo_count: number; funded_txo_sum: number; spent_txo_sum: number; tx_count: number };
  mempool_stats: { funded_txo_count: number; funded_txo_sum: number; spent_txo_sum: number; tx_count: number };
}

interface Utxo {
  txid: string;
  vout: number;
  value: number;
  status: { confirmed: boolean; block_height?: number };
}

const isTxid = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);

// ---------------------------------------------------------------------------
// 地址
// ---------------------------------------------------------------------------

interface AddrEntry {
  index: number;
  address: string;
  used?: boolean;
  balance?: string;
}
type AddrBook = Record<string, AddrEntry[]>; // key: `${network}/${account}/${kind}/${change}`

const bookKey = (n: BtcNetworkName, account: number, kind: BtcKind, change: number) => `${n}/${account}/${kind}/${change}`;

async function book(): Promise<AddrBook> {
  return (await kvGet<AddrBook>(KV.btcAddresses)) ?? {};
}

/** 确保某条链（receive/change）已派生到足够的地址（最后一个已用地址之后至少 GAP_LIMIT 个）。需要解锁。 */
async function ensureDerived(ctx: WalletContext, n: BtcNetworkName, account: number, kind: BtcKind, change: number): Promise<AddrEntry[]> {
  ctx.check();
  const b = await book();
  ctx.check();
  const k = bookKey(n, account, kind, change);
  const list = b[k] ?? [];
  const lastUsed = list.reduce((m, e) => (e.used ? Math.max(m, e.index) : m), -1);
  const want = lastUsed + 1 + GAP_LIMIT;
  if (list.length < want) {
    const st = await signerStatus().catch(() => ({ unlocked: false }));
    ctx.check();
    if (!st.unlocked) {
      if (list.length > 0) return list;
      throw new Error('LOCKED');
    }
    const r = await signer<{ addresses: { index: number; address: string }[] }>({ op: 'btcAddresses', network: n, account, kind, change, start: list.length, count: want - list.length });
    ctx.check();
    list.push(...r.addresses.map((a) => ({ index: a.index, address: a.address })));
    // 不覆盖其他账户/地址类型的并发派生，也不抹掉扫描刚写入的使用状态。
    const merged = await update<AddrBook>(STORES.kv, KV.btcAddresses, (cur) => {
      const existing = cur?.[k] ?? [];
      return { ...cur, [k]: list.map((e) => existing.find((x) => x.index === e.index) ?? e).concat(existing.filter((e) => e.index >= list.length)) };
    }, ctx.born);
    ctx.check();
    return merged[k]!;
  }
  return list;
}

/** 查询一条地址链的使用情况与余额，直到连续 GAP_LIMIT 个未用。 */
async function scanChain(ctx: WalletContext, cfg: BtcConfig, account: number, kind: BtcKind, change: number): Promise<AddrEntry[]> {
  for (let round = 0; round < 10; round++) {
    const list = await ensureDerived(ctx, cfg.network, account, kind, change);
    const stats: AddrStats[] = [];
    // 公共索引服务限制并发；不要一次轰出整条地址链。
    for (let i = 0; i < list.length; i += 4) {
      ctx.check();
      stats.push(...await Promise.all(list.slice(i, i + 4).map((e) => esplora<AddrStats>(cfg, `/address/${e.address}`))));
    }
    let changed = false;
    list.forEach((e, i) => {
      const s = stats[i]!;
      const used = s.chain_stats.tx_count + s.mempool_stats.tx_count > 0;
      const bal = BigInt(s.chain_stats.funded_txo_sum) - BigInt(s.chain_stats.spent_txo_sum) + BigInt(s.mempool_stats.funded_txo_sum) - BigInt(s.mempool_stats.spent_txo_sum);
      if (used !== !!e.used) changed = true;
      e.used = used;
      e.balance = bal.toString();
    });
    // 写回本轮查到的状态；同时保留别处刚派生出来、本轮还没查到的更靠后的地址
    const key = bookKey(cfg.network, account, kind, change);
    await update<AddrBook>(STORES.kv, KV.btcAddresses, (cur) => ({ ...cur, [key]: list.concat((cur?.[key] ?? []).filter((e) => e.index >= list.length)) }), ctx.born);
    ctx.check();
    const lastUsed = list.reduce((m, e) => (e.used ? Math.max(m, e.index) : m), -1);
    if (!changed || list.length >= lastUsed + 1 + GAP_LIMIT) return list;
  }
  return (await book())[bookKey(cfg.network, account, kind, change)] ?? [];
}

/** 不依赖索引服务的收款地址：本机推导，取本机记录中第一个未用过的地址（索引不可用时可能已被用过，界面需提示）。 */
export async function btcReceiveOffline(account = 0) {
  const ctx = walletContext();
  const cfg = await btcConfig();
  const out: Record<string, string | null> = {};
  for (const kind of KINDS) {
    const list = await ensureDerived(ctx, cfg.network, account, kind, 0);
    out[kind] = list.find((e) => !e.used)?.address ?? null;
  }
  ctx.check();
  return out;
}

const overviews = new Map<string, Promise<Awaited<ReturnType<typeof scanOverview>>>>();
// 一次扫描要查约 80 个地址。界面来回切换时用半分钟内的结果，不重复打索引服务；
// 构建交易、手动刷新、广播之后一律重新查（fresh）。只缓存成功的结果。
const OVERVIEW_TTL_MS = 30_000;
const recent = new Map<string, { at: number; epoch: number; value: Awaited<ReturnType<typeof scanOverview>> }>();
export function clearBtcOverviewCache(): void {
  recent.clear();
}
export async function btcOverview(account = 0, config?: BtcConfig, opts: { fresh?: boolean } = {}, ctx = walletContext()) {
  const cfg = config ?? await btcConfig();
  ctx.check();
  const { born } = ctx;
  // 钱包重置后换了种子：旧钱包的结果（缓存的、还在途中的）都不能给新钱包用
  const key = `${born}/${cfg.network}/${cfg.esploraUrl}/${account}`;
  const hit = recent.get(key);
  if (!opts.fresh && hit && hit.epoch === born && Date.now() - hit.at < OVERVIEW_TTL_MS) return hit.value;
  let pending = overviews.get(key);
  if (!pending) {
    pending = scanOverview(ctx, account, cfg).then((value) => {
      ctx.check();
      recent.set(key, { at: Date.now(), epoch: born, value });
      return value;
    }).finally(() => overviews.delete(key));
    overviews.set(key, pending);
  }
  return pending;
}

async function scanOverview(ctx: WalletContext, account: number, cfg: BtcConfig) {
  const chains: Record<string, AddrEntry[]> = {};
  let total = 0n;
  for (const kind of KINDS)
    for (const change of [0, 1]) {
      const list = await scanChain(ctx, cfg, account, kind, change);
      chains[`${kind}/${change}`] = list;
      for (const e of list) total += BigInt(e.balance ?? '0');
    }
  const receive = Object.fromEntries(KINDS.map((k) => [k, chains[`${k}/0`]!.find((e) => !e.used)?.address ?? null]));
  const used = Object.entries(chains).flatMap(([key, l]) => l.filter((e) => e.used).map((e) => ({ ...e, kind: key.split('/')[0], change: Number(key.split('/')[1]) })));
  chrome.runtime.sendMessage({ type: 'event', event: 'btcAddresses' }).catch(() => {});
  return { config: cfg, balance: total.toString(), receive, used };
}

// ---------------------------------------------------------------------------
// 发送
// ---------------------------------------------------------------------------

export async function feeEstimates(cfg: BtcConfig): Promise<{ slow: number; normal: number; fast: number }> {
  let est: Record<string, number> = {};
  try {
    est = await esplora<Record<string, number>>(cfg, '/fee-estimates');
  } catch {
    /* 无估算：使用最低费率 */
  }
  const pick = (t: string, d: number) => Math.min(MAX_FEE_RATE, Math.max(1, Math.ceil(Number(est[t]) || d)));
  return { slow: pick('144', 1), normal: pick('6', 2), fast: pick('2', 5) };
}

export interface BtcProposal {
  accountIndex: number;
  to: string;
  amount: string; // BTC 十进制
  feeRate?: number;
  source: RequestSource;
  note?: string;
}

/** 选币：已确认 UTXO 按金额降序累加，直到覆盖金额与手续费；找零低于粉尘线并入手续费。 */
export function selectCoins(
  utxos: { value: bigint; kind: BtcKind }[],
  amount: bigint,
  feeRate: number,
  vsize: (kinds: BtcKind[], withChange: boolean) => number,
  dust = 546n,
): { picked: number[]; fee: bigint; change: bigint } {
  const order = utxos.map((u, i) => ({ ...u, i })).sort((a, b) => (b.value > a.value ? 1 : b.value < a.value ? -1 : 0));
  const picked: number[] = [];
  let sum = 0n;
  for (const u of order) {
    picked.push(u.i);
    sum += u.value;
    const kinds = picked.map((i) => utxos[i]!.kind);
    const feeWith = BigInt(Math.ceil(vsize(kinds, true) * feeRate));
    if (sum >= amount + feeWith) {
      const change = sum - amount - feeWith;
      if (change >= dust) return { picked, fee: feeWith, change };
    }
    const feeWithout = BigInt(Math.ceil(vsize(kinds, false) * feeRate));
    if (sum >= amount + feeWithout) return { picked, fee: sum - amount, change: 0n };
  }
  throw new Error('INSUFFICIENT_FUNDS');
}

async function buildBtcPlanJson(p: BtcProposal, ctx = walletContext()): Promise<{ btc: BtcPlanJson; feeRate: number }> {
  const core = await loadCore();
  const cfg = await btcConfig();
  const to = String(p.to).trim();
  let toScript: string;
  try {
    toScript = core.btc_address_script(to, cfg.network);
  } catch (e) {
    throw new Error(String((e as Error).message).includes('AddressNetwork') ? 'BTC_ADDRESS_NETWORK' : 'BAD_ADDRESS');
  }
  const amount = parseUnits(String(p.amount), SATS);
  if (amount < 546n) throw new Error('AMOUNT_DUST');
  const fees = await feeEstimates(cfg);
  const feeRate = p.feeRate && p.feeRate >= 1 && p.feeRate <= MAX_FEE_RATE ? Math.ceil(p.feeRate) : fees.normal;

  // 收集已确认 UTXO（未确认的找零也可花，但首版只用已确认，避免依赖未确认链）
  await btcOverview(p.accountIndex, cfg, { fresh: true }, ctx);
  ctx.check();
  const b = await book();
  const coins: { txid: string; vout: number; value: bigint; kind: BtcKind; change: number; index: number }[] = [];
  for (const kind of KINDS)
    for (const change of [0, 1])
      for (const e of b[bookKey(cfg.network, p.accountIndex, kind, change)] ?? []) {
        if (!e.used || e.balance === '0') continue;
        ctx.check();
        const us = await esplora<Utxo[]>(cfg, `/address/${e.address}/utxo`);
        for (const u of us) if (u.status?.confirmed && isTxid(u.txid) && Number.isInteger(u.vout) && Number.isSafeInteger(u.value) && u.value > 0) coins.push({ txid: u.txid, vout: u.vout, value: BigInt(u.value), kind, change, index: e.index });
      }
  const changeList = await ensureDerived(ctx, cfg.network, p.accountIndex, 'p2wpkh', 1);
  const changeAddr = changeList.find((e) => !e.used)!;
  const changeScriptLen = 22;
  const vsize = (kinds: BtcKind[], withChange: boolean) =>
    core.btc_estimate_vsize(kinds.join(','), new Uint32Array(withChange ? [toScript.length / 2, changeScriptLen] : [toScript.length / 2]));
  const sel = selectCoins(coins, amount, feeRate, vsize);

  const btc: BtcPlanJson = {
    planId: crypto.randomUUID(),
    revision: 1,
    network: cfg.network,
    accountIndex: p.accountIndex,
    inputs: sel.picked.map((i) => {
      const c = coins[i]!;
      return { txid: c.txid, vout: c.vout, value: c.value.toString(), kind: c.kind, change: c.change, index: c.index };
    }),
    outputs: [{ address: to, value: amount.toString() }, ...(sel.change > 0n ? [{ address: changeAddr.address, value: sel.change.toString(), changeKind: 'p2wpkh' as const, changeIndex: changeAddr.index }] : [])],
    lockTime: 0,
    expiresAt: nowSec() + PLAN_TTL_SEC,
    policyVersion: POLICY_VERSION,
  };
  return { btc, feeRate };
}

/** 保存计划并打开确认窗口。 */
async function storeBtcPlan(born: number, btc: BtcPlanJson, source: RequestSource, feeRate: number, note?: string, psbt?: BtcPlan['psbt']): Promise<{ planId: string; done: Promise<string> }> {
  const core = await loadCore();
  const { planId, expiresAt } = btc;
  const digest = core.btc_plan_digest(JSON.stringify(btc)) as `0x${string}`;
  const plan: BtcPlan = {
    kind: 'btc-tx',
    planId,
    revision: 1,
    networkId: `btc:${btc.network}`,
    chainId: core.btc_chain_code(btc.network),
    accountIndex: btc.accountIndex,
    from: `btc:${btc.network}:${btc.accountIndex}`,
    expiresAt,
    policyVersion: POLICY_VERSION,
    digest,
    requestedBy: source,
    note: note?.slice(0, 1000),
    createdAt: Date.now(),
    status: 'awaiting',
    btc,
    feeRate,
    psbt,
  };
  await stagePlan(plan, born);
  await audit(sourceKey(source), psbt ? 'importPsbt' : 'proposeBtc', `${planId} to=${btc.outputs.filter((o) => !o.changeKind).map((o) => o.address).join(',')}`);
  return { planId, done: (await openConfirm(plan, born)).done };
}

export function proposeBtc(p: BtcProposal): Promise<{ planId: string; done: Promise<string> }> {
  const born = walletEpoch();
  return withPendingSlot(p.source, async () => {
    const { btc, feeRate } = await buildBtcPlanJson(p, walletContext(born));
    return storeBtcPlan(born, btc, p.source, feeRate, p.note);
  });
}

// ---------------------------------------------------------------------------
// PSBT（BIP-174）
// ---------------------------------------------------------------------------

/** 按发送参数生成未签 PSBT（不签名、不保存计划），供外部钱包查看或协作。需要解锁。 */
export async function btcExportPsbt(p: BtcProposal): Promise<{ psbt: string }> {
  const ctx = await requireSession();
  const { btc } = await buildBtcPlanJson(p, ctx);
  ctx.check();
  const r = await signer<{ psbt: string }>({ op: 'btcPlanPsbt', plan: btc });
  await audit(sourceKey(p.source), 'exportPsbt', btc.planId);
  ctx.check();
  return { psbt: r.psbt };
}

interface EsploraTx {
  vout: { value: number; scriptpubkey: string }[];
}

/**
 * 导入外部 PSBT：签名器按派生路径确认所有输入属于本钱包；本函数再向索引服务核对每个输入的金额、
 * 脚本与未花费状态（隔离见证 v0 的签名不承诺其他输入金额，不能只信 PSBT 自报的金额）。
 */
export function btcImportPsbt(o: { psbt: string; broadcast: boolean; source: RequestSource }): Promise<{ planId: string; done: Promise<string> }> {
  return withPendingSlot(o.source, () => importPsbt(o));
}

async function importPsbt(o: { psbt: string; broadcast: boolean; source: RequestSource }): Promise<{ planId: string; done: Promise<string> }> {
  const born = walletEpoch();
  const text = String(o.psbt ?? '').trim();
  if (!text || text.length > 2_000_000) throw new Error('PSBT_BASE64');
  const core = await loadCore();
  const cfg = await btcConfig();
  const imp = await signer<{ accountIndex: number; inputs: BtcPlanJson['inputs']; outputs: BtcPlanJson['outputs']; lockTime: number }>({ op: 'btcPsbtImport', psbt: text, network: cfg.network });
  for (const [n, i] of imp.inputs.entries()) {
    const addr = (await signer<{ addresses: { address: string }[] }>({ op: 'btcAddresses', network: cfg.network, account: imp.accountIndex, kind: i.kind, change: i.change, start: i.index, count: 1 })).addresses[0]!.address;
    const script = core.btc_address_script(addr, cfg.network);
    const tx = await esplora<EsploraTx>(cfg, `/tx/${i.txid}`).catch(() => null);
    const out = tx?.vout?.[i.vout];
    if (!out || String(out.value) !== i.value || out.scriptpubkey !== script) throw new Error(`PSBT_INPUT_MISMATCH:${n}`);
    const sp = await esplora<{ spent: boolean }>(cfg, `/tx/${i.txid}/outspend/${i.vout}`).catch(() => null);
    if (!sp || sp.spent) throw new Error(`PSBT_INPUT_SPENT:${n}`);
  }
  const btc: BtcPlanJson = { planId: crypto.randomUUID(), revision: 1, network: cfg.network, accountIndex: imp.accountIndex, inputs: imp.inputs, outputs: imp.outputs, lockTime: imp.lockTime, expiresAt: nowSec() + PLAN_TTL_SEC, policyVersion: POLICY_VERSION };
  const d = JSON.parse(core.btc_describe_plan(JSON.stringify(btc)));
  const feeRate = Math.ceil(Number(d.fee) / d.vsize);
  return storeBtcPlan(born, btc, o.source, feeRate, undefined, { original: text, broadcast: !!o.broadcast });
}

async function protectHold(e: Execution) {
  const plaintext = b64(new TextEncoder().encode(JSON.stringify({ raw: e.raw, signedPsbt: e.signedPsbt })));
  const { sealed } = await signer<{ sealed: string }>({ op: 'seal', label: 'btc-held', context: e.planId, plaintext });
  if (!sealed) throw new Error('SEAL_INPUT');
  e.sealedHold = sealed;
  e.raw = '0x';
  delete e.signedPsbt;
}

async function openHold(e: Execution): Promise<Pick<Execution, 'raw' | 'signedPsbt'>> {
  if (!e.sealedHold) return { raw: e.raw, signedPsbt: e.signedPsbt };
  const r = await signer<{ plaintext: string }>({ op: 'open', label: 'btc-held', context: e.planId, sealed: e.sealedHold });
  return JSON.parse(new TextDecoder().decode(fromB64(r.plaintext)));
}

export async function migrateHeldTransactions() {
  for (const e of await getAll<Execution>(STORES.executions)) {
    if (e.chain !== 'btc' || !e.hold || e.sealedHold) continue;
    const raw = e.raw;
    await protectHold(e);
    await update<Execution | undefined>(STORES.executions, e.planId, current =>
      current?.hold && current.raw === raw && current.signedPsbt ? e : current);
  }
}

export async function btcReadSigned(planId: string) {
  const e = await get<Execution>(STORES.executions, planId);
  if (!e || e.chain !== 'btc' || !e.hold || !e.sealedHold) throw new Error('NOT_BROADCASTABLE');
  return (await openHold(e)).signedPsbt;
}

/** 广播此前只签名未广播（导入 PSBT 时选择）的交易。 */
export async function btcBroadcast(planId: string): Promise<void> {
  const ctx = walletContext();
  await navigator.locks.request(`btc-broadcast:${planId}`, async () => {
    ctx.check();
    const e = await get<Execution>(STORES.executions, planId);
    if (!e || e.chain !== 'btc' || e.status !== 'signed' || !e.hold) throw new Error('NOT_BROADCASTABLE');
    const cfg = await btcConfig();
    if (`btc:${cfg.network}` !== e.networkId) throw new Error('BTC_NETWORK_CHANGED');
    const signed = await openHold(e);
    const current = await btcConfig();
    ctx.check();
    if (cfg.network !== current.network || cfg.esploraUrl !== current.esploraUrl) throw new Error('BTC_NETWORK_CHANGED');
    // 只有节点确认收到了对应交易才解除 hold，失败时仍须用户明确重试。
    const txid = await esplora<string>(cfg, '/tx', { method: 'POST', body: signed.raw.slice(2), headers: { 'content-type': 'text/plain' } });
    if (String(txid).trim() !== e.txHash) throw new Error('BTC_TXID_MISMATCH');
    if (!await save(e, { ...signed, sealedHold: undefined, hold: false, status: 'submitted', attempts: e.attempts + 1 })) return;
    clearBtcOverviewCache();
    followBtc(planId, 0, ctx);
    await audit('wallet-ui', 'btcBroadcast', planId).catch(() => {});
  });
}

export async function approveBtc(p: BtcPlan, proof: object): Promise<{ txid: string }> {
  const core = await loadCore();
  const d = JSON.parse(core.btc_describe_plan(JSON.stringify(p.btc)));
  const approval = { planId: p.planId, planRevision: p.revision, planDigest: p.digest, chainId: p.chainId, maxFeeWei: d.fee, expiresAt: p.expiresAt, proof };
  const r = await signer<{ raw: string; txid: string; authRecord: string }>({ op: 'signBtc', plan: p.btc, approval, now: nowSec() });
  if (r.authRecord) await kvSet(KV.authenticator, r.authRecord);
  const recipient = p.btc.outputs.find((o) => !o.changeKind);
  const ex: Execution = {
    planId: p.planId,
    digest: p.digest,
    networkId: p.networkId,
    chainId: p.chainId,
    from: p.from,
    nonce: 0,
    raw: `0x${r.raw}`,
    txHash: r.txid as `0x${string}`,
    status: 'signed',
    attempts: 0,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    requestedBy: p.requestedBy,
    counterparty: recipient?.address,
    chain: 'btc',
    btcAmount: recipient?.value,
    btcFee: d.fee,
  };
  if (p.psbt) {
    // 导入的 PSBT：用签好的交易终结原 PSBT（核对未签部分一致）
    ex.signedPsbt = core.btc_psbt_finalize(p.psbt.original, r.raw);
    ex.hold = !p.psbt.broadcast;
    if (ex.hold) await protectHold(ex);
  }
  await finishPlan(p, 'approved', { execution: ex }); // 广播前持久化（架构 §9）
  if (!ex.hold) void submitBtc(p.planId);
  return { txid: r.txid };
}

// ---------------------------------------------------------------------------
// 广播与状态
// ---------------------------------------------------------------------------

export async function submitBtc(planId: string): Promise<void> {
  const ctx = walletContext();
  const e = await get<Execution>(STORES.executions, planId);
  if (!e || e.chain !== 'btc' || e.hold || e.sealedHold || !['signed', 'unknown'].includes(e.status)) return;
  const cfg = await btcConfig();
  if (`btc:${cfg.network}` !== e.networkId) return;
  try {
    ctx.check();
    const txid = await esplora<string>(cfg, '/tx', { method: 'POST', body: e.raw.slice(2), headers: { 'content-type': 'text/plain' } });
    if (String(txid).trim() !== e.txHash) await audit('executor', 'btcTxidMismatch', `${planId} ${String(txid).slice(0, 70)}`);
    await save(e, { status: 'submitted', attempts: e.attempts + 1, lastError: undefined });
    clearBtcOverviewCache();
    followBtc(planId, 0, ctx);
  } catch (err) {
    const msg = String((err as Error).message);
    // 已在内存池或已上链：查状态确认
    if (/already|txn-mempool-conflict|known/i.test(msg)) {
      await save(e, { status: 'submitted', attempts: e.attempts + 1, lastError: msg.slice(0, 200) });
      await pollBtc(e, ctx);
    } else await save(e, { status: 'unknown', attempts: e.attempts + 1, lastError: msg.slice(0, 200) });
  }
}

const CONFIRMATIONS = 3;

export async function pollBtc(e: Execution, ctx: WalletContext = walletContext()): Promise<void> {
  ctx.check();
  const cfg = await btcConfig();
  if (`btc:${cfg.network}` !== e.networkId) return;
  let st: { confirmed: boolean; block_height?: number };
  try {
    st = await esplora(cfg, `/tx/${e.txHash}/status`);
  } catch (err) {
    if (/HTTP_404/.test(String((err as Error).message))) {
      // 节点不认识：重播同一份已签字节
      if (e.status === 'submitted' || e.status === 'unknown') await save(e, { status: 'unknown' }).then(() => submitBtc(e.planId));
    }
    return;
  }
  ctx.check();
  if (!st.confirmed) return;
  const tip = Number(await esplora<string | number>(cfg, '/blocks/tip/height'));
  const conf = tip - (st.block_height ?? tip) + 1;
  const status = conf >= CONFIRMATIONS ? 'finalized' : 'included';
  const patch: Partial<Execution> = { status, blockNumber: st.block_height };
  if (!e.report) {
    const amount = BigInt(e.btcAmount ?? '0');
    const fee = BigInt(e.btcFee ?? '0');
    // 交易后余额来自索引服务（含未确认），交易前 = 交易后 + 付款 + 手续费
    const account = Number(e.from.split(':')[2] ?? 0);
    ctx.check();
    const after = BigInt((await btcOverview(account, cfg, { fresh: true }, ctx).catch(() => null))?.balance ?? '0');
    patch.report = {
      planId: e.planId,
      txHash: e.txHash,
      status,
      networkId: e.networkId,
      feeWei: fee.toString(),
      feeDecimals: SATS,
      nativeSymbol: 'BTC',
      balanceChanges: [{ asset: 'native', symbol: 'BTC', decimals: SATS, before: (after + amount + fee).toString(), after: after.toString(), delta: (-(amount + fee)).toString() }],
      allowanceChanges: [],
      generatedAt: Date.now(),
    };
  } else patch.report = { ...e.report, status };
  if (patch.report && !e.report) patch.report = await maybeNarrate(patch.report, ctx);
  if (status !== e.status || !e.report) await save(e, patch);
}

const following = new Set<string>();
function followBtc(planId: string, n: number, ctx: WalletContext) {
  if (n === 0) {
    if (following.has(planId)) return;
    following.add(planId);
  }
  if (n >= 60) return void following.delete(planId);
  setTimeout(async () => {
    if (ctx.signal.aborted) return void following.delete(planId);
    const e = await get<Execution>(STORES.executions, planId);
    if (!e || e.status === 'finalized') return void following.delete(planId);
    await pollBtc(e, ctx).catch(() => {});
    followBtc(planId, n + 1, ctx);
  }, 3000);
}

export async function pollBtcExecutions(): Promise<void> {
  const ctx = walletContext();
  for (const e of await getAll<Execution>(STORES.executions)) {
    if (e.chain !== 'btc') continue;
    if (e.status === 'signed') await submitBtc(e.planId);
    else if (['submitted', 'unknown', 'included'].includes(e.status)) await pollBtc(e, ctx).catch(() => {});
  }
}
