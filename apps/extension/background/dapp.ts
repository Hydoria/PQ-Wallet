import { walletEpoch, checkWallet, walletSignal } from '../lib/wallet-epoch';
// DApp 接入（架构 §10.8，ADR-009 首发：EIP-1193、EIP-6963、EIP-155、EIP-712）。
// - 来源取浏览器给出的 sender.origin（TM-01）；只接受顶层框架（TM-06）；
// - 连接（读取地址）与签名分别授权；DApp 只能提议，批准只在可信确认窗口；
// - 只读 RPC 方法按白名单代理。
import { isEvmAddress, sameAddress } from '../lib/address-safety';
import { DAPP_CHANGED, type DappState } from '../lib/dapp-channel';
import { STORES, audit, get, getAll, openDb } from '../lib/db';
import { isHex, quantity, toQuantity, utf8ToHex, type Hex } from '../lib/hex';
import type { Caller } from '../lib/messages';
import { DEFAULT_NETWORK_ID } from '../lib/networks';
import * as rpc from '../lib/rpc';
import { parseSiteNetwork, type SiteNetwork } from '../lib/site-network';
import type { DappConnection, Network, Plan, Token } from '../lib/types';
import { addNetwork, addToken, removeNetwork as dropNetwork } from './assets';
import { cancelWaiter, proposeMessage, proposeTx } from './plans';
import * as safe from './safe';
import { dappNetworkInfo, proposeDappIntent } from './hydoria';
import { accounts, allNetworks, getNetwork, getSettings, setSettings, tokens } from './settings';
import { readTokenMeta } from './token-meta';
import { tr } from '@/lib/i18n';

export class ProviderError extends Error {
  constructor(public code: number, message: string, public data?: unknown) {
    super(message);
  }
}

/** 保险箱提案已建立、等待联签（JSON-RPC 自定义错误区间）。 */
export const VAULT_QUEUED = -32050;

const READ_METHODS = new Set([
  'eth_blockNumber', 'eth_call', 'eth_estimateGas', 'eth_getBalance', 'eth_getCode', 'eth_getTransactionCount',
  'eth_getTransactionReceipt', 'eth_getTransactionByHash', 'eth_getBlockByNumber', 'eth_getBlockByHash', 'eth_gasPrice',
  'eth_maxPriorityFeePerGas', 'eth_feeHistory', 'eth_getLogs', 'eth_getStorageAt', 'eth_getProof', 'eth_createAccessList',
  'eth_blobBaseFee', 'eth_getBlockReceipts', 'eth_getBlockTransactionCountByNumber', 'eth_getBlockTransactionCountByHash',
  'eth_getTransactionByBlockNumberAndIndex', 'eth_getTransactionByBlockHashAndIndex', 'eth_syncing',
]);

// 待用户批准的网站请求：连接、添加网络、添加代币
type SiteRequestDetail =
  | { kind: 'connect'; networkId: string; current?: string }
  | { kind: 'addNetwork'; network: SiteNetwork; switches: boolean }
  | { kind: 'watchAsset'; networkId: string; token: { address: string; symbol: string; decimals: number } };
interface SiteRequest {
  born: number;
  id: string;
  origin: string;
  detail: SiteRequestDetail;
  previous?: DappConnection;
  resolve: (v: any) => void;
  reject: (e: Error) => void;
  windowId?: number;
}
const connectRequests = new Map<string, SiteRequest>();
const MAX_CONNECT_PENDING = 1;

// 连续拒绝后暂停该网站弹窗（TM-04）：防止拒绝后立刻再弹，逼用户点同意
const REJECT_LIMIT = 3;
const REJECT_WINDOW_MS = 60_000;
const rejections = new Map<string, number[]>();
const POPUP_METHODS = new Set([
  'eth_requestAccounts', 'wallet_requestPermissions', 'wallet_addEthereumChain', 'wallet_watchAsset', 'eth_sendTransaction',
  'personal_sign', 'eth_signTypedData_v4', 'hydoria_signNativeIntent', 'hydoria_sendNativeIntent',
]);
const recentRejections = (origin: string) => (rejections.get(origin) ?? []).filter((t) => Date.now() - t < REJECT_WINDOW_MS);

function checkRejections(origin: string) {
  const recent = recentRejections(origin);
  if (recent.length < REJECT_LIMIT) return;
  const wait = Math.ceil((recent[0]! + REJECT_WINDOW_MS - Date.now()) / 1000);
  throw new ProviderError(-32005, `Too many rejected requests. Try again in ${wait} seconds.`);
}

export async function connection(origin: string): Promise<DappConnection | undefined> {
  return get<DappConnection>(STORES.connections, origin);
}

export async function connections(): Promise<DappConnection[]> {
  return getAll<DappConnection>(STORES.connections);
}

/**
 * 告诉各标签页“有变化”。只发信号，不带地址、网络或网站名；内容脚本再以自己的来源查询 dappState。
 * 不记录标签页与网站的对应关系：标签页会跳转，后台会重启，记录会过时并把地址发给别的网站。
 */
export async function notifySites(): Promise<void> {
  try {
    for (const t of await chrome.tabs.query({})) {
      if (t.id !== undefined) void chrome.tabs.sendMessage(t.id, { type: DAPP_CHANGED }, { frameId: 0 }).catch(() => {});
    }
  } catch {
    // 通知失败不影响已完成的变更；页面重新可见时会再查一次
  }
}

/** 网站当前能看到的账户和网络。 */
export async function dappState(caller: Caller): Promise<DappState> {
  if (!caller.topFrame) throw new ProviderError(4100, 'Requests from iframes are not allowed.');
  const conn = await connection(caller.origin);
  const net = await siteNetwork(conn);
  return { accounts: conn?.accounts ?? [], chainId: toQuantity(net.chainId) };
}

async function siteNetwork(conn?: DappConnection): Promise<Network> {
  const net = (conn && (await getNetwork(conn.networkId))) || (await getNetwork((await getSettings()).networkId)) || (await getNetwork(DEFAULT_NETWORK_ID));
  if (!net) throw new ProviderError(4900, 'Disconnected');
  return net;
}

// 授权变更与批准共用锁；读取旧连接后做异步准备的调用必须再次比对授权版本。
async function changeGrant(origin: string, born: number, previous?: DappConnection, next?: DappConnection, request?: SiteRequest) {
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
        if (previous ? !current || previous.grantId !== current.grantId || previous.connectedAt !== current.connectedAt
          : request && current) {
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
    // 网站授权已从别处更新，旧的重新授权窗口随之失效。
    for (const pending of connectRequests.values()) {
      if (pending.origin !== origin || pending.detail.kind !== 'connect') continue;
      connectRequests.delete(pending.id);
      pending.reject(new ProviderError(4100, 'Connection changed.'));
    }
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
  await notifySites();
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
  await notifySites();
  return next;
}

/** 已连接账户是保险箱时，只能用它所在的网络。 */
async function checkVaultNetwork(c: DappConnection, net: Network) {
  const mine = (await safe.vaults()).filter((v) => sameAddress(v.address, c.accounts[0] ?? ''));
  if (mine.length && !mine.some((v) => v.chainId === net.chainId)) throw new Error('VAULT_OTHER_NETWORK');
}

/** 在钱包页给单个网站换网络。 */
export async function switchConnectionNetwork(origin: unknown, networkId: unknown): Promise<DappConnection> {
  const born = walletEpoch();
  const c = typeof origin === 'string' ? await connection(origin) : undefined;
  if (!c) throw new Error('UNKNOWN_CONNECTION');
  const net = typeof networkId === 'string' ? await getNetwork(networkId) : undefined;
  if (!net) throw new Error('UNKNOWN_NETWORK');
  await checkVaultNetwork(c, net);
  const next: DappConnection = { ...c, networkId: net.id };
  await changeGrant(c.origin, born, c, next);
  await audit('wallet-ui', 'switchConnection', `${c.origin} ${net.id}`);
  await notifySites();
  return next;
}

/** 删除网络，并把正在用它的钱包和网站明确换到仍存在的网络（旧的待确认请求随之作废）。 */
export async function removeNetwork(id: unknown): Promise<void> {
  await dropNetwork(id);
  if (typeof id !== 'string' || (await getNetwork(id))) return; // 内置网络只是恢复默认 RPC
  // 首次连接还没有授权记录，不能只靠下面的 changeGrant 结束请求。
  for (const request of connectRequests.values()) {
    if (request.detail.kind === 'addNetwork' || request.detail.networkId !== id) continue;
    connectRequests.delete(request.id);
    request.reject(new ProviderError(4901, 'Network removed.'));
  }
  if ((await getSettings()).networkId === id) await setSettings({ networkId: DEFAULT_NETWORK_ID });
  const { networkId } = await getSettings();
  for (const c of await connections()) {
    if (c.networkId === id) await changeGrant(c.origin, walletEpoch(), c, { ...c, networkId });
  }
  await notifySites();
}

/** 确认窗口查询网站请求。 */
export function getConnectRequest(id: unknown) {
  const r = typeof id === 'string' ? connectRequests.get(id) : undefined;
  if (!r) throw new Error('UNKNOWN_REQUEST');
  return { id: r.id, origin: r.origin, ...r.detail };
}

export async function answerConnect(id: unknown, approve: boolean, accountIndex: unknown, vault?: unknown, hydoriaDomain: string | null = null): Promise<void> {
  const r = typeof id === 'string' ? connectRequests.get(id) : undefined;
  if (!r) throw new Error('UNKNOWN_REQUEST');
  checkWallet(r.born);
  if (!approve) {
    connectRequests.delete(r.id);
    r.reject(new ProviderError(4001, 'User rejected the request.'));
    await audit(`dapp:${r.origin}`, r.detail.kind === 'connect' ? 'connectRejected' : 'reject', '');
    return;
  }
  if (r.detail.kind === 'addNetwork') return approveNetwork(r, r.detail);
  if (r.detail.kind === 'watchAsset') return approveToken(r, r.detail);
  try {
    const net = await getNetwork(r.detail.networkId);
    if (!net) throw new Error('UNKNOWN_NETWORK');
    let address: string;
    if (typeof vault === 'string' && vault) {
      // 向网站暴露抗量子保险箱地址（ADR-006 修订 2）：交易转为保险箱提案
      address = (await safe.findVault(vault, net.chainId)).address;
    } else {
      const acc = (await accounts()).find((a) => a.index === accountIndex);
      if (!acc) throw new Error('UNKNOWN_ACCOUNT');
      address = acc.address;
    }
    const c: DappConnection = { origin: r.origin, accounts: [address], networkId: net.id, connectedAt: Date.now() };
    if (((await dappNetworkInfo())?.chainDomain ?? null) !== hydoriaDomain) throw new Error('HYDORIA_NETWORK_CHANGED');
    await changeGrant(r.origin, r.born, r.previous, c, r);
    await audit(`dapp:${r.origin}`, 'connect', address);
  } catch (error) {
    if ((error as Error).message === 'HYDORIA_NETWORK_CHANGED') throw error;
    connectRequests.delete(r.id);
    r.reject(new ProviderError(4900, 'Disconnected'));
    throw error;
  }
  await notifySites();
}

/** 实测链 ID 等检查失败时保留请求，用户可以重试或拒绝。 */
async function approveNetwork(r: SiteRequest, d: Extract<SiteRequestDetail, { kind: 'addNetwork' }>) {
  let net = (await allNetworks()).find((n) => n.chainId === d.network.chainId);
  // 等待期间用户自己加了同一条链：不用网站给的 RPC 覆盖
  net ??= await addNetwork(d.network);
  await audit(`dapp:${r.origin}`, 'addNetwork', net.id);
  checkWallet(r.born);
  if (connectRequests.get(r.id) !== r) throw new Error('UNKNOWN_REQUEST');
  const conn = await connection(r.origin);
  if (conn && d.switches) {
    await checkVaultNetwork(conn, net);
    await changeGrant(r.origin, r.born, conn, { ...conn, networkId: net.id });
  }
  connectRequests.delete(r.id);
  r.resolve(null);
  await notifySites();
}

async function approveToken(r: SiteRequest, d: Extract<SiteRequestDetail, { kind: 'watchAsset' }>) {
  let t: Token | undefined;
  try {
    t = await addToken(d.token.address, d.networkId);
  } catch (e) {
    if ((e as Error).message !== 'TOKEN_EXISTS') throw e;
  }
  await audit(`dapp:${r.origin}`, 'addToken', `${d.networkId} ${t?.address ?? d.token.address}`);
  connectRequests.delete(r.id);
  r.resolve(true);
}

export function onConnectWindowRemoved(windowId: number) {
  for (const r of connectRequests.values()) {
    if (r.windowId === windowId) {
      connectRequests.delete(r.id);
      r.reject(new ProviderError(4001, 'User rejected the request.'));
    }
  }
}

async function ask<T>(origin: string, detail: SiteRequestDetail, previous?: DappConnection): Promise<T> {
  const born = walletEpoch();
  if ([...connectRequests.values()].filter((r) => r.origin === origin).length >= MAX_CONNECT_PENDING) {
    throw new ProviderError(-32002, 'Request already pending.');
  }
  const id = crypto.randomUUID();
  const signal = walletSignal(born);
  const p = new Promise<T>((resolve, reject) => connectRequests.set(id, { id, origin, detail, previous, resolve, reject, born }));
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

const requestConnect = (origin: string, net: Network, conn?: DappConnection) =>
  ask<string[]>(origin, { kind: 'connect', networkId: net.id, current: conn?.accounts[0] }, conn);

/** EIP-2255 权限：带上已授权的账户。 */
const permissions = (origin: string, list: string[]) => [
  { invoker: origin, parentCapability: 'eth_accounts', caveats: [{ type: 'restrictReturnedAccounts', value: list }] },
];

/** 把已连接的网站换到目标网络。每个网站的网络各自独立，不影响钱包和其他网站。 */
async function moveSite(origin: string, born: number, conn: DappConnection | undefined, target: Network, current: Network) {
  if (target.id === current.id) return null;
  if (!conn) throw new ProviderError(4100, 'Connect the site first (eth_requestAccounts), then switch the network.');
  try {
    await checkVaultNetwork(conn, target);
  } catch {
    throw new ProviderError(4200, 'The connected PQ vault does not exist on this network.');
  }
  await changeGrant(origin, born, conn, { ...conn, networkId: target.id });
  await notifySites();
  return null;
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
  if (typeof method !== 'string' || !POPUP_METHODS.has(method)) return handleRequest(caller, method, params);
  // 已连接的网站取账户不弹窗，不受限制
  if (method !== 'eth_requestAccounts' || !(await connection(caller.origin))) checkRejections(caller.origin);
  try {
    // 成功不清零：不弹窗也能成功的请求（如切到已有网络）不能用来绕过限制
    return await handleRequest(caller, method, params);
  } catch (e) {
    if (e instanceof ProviderError && e.code === 4001) rejections.set(caller.origin, [...recentRejections(caller.origin), Date.now()]);
    throw e;
  }
}

async function handleRequest(caller: Caller, method: unknown, params: unknown): Promise<unknown> {
  const born = walletEpoch();
  if (!caller.topFrame) throw new ProviderError(4100, 'Requests from iframes are not allowed.'); // TM-06
  if (typeof method !== 'string' || method.length > 64) throw new ProviderError(-32602, 'Invalid method');
  const origin = caller.origin;
  const args: unknown[] = Array.isArray(params) ? params : params && typeof params === 'object' ? [params] : [];
  const conn = await connection(origin);
  const net = await siteNetwork(conn);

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
      return requestConnect(origin, net);
    case 'eth_coinbase':
      return conn?.accounts[0] ?? null;
    case 'web3_clientVersion':
      return `PQWallet/${chrome.runtime.getManifest().version}`;
    // 已连接时也弹窗：网站用它让用户重新选择账户；拒绝则保留原授权
    case 'wallet_requestPermissions':
      if (!args[0] || typeof args[0] !== 'object' || !('eth_accounts' in args[0])) throw new ProviderError(-32602, 'Only the eth_accounts permission is supported.');
      return permissions(origin, await requestConnect(origin, net, conn));
    case 'wallet_getPermissions':
      return conn ? permissions(origin, conn.accounts) : [];
    case 'wallet_revokePermissions':
      await revokeConnection(origin);
      return null;
    case 'wallet_switchEthereumChain': {
      const want = asBigint((args[0] as any)?.chainId, 'chainId');
      const target = (await allNetworks()).find((n) => BigInt(n.chainId) === want);
      if (!target) throw new ProviderError(4902, 'Unrecognized chain ID. Add it first with wallet_addEthereumChain.');
      return moveSite(origin, born, conn, target, net);
    }
    case 'wallet_addEthereumChain': {
      const want = asBigint((args[0] as any)?.chainId, 'chainId');
      const known = (await allNetworks()).find((n) => BigInt(n.chainId) === want);
      // 已有这条链：沿用钱包里的设置，不接受网站给的 RPC。未连接的网站只需知道“已添加”
      if (known) return conn ? moveSite(origin, born, conn, known, net) : null;
      let network: SiteNetwork;
      try {
        network = parseSiteNetwork(args[0], origin);
      } catch (e) {
        throw new ProviderError(-32602, (e as Error).message);
      }
      return ask<null>(origin, { kind: 'addNetwork', network, switches: !!conn });
    }
    case 'wallet_watchAsset': {
      if (!conn) throw new ProviderError(4100, 'Unauthorized');
      const a = args[0] as { type?: unknown; options?: { address?: unknown } } | undefined;
      if (a?.type !== 'ERC20') throw new ProviderError(4200, 'Only ERC20 tokens are supported.');
      const address = a.options?.address;
      if (!isEvmAddress(address)) throw new ProviderError(-32602, 'Invalid token address');
      if ((await tokens(net.id)).some((t) => sameAddress(t.address, address))) return true;
      // 符号和精度以链上为准，不采用网站自报的值
      const meta = await readTokenMeta(net, address).catch(() => { throw new ProviderError(-32602, 'Not an ERC20 token on the current network.'); });
      return ask<boolean>(origin, { kind: 'watchAsset', networkId: net.id, token: { address, ...meta } });
    }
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
      if (tx.authorizationList !== undefined || tx.blobs !== undefined || tx.blobVersionedHashes !== undefined) {
        throw new ProviderError(4200, 'EIP-7702 and blob transactions are not supported.');
      }
      const vault = (await safe.vaults()).find((x) => sameAddress(x.address, tx.from as string) && x.chainId === net.chainId);
      if (vault) {
        // 保险箱：生成 Safe 提案并请本机成员签名；凑齐签名后在钱包中执行，无法立即返回交易哈希
        if (to === null) throw new ProviderError(4200, 'Contract creation from the PQ vault is not supported.');
        let proposal: Hex;
        try {
          checkWallet(born);
          const { id, done } = await safe.propose({ vault: vault.address, to, value: asBigint(tx.value, 'value').toString(), data, note: tr('来自网站 {origin}', { origin }) }, { kind: 'dapp', origin, grantId: conn.grantId, connectedAt: conn.connectedAt });
          await done;
          proposal = id;
        } catch (e) {
          throw toProviderError(e);
        }
        // 没有交易哈希可返回，但也不是用户拒绝：网站不应提示重试
        throw new ProviderError(VAULT_QUEUED, 'Queued in the PQ vault, do not resubmit: collect co-signatures and execute it in the wallet.', { status: 'queued', safeTxHash: proposal });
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
          nonceHint: tx.nonce !== undefined && tx.nonce !== null ? asBigint(tx.nonce, 'nonce') : undefined,
          siteFeeIgnored: [tx.maxFeePerGas, tx.maxPriorityFeePerGas, tx.gasPrice].some((v) => v !== undefined && v !== null) || undefined,
          source: { kind: 'dapp', origin, grantId: conn.grantId, connectedAt: conn.connectedAt },
        });
        return await done;
      } catch (e) {
        throw toProviderError(e);
      }
    }
    case 'personal_sign': {
      if (!conn) throw new ProviderError(4100, 'Unauthorized');
      // 标准顺序是 [消息, 地址]；有些旧网站写反
      const [data, addr] = (isEvmAddress(args[0]) && !isEvmAddress(args[1]) ? [args[1], args[0]] : args) as [unknown, unknown];
      await rejectVaultSigning(addr, net.chainId);
      if (typeof addr !== 'string' || !conn.accounts.some((a) => sameAddress(a, addr))) throw new ProviderError(4100, 'Unauthorized account');
      if (typeof data !== 'string') throw new ProviderError(-32602, 'Invalid message');
      const payload = isHex(data) ? data : utf8ToHex(data);
      try {
        const accountIndex = accountIndexOf(addr, await accounts());
        checkWallet(born);
        const { done } = await proposeMessage({ networkId: net.id, accountIndex, messageKind: 'personal', payload, source: { kind: 'dapp', origin, grantId: conn.grantId, connectedAt: conn.connectedAt } });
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
          throw readError(e);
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

const MAX_ERROR_DATA = 64 * 1024;

/** 节点的明确报错原样交给网站（合约回滚数据等），网站才能说明失败原因。 */
function readError(e: unknown): ProviderError {
  const x = e as { code?: unknown; message?: unknown; rpcCode?: unknown; data?: unknown };
  const message = String(x?.message ?? e).slice(0, 300);
  if (x?.code !== 'RPC_ERROR') return new ProviderError(-32603, message);
  const c = x.rpcCode;
  // 只放行节点自己的错误码；4001 等钱包错误码不能由节点冒充
  const code = typeof c === 'number' && (c === 3 || (Number.isInteger(c) && c >= -32768 && c <= -32000)) ? c : -32603;
  const fits = x.data !== undefined && JSON.stringify(x.data).length <= MAX_ERROR_DATA;
  return new ProviderError(code, message, fits ? x.data : undefined);
}

function toProviderError(e: unknown): ProviderError {
  if (e instanceof ProviderError) return e;
  const m = String((e as Error)?.message ?? e);
  if (m === 'USER_REJECTED' || m === 'WINDOW_CLOSED') return new ProviderError(4001, 'User rejected the request.');
  if (m === 'BROADCAST_BLOCKED') return new ProviderError(-32003, 'Transaction was not broadcast.');
  if (m.startsWith('BROADCAST_UNKNOWN:')) return new ProviderError(-32000,
    'Broadcast result unknown. Do not resubmit. Check wallet activity for ' + m.slice('BROADCAST_UNKNOWN:'.length));
  if (m === 'NONCE_UNSUPPORTED') return new ProviderError(-32602, 'Custom nonce is not supported: the wallet cannot replace or cancel a pending transaction.');
  if (m === 'TOO_MANY_PENDING') return new ProviderError(-32002, 'Too many pending requests.');
  return new ProviderError(-32603, m.slice(0, 200));
}
