import { receiptEvidence } from '../lib/receipt-evidence';
import { needsPaymentReview, safePayment } from '../lib/payment-evidence';
import { attemptFor, blocksRetry, conflictRecovery, executionState, type ExecutionAttempt } from '../lib/execution-state';
import { saveExecution } from './execution-store';
import { matchesExecution } from './business-outcome';
import { evidenceCommit, canonicalHash, chainSnapshot, receiptState, snapshotRead, coolDown, verifySnapshot, type ChainSnapshot } from './finality';
import { finishPlan } from './plan-state';
import { walletEpoch, checkWallet, walletContext, type WalletContext } from '../lib/wallet-epoch';
// 抗量子保险箱（ADR-006 修订 2）：Safe v1.4.1 + 三个 PQ 所有者适配器（2-of-3）。
// - 创建：本机成员 A、第二台设备导出的成员 B、新生成恢复助记词的成员 C；部署由普通账户付 gas；
// - 提案：本机以成员身份签 safeTxHash（确认窗口 + 签名器），签名包以文本/文件与其他成员交换；
// - 每个导入或生成的签名都用 eth_call 调适配器 isValidSignature 在链上验证（验活）；
// - 执行：凑齐门限后由普通账户发出 execTransaction；
// - 安全自检：单例、所有者、门限、模块、守卫、fallback、适配器参数。
import { vaultRecoverySteps, vaultBackupKey, vaultNeedsBackup } from '@/lib/vault-recovery';
import { BUILTIN_NETWORKS } from '@/lib/networks';
import { encodeBalanceOf, encodeTransfer } from '../lib/abi';
import { isEvmAddress, sameAddress } from '../lib/address-safety';
import { loadCore } from '../lib/core';
import { KV, STORES, openDb, audit, get, getAll, kvGet, kvSet, put, update } from '../lib/db';
import { isHex, toQuantity, type Hex } from '../lib/hex';
import * as rpc from '../lib/rpc';
import { FALLBACK_SLOT, GUARD_SLOT, SAFE_SEL, SENTINEL, addrAt, addressArray, encode, isMagic, wordAt } from '../lib/safe-abi';
import { SAFE_DEPLOYMENTS } from '../lib/safe-deployments.gen';
import type { Execution, Network, RequestSource, SafeDeployment, SafeOwnerPlan, SafeProposal, SafeTxJson, Vault, VaultMember } from '../lib/types';
import { parseUnits } from '../lib/units';
import { PLAN_TTL_SEC, POLICY_VERSION, nowSec, stagePlan, checkSource, openConfirm, proposeTx, sourceKey, withPendingSlot } from './plans';
import { hasService, isIndexed, pullPending, pushProposal, safeQueueUrl, safeMembersUrl, safeWebUrl } from './safe-service';
import { accounts, allNetworks, getNetwork, getSettings, tokens } from './settings';
import { signer } from './signer-host';
import { tr } from '@/lib/i18n';

const VAULTS = 'safeVaults';
const PROPOSALS = 'safeProposals';
const ZERO = '0x0000000000000000000000000000000000000000';
const MEMBER_TYPE = 'pqw-safe-member';
const PACKAGE_TYPE = 'pqw-safe-tx';
/** 成员序号上限，也是从助记词恢复时搜索本机成员密钥的范围。两者必须相等：
 * 用过超出搜索范围的序号，换设备后就找不回这把成员密钥（第四次审计 LK-14）。 */
export const MAX_MEMBER_SEARCH = 256;
export function deploymentFor(chainId: number): SafeDeployment {
  const d = SAFE_DEPLOYMENTS[chainId];
  if (!d) throw new Error('SAFE_UNSUPPORTED_NETWORK');
  return d;
}

/** 验签合约内写死的 Keccak-f[1600] 辅助合约运行时代码哈希（vendor/zknox-ethdilithium/README.md） */
const F1600_CODEHASH = '0x4afb4435879cdf8e50474c7aab2bc3a679caed432550ad6dba64f509309a817b';

function deploymentJson(d: SafeDeployment) {
  return JSON.stringify({
    singleton: d.singleton,
    proxyFactory: d.proxyFactory,
    ownerFactory: d.ownerFactory,
  });
}

export async function vaults(): Promise<Vault[]> {
  return (await kvGet<Vault[]>(VAULTS)) ?? [];
}

async function saveVault(v: Vault, born: number) {
  await update<Vault[]>(STORES.kv, VAULTS, (all = []) => {
    const rest = all.filter(x => !(sameAddress(x.address, v.address) && x.chainId === v.chainId));
    return [...rest, v];
  }, born);
}

async function proposals(): Promise<SafeProposal[]> {
  return (await kvGet<SafeProposal[]>(PROPOSALS)) ?? [];
}

function notifyExecution(planId: string) {
  void chrome.runtime.sendMessage({ type: 'event', event: 'execution', planId }).catch(() => {});
}

async function saveProposal(p: SafeProposal, born: number, create = false, expectedTx?: Hex, snapshot?: ChainSnapshot) {
  await update<SafeProposal[]>(STORES.kv, PROPOSALS, (all = []) => {
    const current = all.find(x => x.id === p.id);
    if (!current && !create) throw new Error('UNKNOWN_PROPOSAL');
    if (current && create) throw new Error('DUPLICATE_PROPOSAL');
    if (expectedTx && current?.execTxHash !== expectedTx) throw new Error('STALE_PROPOSAL');
    if (!expectedTx && current?.status === 'executing' && p.status !== 'executing') throw new Error('STALE_PROPOSAL');
    if (current && (current.status === 'executed' || current.status === 'failed')) return all;
    if (current && p.nonceConflict && (current.status !== (p.execTxHash ? 'executing' : 'collecting') ||
        current.execPlanId !== p.execPlanId || current.tx.nonce !== p.tx.nonce || current.unverified)) throw new Error('STALE_PROPOSAL');
    if (p.status === 'executing') p.rebroadcastHeld = current?.rebroadcastHeld;
    else delete p.rebroadcastHeld;
    return [...all.filter(x => x.id !== p.id), p];
  }, born, snapshot && { guard: evidenceCommit(snapshot) });
  if (p.execPlanId && (p.status === 'executed' || p.status === 'failed')) notifyExecution(p.execPlanId);
}

export async function findVault(address: unknown, chainId?: number): Promise<Vault> {
  if (typeof address !== 'string') throw new Error('UNKNOWN_VAULT');
  const v = (await vaults()).find((x) => sameAddress(x.address, address) && (chainId === undefined || x.chainId === chainId));
  if (!v) throw new Error('UNKNOWN_VAULT');
  return v;
}

async function netOf(v: { networkId: string }): Promise<Network> {
  const n = await getNetwork(v.networkId);
  if (!n) throw new Error('UNKNOWN_NETWORK');
  return n;
}

function myMember(v: Vault): VaultMember | undefined {
  return v.members.find((m) => m.ownerIndex !== undefined);
}

/** 本钱包持有的全部成员（测试网上可“本机兼任成员 B”，此时有两位）。 */
function myMembers(v: Vault): VaultMember[] {
  return v.members.filter((m) => m.ownerIndex !== undefined);
}

/** 内置测试网（本机兼任多位成员、短时间锁只允许在这些链上，用于单设备体验）。 */
function isTestNetwork(net: Network): boolean {
  // 只认内置的测试链（按链 ID）：自定义网络的“测试网”标记由用户或网站填写，不能据此放开（整体审计 OV-05）
  return net.chainId === 31337 || BUILTIN_NETWORKS.some((b) => b.testnet && b.chainId === net.chainId);
}

// ---------------------------------------------------------------------------
// 成员公钥
// ---------------------------------------------------------------------------

interface MemberPublic {
  ecdsa: string;
  mldsaPk: Hex;
  fingerprint: string;
}

async function ownerPublic(index: number): Promise<MemberPublic> {
  if (!Number.isInteger(index) || index < 0 || index >= MAX_MEMBER_SEARCH) throw new Error('OWNER_INDEX_EXHAUSTED');
  return signer<MemberPublic>({ op: 'safeOwnerPublic', index });
}

/** 下一个未用的成员序号（本钱包可以是多个保险箱的成员）。 */
async function nextOwnerIndex(): Promise<number> {
  const used = (await vaults()).flatMap((v) => myMembers(v).map((m) => m.ownerIndex!));
  // 还没执行的“轮换密钥”提案已占用的新序号
  for (const p of await proposals()) if (['collecting', 'executing'].includes(p.status) && p.swap?.member.ownerIndex !== undefined) used.push(p.swap.member.ownerIndex);
  return used.length ? Math.max(...used) + 1 : 0;
}

/** 导出本钱包的成员公钥（给创建保险箱的设备）。 */
export async function memberExport(index?: unknown) {
  const i = typeof index === 'number' && Number.isInteger(index) && index >= 0 && index < MAX_MEMBER_SEARCH ? index : await nextOwnerIndex();
  const o = await ownerPublic(i);
  await audit('wallet-ui', 'safeMemberExport', `${i} ${o.fingerprint}`);
  return { index: i, fingerprint: o.fingerprint, text: JSON.stringify({ type: MEMBER_TYPE, v: 1, ecdsa: o.ecdsa, mldsaPk: o.mldsaPk }) };
}

/** 解析其他设备导出的成员公钥；指纹由本机重新计算。 */
/** 成员之间 ECDSA 地址与 ML-DSA 公钥都不能重复：同一把 ML-DSA 密钥同时占混合席和纯席时，一人就能凑够 2 个签名。 */
export function assertDistinctKeys(ms: { ecdsa: string; mldsaPk: string }[]) {
  const e = new Set(ms.map((x) => x.ecdsa.toLowerCase()));
  const p = new Set(ms.map((x) => x.mldsaPk.toLowerCase()));
  if (e.size !== ms.length || p.size !== ms.length) throw new Error('DUPLICATE_MEMBER');
}

export async function parseMember(text: unknown): Promise<MemberPublic> {
  if (typeof text !== 'string' || text.length > 10_000) throw new Error('MEMBER_FORMAT');
  let o: any;
  try {
    o = JSON.parse(text);
  } catch {
    throw new Error('MEMBER_FORMAT');
  }
  if (o?.type !== MEMBER_TYPE || o.v !== 1 || !isEvmAddress(o.ecdsa) || !isHex(o.mldsaPk, 1312)) throw new Error('MEMBER_FORMAT');
  // t1 全为 0 的退化公钥：任何人都能替这位“成员”签名（审计 PQ-05）
  if (/^0x[0-9a-fA-F]{64}0+$/.test(o.mldsaPk)) throw new Error('MEMBER_WEAK_KEY');
  if (sameAddress(o.ecdsa, ZERO)) throw new Error('MEMBER_FORMAT');
  const core = await loadCore();
  return { ecdsa: core.evm_checksum_address(o.ecdsa), mldsaPk: o.mldsaPk, fingerprint: core.safe_owner_fingerprint(o.ecdsa, o.mldsaPk) };
}

/**
 * 仅测试网：本机兼任成员 B（用本钱包的下一个成员序号）。这样一台设备就能完整体验 2/3 签名流程，
 * 但两把钥匙在同一台设备上，不具备多设备的安全性，因此主网禁用。
 */
export async function localTestMember(networkId: unknown, slot?: unknown) {
  const net = await getNetwork(typeof networkId === 'string' ? networkId : '');
  if (!net) throw new Error('UNKNOWN_NETWORK');
  if (!isTestNetwork(net)) throw new Error('TESTNET_ONLY');
  const index = (await nextOwnerIndex()) + (slot === 'D' ? 3 : slot === 'C' ? 2 : 1);
  const o = await ownerPublic(index);
  return { index, fingerprint: o.fingerprint, ecdsa: o.ecdsa };
}

/**
 * 独立工具：生成一把新的成员密钥（24 词助记词，只返回这一次，本机不保存），
 * 同时给出可直接粘贴进创建向导的成员公钥文本。不是创建流程的必经步骤。
 */
export async function recoveryMember() {
  const r = await signer<MemberPublic & { mnemonic: string }>({ op: 'safeRecovery' });
  await audit('wallet-ui', 'safeRecoveryMember', r.fingerprint);
  return { ...r, text: JSON.stringify({ type: MEMBER_TYPE, v: 1, ecdsa: r.ecdsa, mldsaPk: r.mldsaPk }) };
}

// ---------------------------------------------------------------------------
// 创建与部署
// ---------------------------------------------------------------------------

/** 用 eth_call 模拟工厂部署，得到适配器地址（CREATE2，地址只取决于 ECDSA 地址与公钥）。 */
async function adapterAddress(net: Network, d: SafeDeployment, ecdsa: string | null, pk: Hex, block = 'latest'): Promise<{ address: string; data: Hex }> {
  const core = await loadCore();
  const data = core.safe_deploy_adapter_calldata(ecdsa ?? '', pk) as Hex;
  const ret = await rpc.ethCall(net, { to: d.ownerFactory, data }, block);
  return { address: core.evm_checksum_address(addrAt(ret, 0)), data };
}

export interface PrepareInput {
  networkId?: unknown;
  label?: unknown;
  memberB: unknown;
  /** 仅测试网：本机兼任成员 B */
  memberBLocal?: unknown;
  memberC: unknown;
  /** 仅测试网：本机兼任成员 C */
  memberCLocal?: unknown;
  /** 可选的第 4 位成员 D（4 人保险箱） */
  memberD?: unknown;
  /** 仅测试网：本机兼任成员 D */
  memberDLocal?: unknown;
  payerIndex: unknown;
  /** 门限：3 人只能 2；4 人可选 2 或 3（默认 2） */
  threshold?: unknown;
}

/**
 * 允许的成员数与门限（用户决定 2026-12-08，所有网络一致）：2/3、2/4、3/4。
 * 3/3、4/4 任何一把钥匙丢失即永久锁死；1/n 单把钥匙就能动用。Rust 侧 setup_initializer 同样拒绝。
 */
export const ALLOWED_THRESHOLDS: Record<number, number[]> = { 3: [2], 4: [2, 3] };

export function thresholdAllowed(t: number, members: number): boolean {
  return !!ALLOWED_THRESHOLDS[members]?.includes(t);
}

export function validThreshold(t: unknown, members: number): number {
  const n = t === undefined || t === null ? 2 : Number(t);
  if (!Number.isInteger(n) || !thresholdAllowed(n, members)) throw new Error('BAD_THRESHOLD');
  return n;
}

export async function prepareVault(m: PrepareInput): Promise<Vault> {
  const born = walletEpoch();
  const core = await loadCore();
  const net = await getNetwork(typeof m.networkId === 'string' ? m.networkId : '');
  if (!net) throw new Error('UNKNOWN_NETWORK');
  const d = deploymentFor(net.chainId);
  const payer = (await accounts()).find((a) => a.index === Number(m.payerIndex));
  if (!payer) throw new Error('UNKNOWN_ACCOUNT');
  const index = await nextOwnerIndex();
  const a = await ownerPublic(index);
  const bLocal = m.memberBLocal === true;
  const cLocal = m.memberCLocal === true;
  const dLocal = m.memberDLocal === true;
  const four = dLocal || (typeof m.memberD === 'string' && m.memberD.trim() !== '');
  if ((bLocal || cLocal || dLocal) && !isTestNetwork(net)) throw new Error('TESTNET_ONLY');
  const b = bLocal ? await ownerPublic(index + 1) : await parseMember(m.memberB);
  const c = cLocal ? await ownerPublic(index + 2) : await parseMember(m.memberC);
  const dd = !four ? null : dLocal ? await ownerPublic(index + 3) : await parseMember(m.memberD);
  const slots: [string, MemberPublic, number | undefined][] = [['A', a, index], ['B', b, bLocal ? index + 1 : undefined], ['C', c, cLocal ? index + 2 : undefined]];
  if (dd) slots.push(['D', dd, dLocal ? index + 3 : undefined]);
  assertDistinctKeys(slots.map((x) => x[1]));
  const members: VaultMember[] = [];
  for (const [role, p, ownerIndex] of slots) {
    const ad = await adapterAddress(net, d, p.ecdsa, p.mldsaPk);
    members.push({ role, adapter: ad.address, ecdsa: p.ecdsa, mldsaPk: p.mldsaPk, fingerprint: p.fingerprint, hybrid: true, ownerIndex });
  }
  const threshold = validThreshold(m.threshold, members.length);
  const saltNonce = String(Date.now());
  const createData = createCalldata(core, d, members, threshold, saltNonce);
  const ret = await rpc.ethCall(net, { from: payer.address, to: d.proxyFactory, data: createData });
  const address = core.evm_checksum_address(addrAt(ret, 0));
  const v: Vault = {
    address,
    networkId: net.id,
    chainId: net.chainId,
    label: typeof m.label === 'string' && m.label.trim() ? m.label.trim().slice(0, 40) : tr('保险箱 {0}', { 0: index + 1 }),
    threshold,
    members,
    saltNonce,
    createdAt: Date.now(),
  };
  await saveVault(v, born);
  await audit('wallet-ui', 'safePrepare', `${address} ${threshold}/${members.length} ${members.map((x) => `${x.role}=${x.fingerprint}`).join(' ')}`);
  return v;
}

function createCalldata(core: Awaited<ReturnType<typeof loadCore>>, d: SafeDeployment, members: VaultMember[], threshold: number, salt: string): Hex {
  return core.safe_create_calldata(deploymentJson(d), JSON.stringify(members.map((x) => x.adapter)), threshold, salt) as Hex;
}

const deploying = new Set<string>();

async function isDeployed(net: Network, addr: string): Promise<boolean> {
  return (await rpc.getCode(net, addr)) !== '0x';
}

/** 依次提议部署缺失的适配器与 Safe（每笔都在确认窗口批准）。后台进行，返回后界面轮询状态。 */
export async function deployVault(address: unknown, payerIndex: unknown): Promise<{ started: boolean }> {
  const ctx = walletContext();
  const { born } = ctx;
  const v = await findVault(address);
  const key = `${born}:${v.chainId}:${v.address}`;
  if (deploying.has(key)) return { started: false };
  const net = await netOf(v);
  const d = deploymentFor(v.chainId);
  const core = await loadCore();
  const idx = Number(payerIndex);
  if (!(await accounts()).some((a) => a.index === idx)) throw new Error('UNKNOWN_ACCOUNT');
  ctx.check();
  if (deploying.has(key)) return { started: false };
  deploying.add(key);
  const source: RequestSource = { kind: 'wallet-ui', origin: 'extension', label: v.label };
  void (async () => {
    try {
      for (const m of v.members) {
        ctx.check();
        if (await isDeployed(net, m.adapter)) continue;
        const data = core.safe_deploy_adapter_calldata(m.hybrid ? m.ecdsa : '', m.mldsaPk) as Hex;
        checkWallet(born);
        const { done } = await proposeTx({ networkId: net.id, accountIndex: idx, to: d.ownerFactory, value: 0n, data, source, note: tr('部署保险箱成员 {role} 的 PQ 所有者适配器（指纹 {fingerprint}）', { role: m.role, fingerprint: m.fingerprint }) });
        await done;
        await waitCode(ctx, net, m.adapter);
      }
      ctx.check();
      if (!(await isDeployed(net, v.address))) {
        const data = createCalldata(core, d, v.members, v.threshold, v.saltNonce);
        checkWallet(born);
        const { done } = await proposeTx({ networkId: net.id, accountIndex: idx, to: d.proxyFactory, value: 0n, data, source, note: tr('创建 Safe 保险箱 {address}（2-of-3）', { address: v.address }) });
        await done;
        await waitCode(ctx, net, v.address);
      }
      ctx.check();
      await audit('wallet-ui', 'safeDeployed', v.address);
    } catch (e) {
      if (ctx.signal.aborted) return;
      await audit('wallet-ui', 'safeDeployStopped', `${v.address} ${String((e as Error).message).slice(0, 80)}`);
    } finally {
      deploying.delete(key);
    }
  })();
  return { started: true };
}

async function waitCode(ctx: WalletContext, net: Network, addr: string) {
  for (let i = 0; i < 90; i++) {
    ctx.check();
    const deployed = await isDeployed(net, addr);
    ctx.check();
    if (deployed) return;
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error('DEPLOY_TIMEOUT');
}

// ---------------------------------------------------------------------------
// 状态与安全自检
// ---------------------------------------------------------------------------

export interface CheckItem {
  name: string;
  ok: boolean;
  detail?: string;
}

async function call(net: Network, to: string, data: Hex): Promise<string> {
  return rpc.ethCall(net, { to, data });
}

async function storageAddr(net: Network, addr: string, slot: string): Promise<string> {
  const w = await rpc.rpcAny<string>(net, 'eth_getStorageAt', [addr, slot, 'latest']);
  return '0x' + BigInt(w).toString(16).padStart(40, '0');
}

export async function selfCheck(v: Vault, net: Network): Promise<CheckItem[]> {
  const d = deploymentFor(v.chainId);
  const items: CheckItem[] = [];
  const push = (name: string, ok: boolean, detail?: string) => items.push({ name, ok, detail });
  push(tr('基础合约已部署（验签合约、工厂）'), (await isDeployed(net, d.verifier)) && (await isDeployed(net, d.ownerFactory)));
  const core = await loadCore();
  const vcode = await rpc.getCode(net, d.verifier);
  push(tr('验签合约代码哈希正确'), vcode !== '0x' && core.keccak256_hex(vcode).toLowerCase() === d.verifierCodeHash.toLowerCase());
  // 验签合约每次验签都核对辅助合约的代码哈希；这里再核对一次，并确认验签合约绑定的就是部署表里的辅助合约
  const hcode = await rpc.getCode(net, d.f1600Helper);
  const bound = await call(net, d.verifier, '0xac7e2e2d' as Hex).then((r) => addrAt(r, 0)).catch(() => '');
  push(tr('Keccak 辅助合约代码哈希正确且与验签合约绑定'), hcode !== '0x' && core.keccak256_hex(hcode).toLowerCase() === F1600_CODEHASH && sameAddress(bound, d.f1600Helper));
  let distinct = true;
  try {
    assertDistinctKeys(v.members);
  } catch {
    distinct = false;
  }
  push(tr('每位成员的 ECDSA 与 ML-DSA 公钥互不相同（一人不能占两席）'), distinct);
  push(tr('Safe 单例为 v1.4.1（L2）'), sameAddress(await storageAddr(net, v.address, '0x0'), d.singleton));
  const owners = addressArray(await call(net, v.address, SAFE_SEL.getOwners as Hex));
  const expected = v.members.map((m) => m.adapter.toLowerCase()).sort();
  push(tr('所有者恰为本保险箱的 PQ 适配器'), owners.map((o) => o.toLowerCase()).sort().join() === expected.join(), tr('{length} 个所有者', { length: owners.length }));
  const threshold = Number(wordAt(await call(net, v.address, SAFE_SEL.getThreshold as Hex), 0));
  push(tr('门限为 {threshold}', { threshold: v.threshold }), threshold === v.threshold, tr('链上 {threshold}', { threshold }));
  push(tr('门限组合 {threshold}/{length} 在允许范围内（2/3、2/4、3/4）', { threshold, length: owners.length }), thresholdAllowed(threshold, owners.length));
  const mods = addressArray(await call(net, v.address, encode(SAFE_SEL.getModulesPaginated, SENTINEL, 10n)), 0);
  // 用户决定（2026-12-08，越干净越安全）：不启用任何模块、不设 fallback handler、不设守卫
  push(tr('没有启用任何模块'), mods.length === 0, tr('{length} 个模块', { length: mods.length }));
  push(tr('未设置交易守卫'), BigInt(await storageAddr(net, v.address, GUARD_SLOT)) === 0n);
  push(tr('未设置 fallback handler'), BigInt(await storageAddr(net, v.address, FALLBACK_SLOT)) === 0n);
  for (const m of v.members) {
    let ok = (await isDeployed(net, m.adapter));
    if (ok) {
      const ver = addrAt(await call(net, m.adapter, SAFE_SEL.verifier as Hex), 0);
      const ecdsa = addrAt(await call(net, m.adapter, SAFE_SEL.ecdsaSigner as Hex), 0);
      ok = sameAddress(ver, d.verifier) && sameAddress(ecdsa, m.hybrid ? m.ecdsa : ZERO);
      // 适配器地址由 CREATE2 绑定（工厂、验签合约、ECDSA 地址、公钥）：用 eth_call 重新推导
      const re = await adapterAddress(net, d, m.hybrid ? m.ecdsa : null, m.mldsaPk);
      ok = ok && sameAddress(re.address, m.adapter);
    }
    push(tr('成员 {role} 适配器参数正确（{1}）', { role: m.role, 1: m.hybrid ? tr('混合') : tr('纯 ML-DSA') }), ok, m.fingerprint);
  }
  return items;
}

// ---------------------------------------------------------------------------
// 代币：保险箱付款与额度可用原生币或钱包代币列表里的 ERC-20
// ---------------------------------------------------------------------------

export interface VaultToken {
  /** 原生币为零地址 */
  address: string;
  symbol: string;
  decimals: number;
  native: boolean;
  /** 不在本钱包代币列表里（链上读到的元数据，不可信） */
  unlisted?: boolean;
}

const isNativeRef = (t: unknown) => t === undefined || t === null || t === '' || t === 'native' || (typeof t === 'string' && sameAddress(t, ZERO));

/** 发起付款或设额度用的代币：原生币，或本网络代币列表里已添加的代币（元数据经过净化）。 */
async function vaultToken(v: Vault, token: unknown): Promise<VaultToken> {
  if (isNativeRef(token)) return { address: ZERO, symbol: (await netOf(v)).nativeSymbol, decimals: 18, native: true };
  if (!isEvmAddress(token)) throw new Error('BAD_TOKEN');
  const t = (await tokens(v.networkId)).find((x) => sameAddress(x.address, token));
  if (!t) throw new Error('UNKNOWN_TOKEN');
  return { address: t.address, symbol: t.symbol, decimals: t.decimals, native: false };
}


/** 保险箱状态：部署进度、余额、nonce、自检。 */
export async function vaultStatus(address: unknown) {
  const born = walletEpoch();
  const v = await findVault(address);
  const net = await netOf(v);
  deploymentFor(v.chainId);
  const adapters = await Promise.all(v.members.map((m) => isDeployed(net, m.adapter)));
  const safe = await isDeployed(net, v.address);
  const balance = (await rpc.getBalance(net, v.address)).value.toString();
  const key = `${born}:${v.chainId}:${v.address}`;
  if (!safe) return { vault: v, deployed: { adapters, safe }, deploying: deploying.has(key), balance, needsBackup: vaultNeedsBackup(v), service: await serviceInfo(v) };
  const nonce = wordAt(await call(net, v.address, SAFE_SEL.nonce as Hex), 0).toString();
  await syncThreshold(v, net, born);
  const tokenBalances = await vaultTokenBalances(v, net);
  // 回执尚不完整时仍允许查看成员和导入外部成员信息。下次轮询重新核对。
  await refreshProposals(v, net, BigInt(nonce), born).catch(() => checkWallet(born));
  const check = await selfCheck(v, net);
  await syncService(v, BigInt(nonce), born);
  const owners = await chainOwners(v);
  const membersStale = owners.length !== v.members.length || owners.some((o) => !v.members.some((m) => sameAddress(m.adapter, o)));
  return { vault: v, deployed: { adapters, safe }, deploying: false, balance, tokenBalances, nonce, check, checkOk: check.every((c) => c.ok), membersStale, needsBackup: vaultNeedsBackup(v), service: await serviceInfo(v), policy: { pureAllowed: isTestNetwork(net), thresholds: ALLOWED_THRESHOLDS[v.members.length] ?? [] } };
}

/** 保险箱持有的代币（本网络代币列表里的每个代币）。 */
async function vaultTokenBalances(v: Vault, net: Network) {
  return Promise.all(
    (await tokens(v.networkId)).map(async (t) => {
      try {
        const r = await rpc.ethCall(net, { to: t.address, data: encodeBalanceOf(v.address) });
        return { address: t.address, symbol: t.symbol, decimals: t.decimals, balance: BigInt(r.slice(0, 66)).toString() };
      } catch {
        return { address: t.address, symbol: t.symbol, decimals: t.decimals, balance: null };
      }
    }),
  );
}

/**
 * 门限只能经现有门限的成员签名修改，因此以链上为准更新本机记录（其他成员执行了“修改门限”提案时）。
 * 不在允许范围内的门限也照实同步，由自检标红。
 */
async function snapshotCall(snapshot: ChainSnapshot, to: string, data: Hex, block: Hex | 'latest' = toQuantity(snapshot.height)) {
  return snapshotRead(snapshot, async () => {
    const value = await rpc.ethCall(snapshot.net, { to, data }, block);
    if (data === SAFE_SEL.getOwners) {
      const owners = addressArray(value);
      if (owners.some(owner => !isEvmAddress(owner) || sameAddress(owner, ZERO) || sameAddress(owner, SENTINEL)) ||
          wordAt(value, 0) !== 32n || !owners.length || value.length !== 130 + 64 * owners.length ||
          new Set(owners.map(o => o.toLowerCase())).size !== owners.length) throw new Error('OWNERS_MISMATCH');
    } else if (!isHex(value, 32)) throw new Error('ABI_DECODE');
    else if (data === SAFE_SEL.getThreshold && wordAt(value, 0) === 0n) throw new Error('BAD_THRESHOLD');
    return value;
  });
}

async function syncThreshold(v: Vault, net: Network, born: number) {
  const t = Number(wordAt(await call(net, v.address, SAFE_SEL.getThreshold as Hex), 0));
  if (t === v.threshold || t < 1 || t > v.members.length) return;
  const snapshot = await chainSnapshot(net);
  const confirmed = await snapshotCall(snapshot, v.address, SAFE_SEL.getThreshold as Hex);
  await verifySnapshot(snapshot);
  if (wordAt(confirmed, 0) !== BigInt(t)) return;
  await audit('wallet-ui', 'safeThresholdSynced', `${v.address} ${v.threshold} → ${t}`);
  await syncIdentityThreshold(v, t, born);
}

function safeOutcome(p: SafeProposal, receipt: rpc.Receipt | null) {
  if (!receipt || !p.execTxHash) return;
  return receiptEvidence(receipt, p.execTxHash).outcome(p.vault, p.id);
}

// 重启时只查询有未决执行的保险箱。复用回执核验，不重发交易。
async function evidenceViews(): Promise<SafeProposal[]> {
  const rows = await proposals();
  const linked = (p: SafeProposal) => p.status !== 'collecting' && p.execTxHash;
  if (!rows.length) return rows;
  const executions = new Map((await getAll<Execution>(STORES.executions)).map(e => [e.planId, e]));
  const attempts = new Map<string, ExecutionAttempt[]>();
  for (const e of executions.values()) {
    if (!e.safeProposalId || !blocksRetry(e)) continue;
    const list = attempts.get(e.safeProposalId) ?? [];
    list.push(e as ExecutionAttempt);
    attempts.set(e.safeProposalId, list);
  }
  return rows.map(p => {
    const e = p.execPlanId ? executions.get(p.execPlanId) : undefined;
    const candidates = (attempts.get(p.id) ?? []).filter(a => attemptFor(a, p));
    const confirmed = candidates.find(a => a.status === 'finalized' && a.finalityCheck !== 'conflict');
    const restored = confirmed ?? (!linked(p) ? candidates[0] : undefined);
    if (restored && restored.planId !== p.execPlanId && !(e?.status === 'finalized' && e.finalityCheck !== 'conflict')) {
      return { ...p, status: 'executing', unverified: true, execPlanId: restored.planId, execTxHash: restored.txHash,
        execBlockNumber: undefined, execBlockHash: undefined };
    }
    if (!linked(p)) return p;
    if (p.status === 'executing' && (!e || e.finalityCheck !== 'conflict')) return p;
    if (e && matchesExecution(p, e) && !p.unverified &&
        (e.status === 'finalized' || (e.status === 'failed' && p.status === 'failed'))) return p;
    return { ...p, status: 'executing', unverified: true };
  });
}

// 旧终态缺证据时只重新打开对账，保留交易关联，不重新签名或广播。
async function reopenEvidence(p: SafeProposal, outer: Execution, born: number) {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORES.kv, STORES.executions], 'readwrite', { durability: 'strict' });
    const kv = tx.objectStore(STORES.kv);
    const current = tx.objectStore(STORES.executions).getAll();
    const read = kv.get(PROPOSALS);
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('STALE_PROPOSAL'));
    read.onsuccess = () => {
      const rows: SafeProposal[] = read.result ?? [];
      const row = rows.find(x => x.id === p.id);
      const attempts: Execution[] = current.result;
      const e = attempts.find(a => a.planId === outer.planId);
      if (born !== walletEpoch() || !row || !e || e.status !== outer.status || e.finalityCheck === 'conflict' ||
          e.txHash !== outer.txHash || e.blockHash !== outer.blockHash || e.blockNumber !== outer.blockNumber ||
          row.chainId !== p.chainId || !sameAddress(row.vault, p.vault)) return tx.abort();
      const restore = row.execPlanId !== p.execPlanId;
      if (restore) {
        const previous = attempts.find(a => a.planId === row.execPlanId);
        if (!attemptFor(e, row) || e.status !== 'finalized' ||
            (row.status === 'executed' && !row.unverified && (!previous || !attemptFor(previous, row) ||
              previous.txHash !== row.execTxHash || blocksRetry(previous)))) return tx.abort();
        delete row.execPayment;
        row.execPlanId = e.planId;
        row.execTxHash = e.txHash;
        delete row.execBlockHash;
        delete row.execBlockNumber;
      } else if (row.execTxHash !== p.execTxHash || row.execBlockHash !== p.execBlockHash ||
          row.execBlockNumber !== p.execBlockNumber) return tx.abort();
      row.status = 'executing';
      row.unverified = true;
      kv.put(rows, PROPOSALS);
    };
  });
}

export async function resumeSafeExecutions() {
  const born = walletEpoch();
  const pending = (await evidenceViews()).filter(p => p.nonceConflict || needsPaymentReview(p.execPayment) || (p.status === 'executing' && p.execTxHash));
  if (!pending.length) return;
  for (const v of await vaults()) {
    if (!pending.some(p => p.chainId === v.chainId && sameAddress(p.vault, v.address))) continue;
    checkWallet(born);
    try {
      const net = await netOf(v);
      if (net.chainId !== v.chainId) continue;
      await refreshProposals(v, net, undefined, born);
    } catch {
      // 网络暂不可用时保留 executing，下次轮询重试。
    }
  }
}

// 放行只撤销本次人工暂停，实际广播仍需完整的链与签名授权。
export async function resumeBroadcast(id: unknown, hash: unknown, hold: unknown) {
  const born = walletEpoch();
  const p = (await proposals()).find(x => x.id === id);
  if (!p?.execPlanId || !hold || p.rebroadcastHeld !== hold || p.execTxHash !== hash) throw new Error('STALE_PROPOSAL');
  const e = await get<Execution>(STORES.executions, p.execPlanId);
  if (!e || e.txHash !== hash || !attemptFor(e, p) || !executionState(e).canBroadcast) throw new Error('STALE_PROPOSAL');
  await update<SafeProposal[]>(STORES.kv, PROPOSALS, (rows = []) => {
    const row = rows.find(x => x.id === id);
    if (!row || row.status !== 'executing' || row.unverified || row.nonceConflict || row.rebroadcastHeld !== hold ||
        row.execPlanId !== e.planId || row.execTxHash !== hash || row.tx.nonce !== p.tx.nonce) throw new Error('STALE_PROPOSAL');
    delete row.rebroadcastHeld;
    return rows;
  }, born);
}

// 旧隔离记录可能没有 nonce 锚点。人工复查只读取回执，不授予重播权限。
export async function reviewReceipt(id: unknown) {
  const born = walletEpoch();
  const p = (await evidenceViews()).find(row => row.id === id);
  if (!p?.execTxHash) throw new Error('UNKNOWN_PROPOSAL');
  const v = await findVault(p.vault, p.chainId);
  const net = await netOf(v);
  if (net.chainId !== p.chainId) throw new Error('CHAIN_ID_MISMATCH');
  checkWallet(born);
  if (p.unverified && p.nonceConflict && p.execPlanId) {
    await update<SafeProposal[]>(STORES.kv, PROPOSALS, (rows = []) => {
      const row = rows.find(x => x.id === id);
      if (!row || row.status !== 'executing' || row.execPlanId !== p.execPlanId ||
          row.execTxHash !== p.execTxHash) throw new Error('STALE_PROPOSAL');
      row.rebroadcastHeld = crypto.randomUUID();
      return rows;
    }, born);
  }
  if (p.unverified) await refreshProposals(v, net, undefined, born, p.swap ? undefined : p.id);
  const current = (await evidenceViews()).find(row => row.id === id);
  checkWallet(born);
  return { verified: !!current && !current.unverified && current.status !== 'executing' };
}

export async function refreshProposals(v: Vault, net: Network, nonce?: bigint, born = walletEpoch(), target?: Hex) {
  checkWallet(born);
  const swaps: SafeProposal[] = [];
  let snapshot: ChainSnapshot | undefined;
  let confirmedNonce: bigint | undefined;
  const rows = (await evidenceViews()).filter(x => (!target || x.id === target) &&
    sameAddress(x.vault, v.address) && x.chainId === v.chainId);
  for (const p of rows) {
    if (p.status === 'executed' || (p.status === 'failed' && !p.nonceConflict)) continue;
    const expectedTx = p.execTxHash;
    if (!p.execTxHash && !p.nonceConflict && (nonce === undefined || BigInt(p.tx.nonce) >= nonce)) continue;
    snapshot ??= await chainSnapshot(net);
    // 最新 nonce 只用来避免无意义的请求，所有持久化决定使用同一已确认快照。
    confirmedNonce ??= wordAt(await snapshotCall(snapshot, v.address, SAFE_SEL.nonce as Hex), 0);
    if (p.status === 'failed' && p.nonceConflict && BigInt(p.tx.nonce) < confirmedNonce) continue;
    if (p.nonceConflict && snapshot.height < BigInt(p.nonceConflict.height)) continue;
    if (!p.execTxHash && BigInt(p.tx.nonce) >= confirmedNonce && !p.nonceConflict) continue;
    const pinned = snapshot;
    const receipt = expectedTx ? await snapshotRead(pinned, () => rpc.getReceipt(pinned.net, expectedTx)).catch(() => undefined) : null;
    if (receipt === undefined) {
      if (!p.unverified && BigInt(p.tx.nonce) < confirmedNonce) {
        await verifySnapshot(snapshot);
        await saveProposal({ ...p, unverified: true, nonceConflict: { height: Number(snapshot.height), hash: snapshot.hash } }, born, false, expectedTx, snapshot);
      }
      continue;
    }
    const outer = p.execPlanId ? await get<Execution>(STORES.executions, p.execPlanId) : undefined;
    if (expectedTx && !receipt) coolDown(snapshot);
    if (born !== walletEpoch()) return;
    if (receipt && expectedTx) {
      try {
        const state = await receiptState(receipt, expectedTx, snapshot);
        if (state === 'included') continue;
        const evidence = { execBlockNumber: Number(BigInt(receipt.blockNumber)), execBlockHash: receipt.blockHash };
        if (!outer || outer.status !== state || !matchesExecution({ ...p, ...evidence }, outer)) {
          // 外层终态收到新的冲突证据，即使已过复核窗口也重新安排只读复核。
          if (outer && outer.status !== state && ['finalized', 'failed'].includes(outer.status) &&
              matchesExecution({ ...p, ...evidence }, outer)) {
            await saveExecution(outer, conflictRecovery('receipt'), snapshot);
          } else if (outer && ['finalized', 'failed'].includes(outer.status) && outer.finalityCheck !== 'conflict' &&
              outer.txHash === expectedTx && outer.chainId === p.chainId &&
              outer.blockNumber !== undefined && BigInt(outer.blockNumber) <= snapshot.height &&
              await snapshotRead(pinned, () => canonicalHash(pinned.net, BigInt(outer.blockNumber!))) !== outer.blockHash?.toLowerCase()) {
            await verifySnapshot(snapshot);
            checkWallet(born);
            await saveExecution(outer, conflictRecovery('reorg'), snapshot);
          }
          throw new Error('UNVERIFIED_EXECUTION');
        }
        if (p.unverified) {
          if (state === 'finalized' && (!safeOutcome(p, receipt) || BigInt(p.tx.nonce) >= confirmedNonce)) {
            coolDown(snapshot);
            continue;
          }
          await reopenEvidence(p, outer, born);
        }
        Object.assign(p, evidence);
      } catch {
        coolDown(snapshot);
        if (!p.unverified || p.nonceConflict) await saveProposal({ ...p, unverified: true, nonceConflict: undefined }, born, false, expectedTx, snapshot);
        continue;
      }
    }
    if (!receipt) await verifySnapshot(snapshot);
    if (!receipt && p.nonceConflict && BigInt(p.tx.nonce) >= confirmedNonce &&
        (!expectedTx || (outer && attemptFor(outer, p) && outer.txHash === expectedTx &&
          outer.finalityCheck !== 'conflict' && ['signed', 'submitted', 'unknown'].includes(outer.status)))) {
      // 只撤销由 nonce 推进产生的隔离，回执冲突仍需有效回执。
      const marker = p.nonceConflict;
      if (await canonicalHash(snapshot.net, BigInt(marker.height)) === marker.hash) continue;
      await verifySnapshot(snapshot);
      await update<SafeProposal[]>(STORES.kv, PROPOSALS, (rows = []) => {
        const row = rows.find(x => x.id === p.id);
        if (row && row.status === p.status && row.execTxHash === expectedTx && row.execPlanId === p.execPlanId &&
            row.nonceConflict?.hash === marker.hash && row.nonceConflict.height === marker.height) {
          if (!expectedTx) row.status = 'collecting';
          delete row.unverified;
          delete row.nonceConflict;
        }
        return rows;
      }, born, { guard: evidenceCommit(snapshot) });
      continue;
    }
    if (BigInt(p.tx.nonce) < confirmedNonce) {
      const result = safeOutcome(p, receipt);
      if (!result && p.status === 'executing') {
        coolDown(snapshot);
        if (!p.unverified) await saveProposal({ ...p, unverified: true,
          nonceConflict: receipt ? undefined : { height: Number(snapshot.height), hash: snapshot.hash } }, born, false, expectedTx, snapshot);
        continue;
      }
      p.nonceConflict = !expectedTx ? { height: Number(snapshot.height), hash: snapshot.hash } : undefined;
      p.status = result ?? 'failed';
      p.execPayment = result === 'executed' && receipt ? safePayment(p, receipt) : undefined;
      delete p.unverified;
      if (result === 'executed' && p.swap) {
        swaps.push(p);
      } else {
        await saveProposal(p, born, false, expectedTx, snapshot);
      }
    } else if (p.status === 'executing' && p.execTxHash) {
      if (receipt?.status === '0x0' || (!receipt && outer && executionState(outer).status === 'dropped' && outer.chainId === p.chainId &&
          outer.txHash === p.execTxHash && outer.safeProposalId === p.id)) {
        p.status = 'collecting';
        delete p.nonceConflict;
        delete p.unverified;
        delete p.execPayment;
        delete p.execPlanId;
        delete p.execBlockHash;
        delete p.execBlockNumber;
        p.execTxHash = undefined;
        await saveProposal(p, born, false, expectedTx, snapshot);
      }
    }
  }
  if (swaps.length && snapshot) {
    swaps.sort((a, b) => Number(BigInt(a.tx.nonce) - BigInt(b.tx.nonce)));
    await applyMemberChanges(v, swaps, snapshot, born);
  }
  // 历史迁移永远排在活跃交易之后。每条记录独立读取，不复用失败的快照。
  const due = rows.filter(p => p.status === 'executed' && p.execTxHash && needsPaymentReview(p.execPayment) &&
    (p.paymentRetryAt ?? 0) <= Date.now()).slice(0, 4);
  for (const p of due) {
    checkWallet(born);
    await reviewSafePayment(p, net, born);
  }
}

async function reviewSafePayment(p: SafeProposal, net: Network, born: number) {
  let action: 'retry' | 'conflict' | 'verified' = 'retry';
  let payment: SafeProposal['execPayment'];
  let evidence: ChainSnapshot | undefined;
  try {
    const snapshot = await chainSnapshot(net);
    evidence = snapshot;
    if (p.execBlockNumber !== undefined && p.execBlockHash && BigInt(p.execBlockNumber) <= snapshot.head &&
        await snapshotRead(snapshot, () => canonicalHash(snapshot.net, BigInt(p.execBlockNumber!))) !== p.execBlockHash.toLowerCase()) {
      await verifySnapshot(snapshot);
      checkWallet(born);
      const outer = p.execPlanId && await get<Execution>(STORES.executions, p.execPlanId);
      checkWallet(born);
      if (outer && matchesExecution(p, outer)) {
        await saveExecution(outer, conflictRecovery('reorg'), snapshot);
      }
      throw new Error('CHAIN_REORG');
    }
    const receipt = await snapshotRead(snapshot, () => rpc.getReceipt(snapshot.net, p.execTxHash!));
    if (receipt) {
      const state = await receiptState(receipt, p.execTxHash!, snapshot);
      if (state !== 'included') {
        const valid = state === 'finalized' && receipt.blockHash?.toLowerCase() === p.execBlockHash?.toLowerCase() &&
          Number(BigInt(receipt.blockNumber)) === p.execBlockNumber && safeOutcome(p, receipt) === 'executed';
        if (state === 'failed' && p.execPlanId && receipt.blockHash?.toLowerCase() === p.execBlockHash?.toLowerCase()) {
          const outer = await get<Execution>(STORES.executions, p.execPlanId);
          if (outer?.status === 'finalized' && matchesExecution(p, outer)) {
            await saveExecution(outer, conflictRecovery('receipt'), snapshot);
          }
        }
        action = valid ? 'verified' : 'conflict';
        if (valid) payment = safePayment(p, receipt);
      }
    }
  } catch (error) {
    checkWallet(born);
    if (['INVALID_RECEIPT', 'CHAIN_REORG'].includes((error as Error).message)) action = 'conflict';
  }
  await update<SafeProposal[]>(STORES.kv, PROPOSALS, (rows = []) => {
    const row = rows.find(x => x.id === p.id);
    if (row?.status !== 'executed' || row.execPlanId !== p.execPlanId || row.execTxHash !== p.execTxHash ||
        row.execBlockHash !== p.execBlockHash || !needsPaymentReview(row.execPayment)) return rows;
    if (action === 'retry') {
      row.paymentRetryAt = Date.now() + 60_000;
    } else {
      delete row.paymentRetryAt;
      row.execPayment = payment;
      if (action === 'conflict') {
        row.status = 'executing';
        row.unverified = true;
        delete row.nonceConflict;
      }
    }
    return rows;
  }, born, evidence && action === 'verified' ? { guard: evidenceCommit(evidence) } : undefined);
}

// 按 Safe nonce 回放已确认的换成员事件，整批与同一个已确认区块的成员集合对账。
async function applyMemberChanges(v: Vault, swaps: SafeProposal[], snapshot: ChainSnapshot, born: number) {
  const owners = addressArray(await snapshotCall(snapshot, v.address, SAFE_SEL.getOwners as Hex));
  await verifySnapshot(snapshot);
  checkWallet(born);

  // 以数据库里的最新成员表为准。任一步失败都保留 executing，供下次轮询重试。
  const db = await openDb();
  const members = await new Promise<VaultMember[]>((resolve, reject) => {
    const tx = db.transaction(STORES.kv, 'readwrite', { durability: 'strict' });
    const kv = tx.objectStore(STORES.kv);
    const guard = evidenceCommit(snapshot)(tx);
    const proposalsRead = kv.get(PROPOSALS);
    const vaultsRead = kv.get(VAULTS);
    let next: VaultMember[];
    let error: unknown;
    tx.oncomplete = () => resolve(next);
    tx.onabort = () => reject(error ?? tx.error ?? new Error('SAFE_SYNC_ABORTED'));
    vaultsRead.onsuccess = () => {
      try {
        guard();
        checkWallet(born);
        const rows: SafeProposal[] = proposalsRead.result ?? [];
        const all: Vault[] = vaultsRead.result ?? [];
        const current = all.find(x => x.chainId === v.chainId && sameAddress(x.address, v.address));
        if (!current) throw new Error('UNKNOWN_VAULT');
        next = current.members;
        // 其他设备可能已同步最终成员。仍验证每条回执关联，但不重放中间成员。
        const synced = next.length === owners.length && owners.every(o => next.some(m => sameAddress(m.adapter, o)));
        if (synced) {
          // 从最终集合逆推，防止把仍为原成员的陈旧快照误作已同步。
          const adapters = new Set(owners.map(o => o.toLowerCase()));
          // 后续轮换的回执可能先到。已完成的后缀仅用于逆推，不能再次写入成员表。
          const suffix = rows.filter(x => x.chainId === v.chainId && sameAddress(x.vault, v.address) &&
            x.status === 'executed' && x.execBlockHash && !x.unverified && x.swap && BigInt(x.tx.nonce) > BigInt(swaps[0]!.tx.nonce));
          for (const p of [...swaps, ...suffix].sort((a, b) => Number(BigInt(b.tx.nonce) - BigInt(a.tx.nonce)))) {
            const old = p.swap!.old.toLowerCase();
            if (!adapters.delete(p.swap!.member.adapter.toLowerCase()) || adapters.has(old)) {
              throw new Error('SAFE_MEMBERS_STALE');
            }
            adapters.add(old);
          }
        }
        for (const p of swaps) {
          const swap = p.swap!;
          const row = rows.find(x => x.id === p.id && x.chainId === v.chainId && sameAddress(x.vault, v.address));
          if (row?.status !== 'executing' || row.execTxHash !== p.execTxHash || row.tx.nonce !== p.tx.nonce ||
              row.execPlanId !== p.execPlanId || !row.swap || !sameAddress(row.swap.old, swap.old) ||
              !sameAddress(row.swap.member.adapter, swap.member.adapter)) throw new Error('STALE_PROPOSAL');
          const member = row.swap.member;
          if (!synced && !next.some(m => sameAddress(m.adapter, swap.old) || sameAddress(m.adapter, member.adapter))) {
            throw new Error('SAFE_MEMBERS_STALE');
          }
          if (!synced) next = next.map(m => sameAddress(m.adapter, swap.old) ? member : m);
          row.execBlockHash = p.execBlockHash;
          row.execBlockNumber = p.execBlockNumber;
          row.status = 'executed';
          delete row.unverified;
        }
        if (next.length !== owners.length || !owners.every(o => next.some(m => sameAddress(m.adapter, o)))) {
          throw new Error('SAFE_MEMBERS_STALE');
        }
        current.members = next;
        kv.put(all, VAULTS);
        kv.put(rows, PROPOSALS);
      } catch (e) {
        error = e;
        tx.abort();
      }
    };
  });
  v.members = members;
  for (const p of swaps) if (p.execPlanId) notifyExecution(p.execPlanId);
  for (const { swap } of swaps) await audit('wallet-ui', 'safeMemberChanged', `${v.address} ${swap!.old} → ${swap!.member.adapter}`);
}

export async function safeList() {
  const all = await vaults();
  return {
    vaults: all,
    proposals: (await evidenceViews()).sort((a, b) => b.createdAt - a.createdAt).map(p => {
      const v = all.find(x => x.chainId === p.chainId && sameAddress(x.address, p.vault));
      const { signatures, ...view } = p;
      const valid = v && p.status === 'collecting' ? memberSignatures(p, v.members.map(m => m.adapter)) : signatures;
      return { ...view, signers: valid.map(s => s.owner) };
    }),
    supportedChains: Object.keys(SAFE_DEPLOYMENTS).map(Number),
    /** 钱包代币列表（确认窗口用来显示保险箱代币付款与额度的符号和小数位） */
    tokens: await tokens(),
  };
}

// ---------------------------------------------------------------------------
// 提案、签名、交换、执行
// ---------------------------------------------------------------------------

async function nextNonce(v: Vault, net: Network): Promise<bigint> {
  const chain = wordAt(await call(net, v.address, SAFE_SEL.nonce as Hex), 0);
  const pending = (await proposals()).filter((p) => sameAddress(p.vault, v.address) && p.chainId === v.chainId && ['collecting', 'executing'].includes(p.status)).map((p) => BigInt(p.tx.nonce));
  return pending.reduce((a, n) => (n + 1n > a ? n + 1n : a), chain);
}

export interface ProposeInput {
  vault: unknown;
  to: unknown;
  /** wei 十进制字符串 */
  value: unknown;
  data?: unknown;
  note?: unknown;
}

/** 创建提案，并请本机成员签名（打开确认窗口）。返回提案 ID 与签名结果的 Promise。 */
export async function propose(m: ProposeInput, source: RequestSource, extra?: Partial<SafeProposal>, nonce?: bigint): Promise<{ id: Hex; done: Promise<string> }> {
  const born = walletEpoch();
  const core = await loadCore();
  const v = await findVault(m.vault);
  const net = await netOf(v);
  if (!(await isDeployed(net, v.address))) throw new Error('VAULT_NOT_DEPLOYED');
  if (!isEvmAddress(m.to)) throw new Error('BAD_ADDRESS');
  const data = (m.data ?? '0x') as string;
  if (!isHex(data)) throw new Error('BAD_DATA');
  if (typeof m.value !== 'string' || !/^(0|[1-9][0-9]{0,77})$/.test(m.value)) throw new Error('AMOUNT_FORMAT');
  const tx: SafeTxJson = { to: core.evm_checksum_address(m.to), value: m.value, data: data as Hex, operation: 0, nonce: (nonce ?? (await nextNonce(v, net))).toString() };
  const id = core.safe_tx_hash(BigInt(v.chainId), v.address, JSON.stringify(tx)) as Hex;
  if ((await proposals()).some((x) => x.id === id)) throw new Error('DUPLICATE_PROPOSAL');
  const p: SafeProposal = { id, vault: v.address, networkId: v.networkId, chainId: v.chainId, tx, signatures: [], status: 'collecting', note: typeof m.note === 'string' ? m.note.slice(0, 500) : undefined, createdAt: Date.now(), requestedBy: source, ...extra };
  await checkSource(source, v.address, v.networkId);
  await saveProposal(p, born, true);
  await audit(sourceKey(source), 'safePropose', `${v.address} ${id} to=${tx.to} value=${tx.value}`);
  checkWallet(born);
  const { done } = await signProposal(id, source);
  return { id, done };
}

/** 本机成员对提案签名：生成成员签名计划并打开确认窗口。 */
/** 保险箱付款提案：原生币或代币（十进制金额，由确定性代码换算）。 */
export async function proposePayment(m: { vault: unknown; to: unknown; amount: unknown; token?: unknown; note?: unknown }, source: RequestSource): Promise<{ id: Hex; done: Promise<string>; token: VaultToken }> {
  const born = walletEpoch();
  const v = await findVault(m.vault);
  if (!isEvmAddress(m.to)) throw new Error('BAD_ADDRESS');
  if (typeof m.amount !== 'string') throw new Error('AMOUNT_FORMAT');
  const t = await vaultToken(v, m.token);
  const amt = parseUnits(m.amount, t.decimals);
  if (amt <= 0n) throw new Error('AMOUNT_ZERO');
  const note = typeof m.note === 'string' ? m.note : undefined;
  checkWallet(born);
  const r = t.native
    ? await propose({ vault: v.address, to: m.to, value: amt.toString(), data: '0x', note }, source)
    : await propose({ vault: v.address, to: t.address, value: '0', data: encodeTransfer(m.to, amt), note }, source);
  return { ...r, token: t };
}

export async function signProposal(id: unknown, source: RequestSource = { kind: 'wallet-ui', origin: 'extension' }): Promise<{ planId: string; done: Promise<string> }> {
  const born = walletEpoch();
  const p = (await proposals()).find((x) => x.id === id);
  if (!p) throw new Error('UNKNOWN_PROPOSAL');
  if (p.status !== 'collecting') throw new Error('PROPOSAL_NOT_OPEN');
  const v = await findVault(p.vault, p.chainId);
  const mine = myMembers(v);
  if (!mine.length) throw new Error('NOT_A_MEMBER');
  const me = mine.find((m) => !p.signatures.some((s) => sameAddress(s.owner, m.adapter)));
  if (!me) throw new Error('ALREADY_SIGNED');
  await ownerAuthority(p, v, born);
  return withPendingSlot(source, async () => {
    const core = await loadCore();
    const planId = crypto.randomUUID();
    const expiresAt = nowSec() + PLAN_TTL_SEC;
    const body = { planId, revision: 1, chainId: v.chainId, safe: v.address, ownerIndex: me.ownerIndex!, hybrid: me.hybrid, tx: p.tx, expiresAt, policyVersion: POLICY_VERSION };
    const digest = core.safe_owner_plan_digest(JSON.stringify(body)) as Hex;
    const accs = await accounts();
    const plan: SafeOwnerPlan = {
      kind: 'safe-owner',
      planId,
      revision: 1,
      networkId: v.networkId,
      chainId: v.chainId,
      accountIndex: accs[0]?.index ?? 0,
      from: v.address,
      expiresAt,
      policyVersion: POLICY_VERSION,
      digest,
      requestedBy: source,
      note: p.note,
      createdAt: Date.now(),
      status: 'awaiting',
      safe: v.address,
      ownerIndex: me.ownerIndex!,
      hybrid: me.hybrid,
      tx: p.tx,
      safeTxHash: p.id,
      proposalId: p.id,
    };
    await stagePlan(plan, born);
    const { done } = await openConfirm(plan, born);
    return { planId, done };
  });
}

/** 确认窗口批准后：签名器核验批准并签名，签名经链上 isValidSignature 验证后加入提案。 */
export async function approveSafe(p: SafeOwnerPlan, proof: object): Promise<{ signature: Hex }> {
  const born = walletEpoch();
  const v = await findVault(p.safe, p.chainId);
  const me = v.members.find((m) => m.ownerIndex === p.ownerIndex);
  if (!me) throw new Error('NOT_A_MEMBER');
  const proposal = (await proposals()).find(x => x.id === p.proposalId);
  if (!proposal || proposal.id !== p.safeTxHash || me.hybrid !== p.hybrid ||
      JSON.stringify(proposal.tx) !== JSON.stringify(p.tx)) throw new Error('STALE_PROPOSAL');
  await ownerAuthority(proposal, v, born);
  checkWallet(born);
  const approval = { planId: p.planId, planRevision: p.revision, planDigest: p.digest, chainId: p.chainId, maxFeeWei: '0', expiresAt: p.expiresAt, proof };
  const plan = { planId: p.planId, revision: p.revision, chainId: p.chainId, safe: p.safe, ownerIndex: p.ownerIndex, hybrid: p.hybrid, tx: p.tx, expiresAt: p.expiresAt, policyVersion: p.policyVersion };
  const r = await signer<{ signature: Hex; authRecord: string }>({ op: 'signSafe', plan, approval, now: nowSec() });
  checkWallet(born);
  if (r.authRecord) await kvSet(KV.authenticator, r.authRecord);
  checkWallet(born);
  await addSignature(p.proposalId, me.adapter, r.signature, p);
  return { signature: r.signature };
}

async function addSignature(id: Hex, owner: string, signature: Hex, plan?: SafeOwnerPlan) {
  const born = walletEpoch();
  const p = (await proposals()).find((x) => x.id === id);
  if (!p) throw new Error('UNKNOWN_PROPOSAL');
  const v = await findVault(p.vault, p.chainId);
  const adapter = v.members.find(x => sameAddress(x.adapter, owner))?.adapter;
  if (!adapter) throw new Error('NOT_A_MEMBER');
  const data = (await loadCore()).safe_is_valid_signature_calldata(id, signature) as Hex;
  await ownerAuthority(p, v, born, { adapter, data });
  checkWallet(born);
  const merge = (all: SafeProposal[] = []) => {
    const current = all.find(x => x.id === id);
    if (!current) throw new Error('UNKNOWN_PROPOSAL');
    if (current.status !== 'collecting') throw new Error('PROPOSAL_NOT_OPEN');
    if (current.chainId !== p.chainId || !sameAddress(current.vault, p.vault) ||
        JSON.stringify(current.tx) !== JSON.stringify(p.tx)) throw new Error('STALE_PROPOSAL');
    if (!current.signatures.some(s => sameAddress(s.owner, owner))) {
      current.signatures.push({ owner: adapter, signature });
      if (current.service) current.service.synced = false;
    }
    return all;
  };
  if (plan) await finishPlan(plan, 'approved', { key: PROPOSALS, apply: rows => merge(rows as SafeProposal[]) });
  else await update(STORES.kv, PROPOSALS, merge, born);
  checkWallet(born);
  void pushToService(v, p.id).catch(() => {});
}

// ---------------------------------------------------------------------------
// Safe 官方交易服务同步
// ---------------------------------------------------------------------------

async function serviceOn(v: Vault): Promise<boolean> {
  return hasService(v.chainId) && (await getSettings()).safeServiceSync;
}

/** 推送一笔提案（失败只记录原因，不影响本机流程；下次刷新时重试）。 */
async function pushToService(v: Vault, id: Hex) {
  const born = walletEpoch();
  if (!(await serviceOn(v))) return;
  const p = (await proposals()).find((x) => x.id === id);
  if (!p || p.status !== 'collecting' || p.signatures.length === 0) return;
  let service: SafeProposal['service'];
  try {
    checkWallet(born);
    await pushProposal(v, p);
    service = { synced: true, at: Date.now() };
  } catch (e) {
    service = { synced: false, at: Date.now(), error: String((e as Error).message ?? e).slice(0, 200) };
  }
  const cur = (await proposals()).find((x) => x.id === id);
  if (cur) {
    cur.service = service;
    await saveProposal(cur, born);
  }
}

const lastPull = new Map<string, number>();

/** 拉取服务端的待签交易与签名：本机重新计算哈希核对，签名逐个链上验证后合并；再推送本机未同步的提案。 */
async function syncService(v: Vault, nonce: bigint, born: number) {
  checkWallet(born);
  if (!(await serviceOn(v))) return;
  const key = `${born}:${v.chainId}:${v.address.toLowerCase()}`;
  if (Date.now() - (lastPull.get(key) ?? 0) < 8_000) return;
  lastPull.set(key, Date.now());
  const core = await loadCore();
  let remote: Awaited<ReturnType<typeof pullPending>> = [];
  try {
    remote = await pullPending(v, nonce);
  } catch {
    return; // 服务不可用：本机流程照常
  }
  for (const r of remote) {
    checkWallet(born);
    const id = core.safe_tx_hash(BigInt(v.chainId), v.address, JSON.stringify(r.tx)) as Hex;
    if (id.toLowerCase() !== r.safeTxHash.toLowerCase()) continue; // 服务返回的哈希与内容不符：丢弃
    let p = (await proposals()).find((x) => x.id === id);
    if (!p) {
      p = { id, vault: v.address, networkId: v.networkId, chainId: v.chainId, tx: { ...r.tx, to: core.evm_checksum_address(r.tx.to) }, signatures: [], status: 'collecting', note: r.note, createdAt: Date.now(), requestedBy: { kind: 'wallet-ui', origin: 'safe-service', label: tr('Safe 交易服务') }, service: { synced: true, at: Date.now() } };
      await saveProposal(p, born, true);
      await audit('wallet-ui', 'safeServicePull', `${v.address} ${id} nonce=${r.tx.nonce}`);
    }
    for (const s of r.signatures) {
      if (p.signatures.some((x) => sameAddress(x.owner, s.owner))) continue;
      if (!v.members.some(m => sameAddress(m.adapter, s.owner))) continue;
      checkWallet(born);
      await addSignature(id, s.owner, s.signature).catch(() => undefined); // 链上验证不过的签名直接丢弃
      p = (await proposals()).find((x) => x.id === id)!;
    }
  }
  for (const p of await proposals()) {
    checkWallet(born);
    if (sameAddress(p.vault, v.address) && p.chainId === v.chainId && p.status === 'collecting' && p.signatures.length > 0 && !p.service?.synced) await pushToService(v, p.id);
  }
}

/** 手动立即同步（界面“同步”按钮）。 */
export async function serviceSync(address: unknown) {
  const born = walletEpoch();
  const v = await findVault(address);
  if (!hasService(v.chainId)) throw new Error('SAFE_SERVICE_UNSUPPORTED');
  const net = await netOf(v);
  lastPull.delete(`${v.chainId}:${v.address.toLowerCase()}`);
  const nonce = wordAt(await call(net, v.address, SAFE_SEL.nonce as Hex), 0);
  await syncService(v, nonce, born);
  return { indexed: await isIndexed(v).catch(() => false) };
}

/** 保险箱在 Safe 官方服务与网页上的状态。 */
async function serviceInfo(v: Vault) {
  return { supported: hasService(v.chainId), enabled: await serviceOn(v), webUrl: safeWebUrl(v.chainId, v.address), queueUrl: safeQueueUrl(v.chainId, v.address), membersUrl: safeMembersUrl(v.chainId, v.address) };
}

async function chainOwners(v: Vault): Promise<string[]> {
  return addressArray(await call(await netOf(v), v.address, SAFE_SEL.getOwners as Hex));
}

async function currentAuthority(snapshot: ChainSnapshot, p: SafeProposal, v: Vault, owners: string[], threshold: number,
    born: number, queued: boolean, verify?: { adapter: string; data: Hex }) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const stable = await snapshotRead(snapshot, async () => {
      const head = await rpc.blockNumber(snapshot.net);
      if (head < snapshot.head) throw new Error('CHAIN_REORG');
      const hash = await canonicalHash(snapshot.net, head);
      const [members, limit, nonce] = await Promise.all([SAFE_SEL.getOwners, SAFE_SEL.getThreshold, SAFE_SEL.nonce]
        .map(data => snapshotCall(snapshot, v.address, data as Hex, toQuantity(head))));
      if (!sameSet(owners, addressArray(members!)) || wordAt(limit!, 0) !== BigInt(threshold)) throw new Error('OWNERS_MISMATCH');
      const spent = wordAt(nonce!, 0);
      if (queued ? BigInt(p.tx.nonce) < spent : BigInt(p.tx.nonce) !== spent) throw new Error('SAFE_NONCE_MISMATCH');
      if (verify && !isMagic(await snapshotCall(snapshot, verify.adapter, verify.data, toQuantity(head)))) throw new Error('SIGNATURE_INVALID');
      if (await canonicalHash(snapshot.net, head) !== hash) throw new Error('CHAIN_REORG');
      return await rpc.blockNumber(snapshot.net) === head;
    });
    if (stable) break;
    if (attempt === 1) throw new Error('CHAIN_REORG');
  }
  checkWallet(born);
}

async function ownerAuthority(p: SafeProposal, v: Vault, born: number, verify?: { adapter: string; data: Hex }) {
  if (p.status !== 'collecting') throw new Error('PROPOSAL_NOT_OPEN');
  const core = await loadCore();
  const net = await netOf(v);
  if (net.chainId !== v.chainId || p.chainId !== v.chainId || !sameAddress(p.vault, v.address) ||
      core.safe_tx_hash(BigInt(v.chainId), v.address, JSON.stringify(p.tx)).toLowerCase() !== p.id.toLowerCase()) throw new Error('STALE_PROPOSAL');
  const snapshot = await chainSnapshot(net);
  await currentAuthority(snapshot, p, v, v.members.map(m => m.adapter), v.threshold, born, true, verify);
}

/** 导出待签包（文本）：保险箱成员表、Safe 交易、已有签名。 */
export async function exportProposal(id: unknown): Promise<{ text: string }> {
  const p = (await proposals()).find((x) => x.id === id);
  if (!p) throw new Error('UNKNOWN_PROPOSAL');
  const v = await findVault(p.vault, p.chainId);
  const pkg = {
    type: PACKAGE_TYPE,
    v: 1,
    chainId: v.chainId,
    vault: { address: v.address, label: v.label, threshold: v.threshold, members: v.members.map(({ ownerIndex: _, ...m }) => m) },
    tx: p.tx,
    note: p.note,
    signatures: p.signatures,
  };
  await audit('wallet-ui', 'safeExport', `${v.address} ${p.id} sigs=${p.signatures.length}`);
  return { text: JSON.stringify(pkg) };
}

/**
 * 导入待签包（来自其他成员）：保险箱未知时登记（核对链上所有者与适配器绑定、找出本机对应的成员），
 * 提案哈希由本机重新计算，每个签名都在链上验证后才合并。
 */
function sameSet(a: string[], b: string[]) {
  return a.map(x => x.toLowerCase()).sort().join() === b.map(x => x.toLowerCase()).sort().join();
}

async function syncIdentityThreshold(v: Vault, threshold: number, born: number) {
  if (threshold === v.threshold) return;
  await update<Vault[]>(STORES.kv, VAULTS, (all = []) => {
    const row = all.find(x => x.chainId === v.chainId && sameAddress(x.address, v.address));
    if (!row || !sameSet(row.members.map(m => m.adapter), v.members.map(m => m.adapter)) ||
        row.threshold !== v.threshold && row.threshold !== threshold) throw new Error('OWNERS_MISMATCH');
    row.threshold = threshold;
    return all;
  }, born);
  v.threshold = threshold;
}

export async function confirmedVaultIdentity(net: Network, address: string) {
  const born = walletEpoch();
  const snapshot = await chainSnapshot(net);
  const tag = toQuantity(snapshot.height);
  const [members, limit] = await Promise.all([SAFE_SEL.getOwners, SAFE_SEL.getThreshold].map(data =>
    snapshotCall(snapshot, address, data as Hex, tag))).catch(error => { checkWallet(born); throw error; });
  await verifySnapshot(snapshot);
  checkWallet(born);
  const owners = addressArray(members!);
  const threshold = Number(wordAt(limit!, 0));
  if (!Number.isSafeInteger(threshold) || threshold < 1 || threshold > owners.length) {
    coolDown(snapshot);
    throw new Error('BAD_THRESHOLD');
  }
  return { snapshot, owners, threshold };
}

export async function importProposal(text: unknown): Promise<{ id: Hex | null; vault: string; signatures: number; mine: boolean }> {
  const born = walletEpoch();
  if (typeof text !== 'string' || text.length > 200_000) throw new Error('PACKAGE_FORMAT');
  let o: any;
  try {
    o = JSON.parse(text);
  } catch {
    throw new Error('PACKAGE_FORMAT');
  }
  if (o?.type !== PACKAGE_TYPE || o.v !== 1 || !o.vault || !Array.isArray(o.vault.members) || o.tx === undefined || !Array.isArray(o.signatures)) throw new Error('PACKAGE_FORMAT');
  const core = await loadCore();
  const net = (await allNetworks()).find((n) => n.chainId === Number(o.chainId));
  if (!net) throw new Error('UNKNOWN_NETWORK');
  const d = deploymentFor(net.chainId);
  if (!isEvmAddress(o.vault.address)) throw new Error('PACKAGE_FORMAT');
  let v = (await vaults()).find((x) => sameAddress(x.address, o.vault.address) && x.chainId === net.chainId);
  const { snapshot, owners, threshold } = await confirmedVaultIdentity(net, o.vault.address);
  // 未登记的保险箱，或本机记录已落后于链上成员（其他成员执行了换人/升级）：按待签包里的成员公钥重建，
  // 每个适配器地址都由公钥重新推算，且成员集合必须与链上 getOwners 完全一致
  if (!v || !sameSet(owners, v.members.map((m) => m.adapter))) {
    if (o.vault.members.length !== 3 && o.vault.members.length !== 4) throw new Error('PACKAGE_FORMAT');
    const members: VaultMember[] = [];
    for (const m of o.vault.members) {
      const pub = await parseMember(JSON.stringify({ type: MEMBER_TYPE, v: 1, ecdsa: m.ecdsa, mldsaPk: m.mldsaPk }));
      const hybrid = m.hybrid !== false;
      const ad = await snapshotRead(snapshot, () => adapterAddress(snapshot.net, d, hybrid ? pub.ecdsa : null, pub.mldsaPk, toQuantity(snapshot.height)));
      if (!isEvmAddress(m.adapter) || !sameAddress(ad.address, m.adapter)) throw new Error('ADAPTER_MISMATCH');
      const old = v?.members.find((x) => sameAddress(x.ecdsa, pub.ecdsa) && x.mldsaPk.toLowerCase() === pub.mldsaPk.toLowerCase());
      members.push({ role: old?.role ?? (typeof m.role === 'string' ? m.role.slice(0, 4) : '?'), adapter: ad.address, ecdsa: pub.ecdsa, mldsaPk: pub.mldsaPk, fingerprint: pub.fingerprint, hybrid, ownerIndex: old?.ownerIndex });
    }
    if (!sameSet(owners, members.map((m) => m.adapter))) throw new Error('OWNERS_MISMATCH');
    let found: { index: number | null; ecdsa?: string } = { index: null };
    if (!members.some((m) => m.ownerIndex !== undefined)) {
      found = await signer<{ index: number | null; ecdsa?: string }>({ op: 'safeFindMember', ecdsa: members.map((m) => m.ecdsa), max: MAX_MEMBER_SEARCH });
      const mine = found.index !== null ? members.find((m) => sameAddress(m.ecdsa, found.ecdsa!)) : undefined;
      if (mine) mine.ownerIndex = found.index!;
    }
    const resync = !!v;
    v = {
      address: core.evm_checksum_address(o.vault.address),
      networkId: net.id,
      chainId: net.chainId,
      label: v?.label ?? (typeof o.vault.label === 'string' ? o.vault.label.slice(0, 40) : tr('导入的保险箱')),
      // 以链上为准；不在允许范围内的组合由自检标红，不在导入时拒绝（否则无法打开旧保险箱把资产转走）
      threshold,
      members,
      saltNonce: v?.saltNonce ?? '0',
      createdAt: v?.createdAt ?? Date.now(),
    };
    // 用备份文件登记的保险箱：用户手里已经有这份文件，不再要求备份；经待签包加入或成员变更后的同步仍要求备份
    if (o.tx === null) v.backup = { at: Date.now(), key: vaultBackupKey(v) };
    await verifySnapshot(snapshot);
    await saveVault(v, born);
    await audit('wallet-ui', resync ? 'safeResyncMembers' : 'safeImportVault', `${v.address} member=${members.find((m) => m.ownerIndex !== undefined)?.role ?? 'none'}`);
  } else {
    await syncIdentityThreshold(v, threshold, born);
  }
  // 只有保险箱信息（没有交易）：登记完即可
  if (o.tx === null) return { id: null, vault: v.address, signatures: 0, mine: !!myMember(v) };
  const t = o.tx;
  if (!t || !isEvmAddress(t.to) || typeof t.value !== 'string' || !isHex(t.data) || (t.operation !== 0 && t.operation !== 1) || typeof t.nonce !== 'string') throw new Error('PACKAGE_FORMAT');
  const tx: SafeTxJson = { to: core.evm_checksum_address(t.to), value: t.value, data: t.data, operation: t.operation, nonce: t.nonce };
  const id = core.safe_tx_hash(BigInt(v.chainId), v.address, JSON.stringify(tx)) as Hex;
  let p = (await proposals()).find((x) => x.id === id);
  if (!p) {
    p = { id, vault: v.address, networkId: v.networkId, chainId: v.chainId, tx, signatures: [], status: 'collecting', note: typeof o.note === 'string' ? o.note.slice(0, 500) : undefined, createdAt: Date.now(), requestedBy: { kind: 'wallet-ui', origin: 'import', label: tr('导入的待签包') } };
    await saveProposal(p, born, true);
  }
  for (const s of o.signatures.slice(0, 5)) {
    if (!isEvmAddress(s?.owner) || !isHex(s?.signature)) throw new Error('PACKAGE_FORMAT');
    if (p.signatures.some((x) => sameAddress(x.owner, s.owner))) continue;
    checkWallet(born);
    await addSignature(id, s.owner, s.signature);
  }
  const fresh = (await proposals()).find((x) => x.id === id)!;
  await audit('wallet-ui', 'safeImport', `${v.address} ${id} sigs=${fresh.signatures.length}`);
  return { id, vault: v.address, signatures: fresh.signatures.length, mine: !!myMember(v) };
}

interface SafeAuthorization {
  snapshot: ChainSnapshot;
  threshold: number;
  signatures: SafeProposal['signatures'];
}

function memberSignatures(p: SafeProposal, owners: string[]) {
  const allowed = new Set(owners.map(o => o.toLowerCase()));
  return p.signatures.filter(s => isEvmAddress(s.owner) && isHex(s.signature) && allowed.delete(s.owner.toLowerCase()));
}

async function safeAuthorization(p: SafeProposal, v: Vault, born: number, current?: string): Promise<SafeAuthorization> {
  if ((await getAll<Execution>(STORES.executions)).some(e => e.planId !== current && attemptFor(e, p) && blocksRetry(e))) throw new Error('PROPOSAL_NOT_OPEN');
  const net = await netOf(v);
  if (net.chainId !== v.chainId) throw new Error('CHAIN_ID_MISMATCH');
  const { snapshot, owners, threshold } = await confirmedVaultIdentity(net, v.address);
  checkWallet(born);
  if (!sameSet(owners, v.members.map(m => m.adapter))) throw new Error('OWNERS_MISMATCH');
  await syncIdentityThreshold(v, threshold, born);
  if (p.signatures.length < threshold) throw new Error('NOT_ENOUGH_SIGNATURES');
  const [members, limit, nonce] = await Promise.all([SAFE_SEL.getOwners, SAFE_SEL.getThreshold, SAFE_SEL.nonce]
    .map(data => snapshotCall(snapshot, v.address, data as Hex, 'latest')));
  await verifySnapshot(snapshot);
  checkWallet(born);
  if (!sameSet(owners, addressArray(members!)) || wordAt(limit!, 0) !== BigInt(threshold)) throw new Error('OWNERS_MISMATCH');
  if (BigInt(p.tx.nonce) !== wordAt(nonce!, 0)) throw new Error('SAFE_NONCE_MISMATCH');
  const candidates = memberSignatures(p, owners);
  if (candidates.length < threshold) throw new Error('NOT_ENOUGH_SIGNATURES');
  const core = await loadCore();
  const hash = core.safe_tx_hash(BigInt(v.chainId), v.address, JSON.stringify(p.tx));
  if (hash.toLowerCase() !== p.id.toLowerCase()) throw new Error('STALE_PROPOSAL');
  const signatures: SafeProposal['signatures'] = [];
  for (const sig of candidates) {
    const data = core.safe_is_valid_signature_calldata(p.id, sig.signature) as Hex;
    if (isMagic(await snapshotCall(snapshot, sig.owner, data))) signatures.push(sig);
    if (signatures.length === threshold) break;
  }
  await verifySnapshot(snapshot);
  checkWallet(born);
  if (signatures.length < threshold) throw new Error('SIGNATURE_INVALID');
  // ERC-1271 验签可能耗时。对同一最新区块复读授权，并确认读取期间头部未被替换。
  await currentAuthority(snapshot, p, v, owners, threshold, born, false);
  return { threshold, signatures, snapshot };
}

export async function validateSafePayment(id: Hex, to: string, chainId: number, data: Hex, current?: Execution) {
  const born = walletEpoch();
  const p = (await proposals()).find(x => x.id === id && x.chainId === chainId && sameAddress(x.vault, to));
  if (!p || (current ? p.status !== 'executing' || p.rebroadcastHeld || p.unverified || p.execPlanId !== current.planId ||
      p.execTxHash !== current.txHash : p.status !== 'collecting')) throw new Error('PROPOSAL_NOT_OPEN');
  const v = await findVault(to, chainId);
  const auth = await safeAuthorization(p, v, born, current?.planId);
  const core = await loadCore();
  const sigs = core.safe_encode_signatures(JSON.stringify(auth.signatures));
  if (core.safe_exec_calldata(JSON.stringify(p.tx), sigs) !== data) throw new Error('STALE_PROPOSAL');
  await verifySnapshot(auth.snapshot);
  return auth.snapshot;
}

// 旧记录只有外层成功且内部失败时，额外核实 Safe nonce 和执行区块。
export async function confirmedFailure(e: Execution, net: Network) {
  const p = (await proposals()).find(row => attemptFor(e, row));
  if (!p || p.status !== 'failed' || p.unverified || !p.execPlanId || !p.execTxHash) return;
  const prior = await get<Execution>(STORES.executions, p.execPlanId);
  if (!prior || prior.status !== 'finalized' || !matchesExecution(p, prior) || !attemptFor(prior, p)) return;
  const height = BigInt(prior.blockNumber!);
  const snapshot = await chainSnapshot(net, 'history', height);
  const nonce = wordAt(await snapshotCall(snapshot, p.vault, SAFE_SEL.nonce as Hex), 0);
  if (nonce <= BigInt(p.tx.nonce) || await canonicalHash(snapshot.net, height) !== prior.blockHash?.toLowerCase()) return;
  await verifySnapshot(snapshot);
  return { planId: prior.planId, txHash: prior.txHash, blockHash: prior.blockHash };
}

/** 凑齐门限后由普通账户发出 execTransaction。 */
export async function executeProposal(id: unknown, payerIndex: unknown): Promise<{ planId: string }> {
  const born = walletEpoch();
  const core = await loadCore();
  const p = (await proposals()).find((x) => x.id === id);
  if (!p) throw new Error('UNKNOWN_PROPOSAL');
  const v = await findVault(p.vault, p.chainId);
  if (p.status !== 'collecting') throw new Error('PROPOSAL_NOT_OPEN');
  const auth = await safeAuthorization(p, v, born);
  const sigs = core.safe_encode_signatures(JSON.stringify(auth.signatures));
  const data = core.safe_exec_calldata(JSON.stringify(p.tx), sigs) as Hex;
  checkWallet(born);
  const { planId } = await proposeTx({
    safeProposalId: p.id,
    networkId: v.networkId,
    accountIndex: Number(payerIndex),
    to: v.address,
    value: 0n,
    data,
    source: { kind: 'wallet-ui', origin: 'extension', label: v.label },
    note: tr('执行保险箱交易 nonce {nonce}（{length}/{threshold} 签名已链上验证）', { nonce: p.tx.nonce, length: auth.signatures.length, threshold: auth.threshold }),
  });
  return { planId };
}

// ---------------------------------------------------------------------------
// 成员与门限管理（全部走 2-of-3 提案，执行后立即生效）
// ---------------------------------------------------------------------------

export async function manage(m: { vault: unknown; kind: unknown; member?: unknown; old?: unknown; payerIndex?: unknown; threshold?: unknown }): Promise<{ id: Hex }> {
  const born = walletEpoch();
  // 用户决定（2026-12-08）：验签合约审计前，主网不开放“升级为纯 ML-DSA”（混合期多一层 ECDSA 兜住验签合约的缺陷）
  const core = await loadCore();
  const v = await findVault(m.vault);
  const d = deploymentFor(v.chainId);
  const net = await netOf(v);
  const src: RequestSource = { kind: 'wallet-ui', origin: 'extension', label: v.label };
  const go = async (to: string, data: Hex, note: string, extra?: Partial<SafeProposal>) => {
    checkWallet(born);
    const { id, done } = await propose({ vault: v.address, to, value: '0', data, note }, src, extra);
    done.catch(() => {});
    return { id };
  };
  switch (m.kind) {
    case 'changeThreshold': {
      const t = validThreshold(m.threshold, v.members.length);
      if (t === v.threshold) throw new Error('THRESHOLD_UNCHANGED');
      // changeThreshold(uint256)
      return go(v.address, encode('0x694e80c3', BigInt(t)), tr('修改门限：{threshold}/{length} → {t}/{length2}', { threshold: v.threshold, length: v.members.length, t, length2: v.members.length }));
    }
    case 'toPure':
    case 'rotate':
    case 'replace': {
      // toPure：本机成员换成同一 ML-DSA 公钥的纯适配器；
      // rotate：本机成员换成本钱包新派生的一把成员密钥（轮换密钥，类型保持不变）；
      // replace：用新成员公钥替换指定成员（恢复丢失设备、换人）
      if (m.kind === 'toPure' && !isTestNetwork(net)) throw new Error('PURE_DISABLED_MAINNET');
      const oldM = m.kind === 'replace' ? v.members.find((x) => typeof m.old === 'string' && sameAddress(x.adapter, m.old)) : typeof m.old === 'string' ? myMembers(v).find((x) => sameAddress(x.adapter, m.old as string)) : myMember(v);
      if (!oldM) throw new Error('NOT_A_MEMBER');
      if (m.kind === 'toPure' && !oldM.hybrid) throw new Error('ALREADY_PURE');
      const newIndex = m.kind === 'rotate' ? await nextOwnerIndex() : undefined;
      const pub = m.kind === 'toPure' ? { ecdsa: oldM.ecdsa, mldsaPk: oldM.mldsaPk, fingerprint: oldM.fingerprint } : m.kind === 'rotate' ? await ownerPublic(newIndex!) : await parseMember(m.member);
      const hybrid = m.kind === 'toPure' ? false : m.kind === 'rotate' ? oldM.hybrid : true;
      // 新成员的 ECDSA 与 ML-DSA 公钥都不能和其余成员重复，否则一人可占两席（审计 PQ-04）
      assertDistinctKeys([...v.members.filter((x) => x !== oldM), { ecdsa: pub.ecdsa, mldsaPk: pub.mldsaPk }]);
      const ad = await adapterAddress(net, d, hybrid ? pub.ecdsa : null, pub.mldsaPk);
      if (v.members.some((x) => sameAddress(x.adapter, ad.address))) throw new Error('DUPLICATE_MEMBER');
      if (!(await isDeployed(net, ad.address))) {
        checkWallet(born);
        const { done } = await proposeTx({ networkId: v.networkId, accountIndex: Number(m.payerIndex ?? 0), to: d.ownerFactory, value: 0n, data: ad.data, source: src, note: tr('部署新的 PQ 所有者适配器（{0}，指纹 {fingerprint}）', { 0: hybrid ? tr('混合') : tr('纯 ML-DSA'), fingerprint: pub.fingerprint }) });
        await done;
        await waitCode(walletContext(born), net, ad.address);
      }
      const owners = addressArray(await call(net, v.address, SAFE_SEL.getOwners as Hex));
      const i = owners.findIndex((o) => sameAddress(o, oldM.adapter));
      if (i < 0) throw new Error('OWNERS_MISMATCH');
      const prev = i === 0 ? SENTINEL : owners[i - 1]!;
      const member: VaultMember = { ...oldM, adapter: ad.address, ecdsa: pub.ecdsa, mldsaPk: pub.mldsaPk as Hex, fingerprint: pub.fingerprint, hybrid, ownerIndex: m.kind === 'toPure' ? oldM.ownerIndex : m.kind === 'rotate' ? newIndex : undefined, role: m.kind === 'replace' ? `${oldM.role}′` : oldM.role };
      const note = m.kind === 'toPure' ? tr('成员 {role} 升级为纯 ML-DSA 适配器', { role: oldM.role }) : m.kind === 'rotate' ? tr('轮换成员 {role} 的密钥（旧指纹 {fingerprint} → 新指纹 {fingerprint2}）', { role: oldM.role, fingerprint: oldM.fingerprint, fingerprint2: pub.fingerprint }) : tr('替换成员 {role}（新指纹 {fingerprint}）', { role: oldM.role, fingerprint: pub.fingerprint });
      return go(v.address, core.safe_call_data('swapOwner', JSON.stringify([prev, oldM.adapter, ad.address])) as Hex, note, { swap: { old: oldM.adapter, member } });
    }
    default:
      throw new Error('BAD_KIND');
  }
}

/**
 * 作废一笔待签提案（整体审计 LK-05）：发起一笔同序号的空交易（保险箱给自己转 0），凑齐门限执行后，
 * 原提案的序号被占用、再也不能执行，后面的提案也不再被它卡住。这是 Safe 的标准做法。
 */
export async function rejectProposal(id: unknown): Promise<{ id: Hex; done: Promise<string> }> {
  const born = walletEpoch();
  const p = (await proposals()).find((x) => x.id === id);
  if (!p) throw new Error('UNKNOWN_PROPOSAL');
  if (p.status !== 'collecting') throw new Error('PROPOSAL_NOT_PENDING');
  if (isRejection(p)) throw new Error('ALREADY_REJECTION');
  const v = await findVault(p.vault, p.chainId);
  const net = await netOf(v);
  const chain = wordAt(await call(net, v.address, SAFE_SEL.nonce as Hex), 0);
  if (BigInt(p.tx.nonce) < chain) throw new Error('SAFE_NONCE_MISMATCH');
  checkWallet(born);
  return propose({ vault: v.address, to: v.address, value: '0', data: '0x', note: tr('作废序号 {nonce} 的提案（空交易）', { nonce: p.tx.nonce }) }, { kind: 'wallet-ui', origin: 'extension', label: v.label }, undefined, BigInt(p.tx.nonce));
}

/** 作废用的空交易：保险箱给自己转 0、无数据。 */
export function isRejection(p: { vault: string; tx: SafeTxJson }): boolean {
  return sameAddress(p.tx.to, p.vault) && p.tx.value === '0' && p.tx.data === '0x' && p.tx.operation === 0;
}

/**
 * 导出保险箱信息（整体审计 LK-07）：地址、门限、各成员公钥与适配器，全是公开信息。和恢复助记词放在一起保存，
 * 设备全丢、其他成员也联系不上时，用它在新钱包里重建保险箱记录（成员集合仍以链上 getOwners 核对）。
 */
export async function exportVault(address: unknown): Promise<{ text: string; revision: string }> {
  const v = await findVault(address);
  await audit('wallet-ui', 'safeExportVault', v.address);
  return { text: vaultBackupText(v), revision: backupRevision(v) };
}

/** 本机全部保险箱的备份文本（放进加密的完整备份文件，恢复时逐个按链上成员核对后登记）。 */
export async function allVaultBackups(): Promise<string[]> {
  return (await vaults()).map(vaultBackupText);
}

export function vaultBackupText(v: Vault): string {
  const body = {
    [tr('说明')]: tr('抗量子保险箱备份 · {label} · {address} · 门限 {threshold}/{length}', { label: v.label, address: v.address, threshold: v.threshold, length: v.members.length }),
    // 说明与恢复步骤跟随界面语言；导入时不读这两项
    [tr('恢复步骤')]: vaultRecoverySteps(),
    type: PACKAGE_TYPE,
    v: 1,
    chainId: v.chainId,
    exportedAt: new Date().toISOString(),
    vault: { address: v.address, label: v.label, threshold: v.threshold, members: v.members.map(({ ownerIndex: _, ...m }) => m) },
    tx: null,
    signatures: [],
  };
  return JSON.stringify(body, null, 1);
}

/** 用户确认已把备份文件保存好（界面在保存文件之后才允许调用）。成员变更后标记自动失效。 */
function backupRevision(v: Vault) {
  return JSON.stringify([v.chainId, v.address, v.threshold, vaultBackupKey(v)]);
}

export async function markBackedUp(address: unknown, revision: unknown): Promise<{ ok: true }> {
  const born = walletEpoch();
  const v = await findVault(address);
  if (revision !== backupRevision(v)) throw new Error('BACKUP_CHANGED');
  let marked = false;
  await update<Vault[]>(STORES.kv, VAULTS, (all = []) => all.map(current => {
    if (revision !== backupRevision(current)) return current;
    marked = true;
    return { ...current, backup: { at: Date.now(), key: vaultBackupKey(current) } };
  }), born);
  if (!marked) throw new Error('BACKUP_CHANGED');
  await audit('wallet-ui', 'safeBackupDone', v.address).catch(() => {});
  return { ok: true };
}

/** 从本机移除保险箱记录（不影响链上资产；可再通过导入待签包恢复）。 */
export async function forgetVault(address: unknown): Promise<{ ok: true }> {
  const born = walletEpoch();
  const v = await findVault(address);
  await update<Vault[]>(STORES.kv, VAULTS, (all = []) =>
    all.filter(x => !(sameAddress(x.address, v.address) && x.chainId === v.chainId)), born);
  await audit('wallet-ui', 'safeForget', v.address);
  return { ok: true };
}
