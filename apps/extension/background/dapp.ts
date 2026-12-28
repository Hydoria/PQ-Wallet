import { walletEpoch, checkWallet, walletSignal } from '../lib/wallet-epoch';
// DApp 接入（架构 §10.8，ADR-009 首发：EIP-1193、EIP-6963、EIP-155、EIP-712）。
// - 来源取浏览器给出的 sender.origin（TM-01）；只接受顶层框架（TM-06）；
// - 连接（读取地址）与签名分别授权；DApp 只能提议，批准只在可信确认窗口；
// - 只读 RPC 方法按白名单代理。
import { isEvmAddress, sameAddress } from '../lib/address-safety';
import { STORES, audit, get, getAll, openDb } from '../lib/db';
import { isHex, quantity, toQuantity, type Hex } from '../lib/hex';
import type { Caller } from '../lib/messages';
import * as rpc from '../lib/rpc';
import type { DappConnection, Plan } from '../lib/types';
import { cancelWaiter, proposeMessage, proposeTx } from './plans';
import * as safe from './safe';
import { dappNetworkInfo, proposeDappIntent } from './hydoria';
import { accounts, allNetworks, getNetwork, getSettings } from './settings';
import { tr } from '@/lib/i18n';

export class ProviderError extends Error {
  constructor(public code: number, message: string) {
    super(message);
  }
}

const READ_METHODS = new Set([
  'eth_blockNumber', 'eth_call', 'eth_estimateGas', 'eth_getBalance', 'eth_getCode', 'eth_getTransactionCount',
  'eth_getTransactionReceipt', 'eth_getTransactionByHash', 'eth_getBlockByNumber', 'eth_getBlockByHash', 'eth_gasPrice',
  'eth_maxPriorityFeePerGas', 'eth_feeHistory', 'eth_getLogs', 'eth_getStorageAt',
]);

// 待用户批准的连接请求
interface ConnectRequest {
  born: number;
  id: string;
  origin: string;
  resolve: (accounts: string[]) => void;
  reject: (e: Error) => void;
  windowId?: number;
}
const connectRequests = new Map<string, ConnectRequest>();
const MAX_CONNECT_PENDING = 1;

export async function connection(origin: string): Promise<DappConnection | undefined> {
  return get<DappConnection>(STORES.connections, origin);
}

export async function connections(): Promise<DappConnection[]> {
  return getAll<DappConnection>(STORES.connections);
}

// 记录每个来源最近发起请求的标签页（不申请 tabs 权限，避免读取所有标签页网址）
const originTabs = new Map<string, Set<number>>();

async function emit(origin: string, event: 'accountsChanged' | 'chainChanged', data: unknown) {
  for (const id of originTabs.get(origin) ?? []) {
    chrome.tabs.sendMessage(id, { type: 'pqw-event', event, data }).catch(() => originTabs.get(origin)?.delete(id));
  }
}

// 授权变更与批准共用锁；读取旧连接后做异步准备的调用必须再次比对授权版本。
async function changeGrant(origin: string, born: number, previous?: DappConnection, next?: DappConnection, request?: ConnectRequest) {
  await navigator.locks.request('wallet-initialization', async () => {
    const db = await openDb();
    checkWallet(born);
    if (request && connectRequests.get(request.id) !== request) throw new Error('UNKNOWN_REQUEST');
    if (request) connectRequests.delete(request.id);
    const cancelled: string[] = [];
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORES.connections, STORES.plans], 'readwrite', { durability: 'strict' });
      const connections = tx.objectStore(STORES.connections);
      const read = connections.get(origin);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new ProviderError(4100, 'Connection changed.'));
      read.onsuccess = () => {
        const current: DappConnection | undefined = read.result;
        if (previous && (!current || previous.grantId !== current.grantId || previous.connectedAt !== current.connectedAt)) {
          return tx.abort();
        }
        if (next) {
          next.grantId = crypto.randomUUID();
          connections.put(next);
        } else {
          connections.delete(origin);
        }
        const rows = tx.objectStore(STORES.plans).openCursor();
        rows.onsuccess = () => {
          const cursor = rows.result;
          if (!cursor) return;
          const p: Plan = cursor.value;
          if (p.status === 'awaiting' && p.requestedBy.kind === 'dapp' && p.requestedBy.origin === origin) {
            cursor.update({ ...p, status: 'rejected', endReason: 'CONNECTION_CHANGED', endedAt: Date.now() });
            cancelled.push(p.planId);
          }
          cursor.continue();
        };
      };
    });
    for (const id of cancelled) cancelWaiter(id);
    if (request && next) request.resolve(next.accounts);
  });
}

export async function revokeConnection(origin: unknown): Promise<void> {
  if (typeof origin !== 'string') return;
  for (const request of connectRequests.values()) {
    if (request.origin !== origin) continue;
    connectRequests.delete(request.id);
    request.reject(new ProviderError(4100, 'Connection revoked.'));
  }
  await changeGrant(origin, walletEpoch(), undefined);
  await audit('wallet-ui', 'revokeConnection', origin);
  await emit(origin, 'accountsChanged', []);
}

/** 在钱包页把已连接网站换成另一个账户或保险箱地址（用户在可信钱包页操作），并通知网站 accountsChanged。 */
export async function switchConnection(origin: unknown, accountIndex: unknown, vault?: unknown): Promise<DappConnection> {
  const born = walletEpoch();
  if (typeof origin !== 'string') throw new Error('UNKNOWN_CONNECTION');
  const c = await connection(origin);
  if (!c) throw new Error('UNKNOWN_CONNECTION');
  let address: string;
  if (typeof vault === 'string' && vault) {
    const net = await getNetwork(c.networkId);
    address = (await safe.findVault(vault, net?.chainId)).address;
  } else {
    const acc = (await accounts()).find((a) => a.index === accountIndex);
    if (!acc) throw new Error('UNKNOWN_ACCOUNT');
    address = acc.address;
  }
  const next: DappConnection = { ...c, accounts: [address] };
  await changeGrant(origin, born, c, next);
  await audit('wallet-ui', 'switchConnection', `${origin} ${address}`);
  await emit(origin, 'accountsChanged', next.accounts);
  return next;
}

/** 确认窗口查询连接请求。 */
export function getConnectRequest(id: unknown) {
  const r = typeof id === 'string' ? connectRequests.get(id) : undefined;
  if (!r) throw new Error('UNKNOWN_REQUEST');
  return { id: r.id, origin: r.origin };
}

export async function answerConnect(id: unknown, approve: boolean, accountIndex: unknown, vault?: unknown): Promise<void> {
  const r = typeof id === 'string' ? connectRequests.get(id) : undefined;
  if (!r) throw new Error('UNKNOWN_REQUEST');
  checkWallet(r.born);
  if (!approve) {
    connectRequests.delete(r.id);
    r.reject(new ProviderError(4001, 'User rejected the request.'));
    await audit(`dapp:${r.origin}`, 'connectRejected', '');
    return;
  }
  try {
    const s = await getSettings();
    let address: string;
    if (typeof vault === 'string' && vault) {
      // 向网站暴露抗量子保险箱地址（ADR-006 修订 2）：交易转为保险箱提案
      const net = await getNetwork(s.networkId);
      address = (await safe.findVault(vault, net?.chainId)).address;
    } else {
      const acc = (await accounts()).find((a) => a.index === accountIndex);
      if (!acc) throw new Error('UNKNOWN_ACCOUNT');
      address = acc.address;
    }
    const c: DappConnection = { origin: r.origin, accounts: [address], networkId: s.networkId, connectedAt: Date.now() };
    await changeGrant(r.origin, r.born, undefined, c, r);
    await audit(`dapp:${r.origin}`, 'connect', address);
  } catch (error) {
    connectRequests.delete(r.id);
    r.reject(new ProviderError(4900, 'Disconnected'));
    throw error;
  }
}

export function onConnectWindowRemoved(windowId: number) {
  for (const r of connectRequests.values()) {
    if (r.windowId === windowId) {
      connectRequests.delete(r.id);
      r.reject(new ProviderError(4001, 'User rejected the request.'));
    }
  }
}

async function requestConnect(origin: string): Promise<string[]> {
  const born = walletEpoch();
  if ([...connectRequests.values()].filter((r) => r.origin === origin).length >= MAX_CONNECT_PENDING) {
    throw new ProviderError(-32002, 'Request already pending.');
  }
  const id = crypto.randomUUID();
  const signal = walletSignal(born);
  const p = new Promise<string[]>((resolve, reject) => connectRequests.set(id, { id, origin, resolve, reject, born }));
  const cancel = () => {
    const request = connectRequests.get(id);
    connectRequests.delete(id);
    request?.reject(new ProviderError(4900, 'Wallet changed.'));
  };
  signal.addEventListener('abort', cancel, { once: true });
  const cleanup = () => signal.removeEventListener('abort', cancel);
  void p.then(cleanup, cleanup);
  try {
    const w = await chrome.windows.create({ url: chrome.runtime.getURL(`/confirm.html?connect=${id}`), type: 'popup', width: 460, height: 620, focused: true });
    const r = connectRequests.get(id);
    if (r && w?.id !== undefined) r.windowId = w.id;
  } catch (error) {
    cancel();
    throw error;
  }
  return p;
}

function accountIndexOf(addr: string, list: { index: number; address: string }[]): number {
  const a = list.find((x) => sameAddress(x.address, addr));
  if (!a) throw new ProviderError(4100, 'The requested account has not been authorized.');
  return a.index;
}

function asBigint(v: unknown, field: string): bigint {
  if (v === undefined || v === null) return 0n;
  try {
    return quantity(v);
  } catch {
    throw new ProviderError(-32602, `Invalid ${field}`);
  }
}

/** EIP-1193 request 处理。 */
export async function handleDapp(caller: Caller, method: unknown, params: unknown): Promise<unknown> {
  const born = walletEpoch();
  if (!caller.topFrame) throw new ProviderError(4100, 'Requests from iframes are not allowed.'); // TM-06
  if (typeof method !== 'string' || method.length > 64) throw new ProviderError(-32602, 'Invalid method');
  const origin = caller.origin;
  if (caller.tabId !== undefined) {
    const set = originTabs.get(origin) ?? new Set<number>();
    set.add(caller.tabId);
    originTabs.set(origin, set);
  }
  const args = Array.isArray(params) ? params : [];
  const conn = await connection(origin);
  const net = (conn && (await getNetwork(conn.networkId))) || (await getNetwork((await getSettings()).networkId));
  if (!net) throw new ProviderError(4900, 'Disconnected');

  checkWallet(born);
  switch (method) {
    case 'eth_chainId':
      return toQuantity(net.chainId);
    case 'net_version':
      return String(net.chainId);
    case 'eth_accounts':
      return conn?.accounts ?? [];
    case 'eth_requestAccounts':
      if (conn) return conn.accounts;
      return requestConnect(origin);
    case 'wallet_requestPermissions':
      if (!conn) await requestConnect(origin);
      return [{ parentCapability: 'eth_accounts' }];
    case 'wallet_getPermissions':
      return conn ? [{ parentCapability: 'eth_accounts' }] : [];
    case 'wallet_revokePermissions':
      await revokeConnection(origin);
      return null;
    case 'wallet_switchEthereumChain': {
      const want = asBigint((args[0] as any)?.chainId, 'chainId');
      const target = (await allNetworks()).find((n) => BigInt(n.chainId) === want);
      if (!target) throw new ProviderError(4902, 'Unrecognized chain ID. Add it in the wallet settings first.');
      if (conn) {
        if (target.id === conn.networkId) return null;
        await changeGrant(origin, born, conn, { ...conn, networkId: target.id });
        await emit(origin, 'chainChanged', toQuantity(target.chainId));
      }
      return null;
    }
    case 'wallet_addEthereumChain':
      throw new ProviderError(4200, 'Adding networks from DApps is not supported; add it in the wallet settings.');
    case 'eth_sign':
      throw new ProviderError(4200, 'eth_sign is disabled (blind signing).');
    case 'eth_sendTransaction': {
      if (!conn) throw new ProviderError(4100, 'Unauthorized');
      const tx = (args[0] ?? {}) as Record<string, unknown>;
      if (typeof tx.from !== 'string' || !isEvmAddress(tx.from)) throw new ProviderError(-32602, 'Invalid from');
      if (!conn.accounts.some((a) => sameAddress(a, tx.from as string))) throw new ProviderError(4100, 'Unauthorized account');
      const to = tx.to === undefined || tx.to === null ? null : String(tx.to);
      if (to !== null && !isEvmAddress(to)) throw new ProviderError(-32602, 'Invalid to');
      const data = (tx.data ?? tx.input ?? '0x') as string;
      if (!isHex(data)) throw new ProviderError(-32602, 'Invalid data');
      if (tx.chainId !== undefined && asBigint(tx.chainId, 'chainId') !== BigInt(net.chainId)) throw new ProviderError(-32602, 'chainId mismatch');
      const vault = (await safe.vaults()).find((x) => sameAddress(x.address, tx.from as string) && x.chainId === net.chainId);
      if (vault) {
        // 保险箱：生成 Safe 提案并请本机成员签名；凑齐签名后在钱包中执行，无法立即返回交易哈希
        if (to === null) throw new ProviderError(4200, 'Contract creation from the PQ vault is not supported.');
        try {
          checkWallet(born);
          const { done } = await safe.propose({ vault: vault.address, to, value: asBigint(tx.value, 'value').toString(), data, note: tr('来自网站 {origin}', { origin }) }, { kind: 'dapp', origin, grantId: conn.grantId, connectedAt: conn.connectedAt });
          await done;
        } catch (e) {
          throw toProviderError(e);
        }
        throw new ProviderError(4001, 'Queued in the PQ vault: collect co-signatures and execute it in the wallet.');
      }
      const idx = accountIndexOf(tx.from, await accounts());
      try {
        checkWallet(born);
        const { done } = await proposeTx({
          networkId: net.id,
          accountIndex: idx,
          to,
          value: asBigint(tx.value, 'value'),
          data: data as Hex,
          gasHint: tx.gas !== undefined ? asBigint(tx.gas, 'gas') : undefined,
          source: { kind: 'dapp', origin, grantId: conn.grantId, connectedAt: conn.connectedAt },
        });
        return await done;
      } catch (e) {
        throw toProviderError(e);
      }
    }
    case 'personal_sign': {
      if (!conn) throw new ProviderError(4100, 'Unauthorized');
      await rejectVaultSigning(args[1], net.chainId);
      const [data, addr] = args as [unknown, unknown];
      if (typeof addr !== 'string' || !conn.accounts.some((a) => sameAddress(a, addr))) throw new ProviderError(4100, 'Unauthorized account');
      if (typeof data !== 'string' || !isHex(data)) throw new ProviderError(-32602, 'Invalid message');
      try {
        const accountIndex = accountIndexOf(addr, await accounts());
        checkWallet(born);
        const { done } = await proposeMessage({ networkId: net.id, accountIndex, messageKind: 'personal', payload: data, source: { kind: 'dapp', origin, grantId: conn.grantId, connectedAt: conn.connectedAt } });
        return await done;
      } catch (e) {
        throw toProviderError(e);
      }
    }
    case 'eth_signTypedData_v4': {
      if (!conn) throw new ProviderError(4100, 'Unauthorized');
      const [addr, td] = args as [unknown, unknown];
      await rejectVaultSigning(addr, net.chainId);
      if (typeof addr !== 'string' || !conn.accounts.some((a) => sameAddress(a, addr))) throw new ProviderError(4100, 'Unauthorized account');
      const json = typeof td === 'string' ? td : JSON.stringify(td);
      if (!json || json.length > 64 * 1024) throw new ProviderError(-32602, 'Invalid typed data');
      try {
        const accountIndex = accountIndexOf(addr, await accounts());
        checkWallet(born);
        const { done } = await proposeMessage({ networkId: net.id, accountIndex, messageKind: 'typedDataV4', payload: json, source: { kind: 'dapp', origin, grantId: conn.grantId, connectedAt: conn.connectedAt } });
        return await done;
      } catch (e) {
        throw toProviderError(e);
      }
    }
    // Hydoria 原生意图：网站交来 NUI6，钱包解码显示完整内容后签名（不盲签哈希）
    case 'hydoria_getNetwork':
      if (!conn) throw new ProviderError(4100, 'Unauthorized');
      return dappNetworkInfo();
    case 'hydoria_signNativeIntent':
    case 'hydoria_sendNativeIntent': {
      if (!conn) throw new ProviderError(4100, 'Unauthorized');
      const a0 = args[0] as unknown;
      const canonicalIntent = typeof a0 === 'string' ? a0 : (a0 as { canonicalIntent?: unknown } | undefined)?.canonicalIntent;
      try {
        checkWallet(born);
        const { done } = await proposeDappIntent({ canonicalIntent, allowed: conn.accounts, origin, grantId: conn.grantId, connectedAt: conn.connectedAt, mode: method === 'hydoria_signNativeIntent' ? 'sign' : 'submit' });
        const r = await done;
        return method === 'hydoria_signNativeIntent' ? JSON.parse(r) : { actionId: r };
      } catch (e) {
        const m = String((e as Error)?.message ?? e);
        if (m === 'UNAUTHORIZED_ACCOUNT') throw new ProviderError(4100, 'Unauthorized account');
        if (m === 'HYDORIA_UNSUPPORTED_INTENT') throw new ProviderError(4200, 'This Native intent is not supported by the wallet yet (supported: HYDO ledger transfer, HYDO domain transfer).');
        if (m === 'HYDORIA_UNKNOWN_NETWORK') throw new ProviderError(4901, 'The intent is for a Hydoria network the wallet has not added.');
        throw toProviderError(e);
      }
    }
    default:
      if (READ_METHODS.has(method)) {
        try {
          return await rpc.rpcAny(net, method, args.slice(0, 4));
        } catch (e) {
          throw new ProviderError(-32603, String((e as Error).message).slice(0, 200));
        }
      }
      throw new ProviderError(4200, `Unsupported method: ${method.slice(0, 40)}`);
  }
}

/** 保险箱不支持消息签名（没有 fallback handler，链上 ERC-1271 也是关的；ADR-006 决策 5）。 */
async function rejectVaultSigning(addr: unknown, chainId: number) {
  if (typeof addr !== 'string') return;
  if ((await safe.vaults()).some((x) => sameAddress(x.address, addr) && x.chainId === chainId)) {
    throw new ProviderError(4200, 'Message signing is not supported for the PQ vault.');
  }
}

function toProviderError(e: unknown): ProviderError {
  if (e instanceof ProviderError) return e;
  const m = String((e as Error)?.message ?? e);
  if (m === 'USER_REJECTED' || m === 'WINDOW_CLOSED') return new ProviderError(4001, 'User rejected the request.');
  if (m === 'BROADCAST_BLOCKED') return new ProviderError(-32003, 'Transaction was not broadcast.');
  if (m.startsWith('BROADCAST_UNKNOWN:')) return new ProviderError(-32000,
    'Broadcast result unknown. Do not resubmit. Check wallet activity for ' + m.slice('BROADCAST_UNKNOWN:'.length));
  if (m === 'TOO_MANY_PENDING') return new ProviderError(-32002, 'Too many pending requests.');
  return new ProviderError(-32603, m.slice(0, 200));
}
