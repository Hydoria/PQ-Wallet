// Hydoria 多签：多签账户列表、待签请求、成员之间用文本交换签名、凑够后提交。
// 网关不收集部分签名，所以请求和签名只存在各成员本机。外来文本只取原文和签名，其余内容由本机重新解码。
import { KEY_SCHEMES_V1, decodeKeyProofV1, keyProofSignerV1, prepareAccountMigrationV2, sortMultisigProofsV1, verifyMultisigProofsV1, canonicalMultisigV1,
  decodeNativeLedgerRevisionV1, nativeLedgerRevisionKeyV1, decodeNativeSignerNoncesV1, nativeSignerNoncesKeyV1, isProtocolAddress, type KeyProofV1, type MultisigV1, type PreparedNativeIntentV2 } from '../vendor/hydoria-sdk/index.js';
import { isEvmAddress } from '../lib/address-safety';
import { KV, STORES, kvGet, update } from '../lib/db';
import { decodeIntent, isFundsOp, type CosignRequest, type DecodedIntent, type HydoriaNetwork, type HydoriaTarget, type MultisigPolicy, type ReturnMove } from '../lib/hydoria';
import type { Account, RequestSource } from '../lib/types';
import { walletEpoch } from '../lib/wallet-epoch';
import { MAX_INTENT_HEX, MAX_NATIVE_UNITS, accountView, actions, bytesToHex, checkBudget, createPlan, createPolicyPlan, freshNonce, gasPolicy, gatewayError, hexToBytes, networkFor, networks, operationText, ownerContext, policyAcceptance, policyText, preparedFrom, revocationTarget, signedAction, submitAction, client, verifiedDomain } from './hydoria';
import { withPendingSlot } from './plans';
import { accounts } from './settings';

type View = Awaited<ReturnType<typeof accountView>>;
/** 请求序号是毫秒时间戳，早于链上时间 2 天就失效（crates/protocol/nonce.rs）。 */
const TTL_MS = 2 * 86_400_000;
const SOURCE: RequestSource = { kind: 'wallet-ui', origin: 'extension' };

/** address 必须是未冻结多签账户的成员。 */
export function checkMember(view: View, address: string): MultisigV1 {
  if (view.frozen || !view.multisig?.members.includes(address)) throw new Error('HYDORIA_NOT_MEMBER');
  return view.multisig;
}

const walletMembers = async (members: readonly string[]) => (await accounts()).filter((a) => members.includes(a.address.toLowerCase()));
export const walletMember = async (view: View): Promise<Account | undefined> => (await walletMembers(view.multisig?.members ?? []))[0];

// ---------- 多签账户列表 ----------

interface Saved { networkId: string; address: string }
export interface HydoriaMultisig { address: string; threshold: number; members: readonly string[]; member: boolean; /** 本钱包账户的名字；别人建的多签没有 */ label?: string }

/** 用户添加的多签账户，加上本钱包里已改为多签的账户。成员和门限每次从链上读。 */
export async function multisigs(networkId?: string): Promise<HydoriaMultisig[]> {
  const n = await networkFor(networkId);
  if (!n) return [];
  const c = client(n);
  const saved = ((await kvGet<Saved[]>(KV.hydoriaMultisigs)) ?? []).filter((x) => x.networkId === n.id).map((x) => x.address);
  const mine = new Map((await accounts()).map((a) => [a.address.toLowerCase(), a.label]));
  const rows = await Promise.all([...new Set([...saved, ...mine.keys()])].map(async (address) => {
    const { multisig } = await accountView(c, address);
    return multisig && { address, ...multisig, member: multisig.members.some((m) => mine.has(m)), label: mine.get(address) };
  }));
  return rows.filter((x) => !!x);
}

export async function addMultisig(networkId: string | undefined, input: unknown) {
  if (!isEvmAddress(input)) throw new Error('BAD_ADDRESS');
  const address = String(input).toLowerCase();
  const n = await networkFor(networkId);
  if (!n) throw new Error('HYDORIA_NO_NETWORK');
  await verifiedDomain(n);
  if (!(await accountView(client(n), address)).multisig) throw new Error('HYDORIA_NOT_MULTISIG');
  await remember(n.id, address);
}

const remember = (networkId: string, address: string) => update<Saved[]>(STORES.kv, KV.hydoriaMultisigs, (cur) =>
  [...(cur ?? []).filter((x) => x.networkId !== networkId || x.address !== address), { networkId, address }], walletEpoch());

export const removeMultisig = async (networkId: string | undefined, address: unknown) => {
  const n = await networkFor(networkId);
  await update<Saved[]>(STORES.kv, KV.hydoriaMultisigs, (cur) => (cur ?? []).filter((x) => x.networkId !== n?.id || x.address !== address), walletEpoch());
};

// ---------- 待签请求 ----------

const requests = async () => (await kvGet<CosignRequest[]>(KV.hydoriaCosigns)) ?? [];
const save = (r: CosignRequest, born = walletEpoch()) => update<CosignRequest[]>(STORES.kv, KV.hydoriaCosigns, (cur) => {
  const old = cur?.find((x) => x.id === r.id);
  return [{ ...r, proofs: [...new Set([...(old?.proofs ?? []), ...r.proofs])] }, ...(cur ?? []).filter((x) => x.id !== r.id)];
}, born);
export const removeRequest = (id: unknown) => update<CosignRequest[]>(STORES.kv, KV.hydoriaCosigns, (cur) => (cur ?? []).filter((x) => x.id !== id), walletEpoch());

const proofOf = (hex: string): KeyProofV1 => {
  const b = hexToBytes(hex);
  const { proof, next } = decodeKeyProofV1(b, 0);
  if (next !== b.length) throw new Error('HYDORIA_COSIGN_BAD');
  // SDK 在浏览器的 Uint8Array 上取不出十六进制，长度由它核对，内容按同样的位置自己取：算法 1 字节 ‖ 公钥 ‖ 签名
  const split = 1 + KEY_SCHEMES_V1[proof.kind === 'wallet' ? 'secp256k1' : proof.kind].publicKeyBytes;
  return { kind: proof.kind, publicKey: bytesToHex(b.subarray(1, split)), signature: bytesToHex(b.subarray(split)) };
};

interface Opened { signer: string; r: CosignRequest; n: HydoriaNetwork; view: View; multisig: MultisigV1; signed: string[]; nonce: number; d?: DecodedIntent; prepared?: PreparedNativeIntentV2; move?: ReturnMove }

/** 重新解码并核对链、账户、操作种类和摘要。待签请求另按现行成员核对签名。 */
async function readRequest(r: CosignRequest): Promise<Omit<Opened, 'signed'>> {
  const n = (await networks()).find((x) => x.chainDomain === r.chainDomain);
  if (!n) throw new Error('HYDORIA_UNKNOWN_NETWORK');
  const domain = await verifiedDomain(n);
  const view = await accountView(client(n), r.account);
  // 子账户没有密钥，由主账户的多签成员签名
  const signer = view.sub?.master ?? r.account;
  const owner = view.sub ? await accountView(client(n), signer) : view;
  if (view.frozen || owner.frozen || view.sub && r.policy) throw new Error('HYDORIA_COSIGN_BAD');
  let multisig: MultisigV1;
  let digest: string;
  let extra: Pick<Opened, 'd' | 'prepared' | 'move'> = {};
  let nonce: string;
  if (r.policy) {
    checkPolicy(r.policy);
    if (r.policy.account !== r.account) throw new Error('HYDORIA_COSIGN_BAD');
    multisig = { threshold: r.policy.threshold, members: r.policy.members };
    digest = policyAcceptance(n, r.policy).signingDigest;
    nonce = r.policy.nonce;
  } else {
    if (!owner.multisig) throw new Error('HYDORIA_NOT_MULTISIG');
    multisig = owner.multisig;
    const move = r.move && { from: r.move.from, amount: r.move.amount, asset: n.nativeAsset, evmChainId: n.evmChainId };
    const d = decodeIntent(r.intent!, move);
    const { op } = d;
    if (d.account !== r.account || d.signer !== signer || d.chainDomain !== n.chainDomain) throw new Error('HYDORIA_COSIGN_BAD');
    if (isFundsOp(op) ? op.kind === 'domain-move' && op.to === 'evm' || 'asset' in op && op.asset !== n.nativeAsset : false) throw new Error('HYDORIA_UNSUPPORTED_INTENT');
    const prepared = preparedFrom(d, r.intent!, domain);
    digest = prepared.signingDigest;
    nonce = d.nonce;
    extra = { d, prepared, move };
  }
  if (digest !== r.id) throw new Error('HYDORIA_DIGEST_MISMATCH');
  return { signer, r, n, view, multisig, nonce: Number(nonce), ...extra };
}

function verifySigners(x: Omit<Opened, 'signed'>): Opened {
  const { r, multisig } = x;
  const signed = r.proofs.map((p) => {
    const who = (() => { try { return keyProofSignerV1(proofOf(p), hexToBytes(r.id)); } catch { throw new Error('HYDORIA_COSIGN_SIGNATURE'); } })();
    if (!multisig.members.includes(who)) throw new Error('HYDORIA_NOT_MEMBER');
    return who;
  });
  if (new Set(signed).size !== signed.length) throw new Error('HYDORIA_COSIGN_DUPLICATE');
  return { ...x, signed };
}

const open = async (r: CosignRequest) => verifySigners(await readRequest(r));

function checkPolicy(p: MultisigPolicy) {
  const bad = !isEvmAddress(p.account) || !Array.isArray(p.members) || p.members.some((m) => !isEvmAddress(m) || m !== m.toLowerCase() || isProtocolAddress(m) || /^0x0{40}$/.test(m));
  if (bad) throw new Error('HYDORIA_BAD_MEMBERS');
  try {
    const m = canonicalMultisigV1({ threshold: p.threshold, members: p.members });
    if (m.members.some((x, i) => x !== p.members[i])) throw new Error();
  } catch { throw new Error('HYDORIA_BAD_MEMBERS'); }
}

/** 请求依赖的链上版本变了就不能再执行，要重新发起。 */
async function stale(x: Opened): Promise<boolean> {
  if (x.r.policy) return x.r.policy.revision !== x.view.multisigRevision.toString();
  const op = x.d!.op;
  if (op.kind === 'set-multisig' && op.revision !== x.view.multisigRevision.toString()) return true;
  const c = client(x.n);
  if (x.d!.gas && (await gasPolicy(c)).revision !== x.d!.gas.policyRevision) return true;
  if (x.d!.expectedRevision === undefined) return false;
  const { value } = await c.read('native', nativeLedgerRevisionKeyV1(x.r.account, 'native'));
  return (value ? decodeNativeLedgerRevisionV1(value) : 0n).toString() !== x.d!.expectedRevision;
}

export interface CosignRow {
  /** 签名的多签账户；子账户的请求另给子账户序号 */
  signer: string; sub?: number;
  id: string; kind: 'action' | 'policy'; account: string; summary: string; threshold: number; members: readonly string[]; signed: string[];
  proposed?: MultisigV1;
  revokedAgent?: Awaited<ReturnType<typeof revocationTarget>>;
  expiresAt: number; canSign: boolean; ready: boolean; stale: boolean; submitted: boolean; error?: string; text: string;
}

/** 本网络的待签请求。已过期或序号已在链上用掉的自动清除。 */
export async function cosigns(networkId?: string): Promise<CosignRow[]> {
  const n = await networkFor(networkId);
  if (!n) return [];
  const own = (await accounts()).map((a) => a.address.toLowerCase());
  const sent = new Set((await actions()).filter((a) => a.state !== 'refused').map((a) => a.requestId));
  const rows = await Promise.all((await requests()).filter((r) => r.networkId === n.id).map(async (r): Promise<CosignRow | undefined> => {
    try {
      // 已执行的变更可能移除了原签名人。先查序号，再按现行成员核对仍待签的请求。
      const request = await readRequest(r);
      const { nonce, signer } = request;
      const { value } = await client(request.n).read('native', nativeSignerNoncesKeyV1(signer));
      const used = value ? decodeNativeSignerNoncesV1(value) : [];
      // 链上只留最近 100 个序号，满了以后更小的序号也不能再用（crates/protocol/nonce.rs）
      if (Date.now() > nonce + TTL_MS || used.includes(BigInt(nonce)) || used.length >= 100 && used.every((u) => u >= BigInt(nonce))) {
        await removeRequest(r.id);
        return undefined;
      }
      const x = verifySigners(request);
      const old = await stale(x);
      const op = x.d?.op;
      // 新名单用于展示，签名进度与提交资格仍取本阶段的规则。
      const proposal = r.policy ?? (op?.kind === 'set-multisig' ? op : undefined);
      return {
        proposed: proposal && { threshold: proposal.threshold, members: proposal.members },
        revokedAgent: !old && op?.kind === 'revoke-agent' ? await revocationTarget(x.n, r.account, op.slot) : undefined,
        signer: x.signer, sub: x.d?.sub?.index,
        id: r.id, kind: r.policy ? 'policy' : 'action', account: r.account, summary: r.policy ? policyText(r.policy) : operationText(x.d!.op),
        threshold: x.multisig.threshold, members: x.multisig.members, signed: x.signed, expiresAt: x.nonce + TTL_MS, stale: old,
        canSign: !old && x.multisig.members.some((m) => own.includes(m) && !x.signed.includes(m)),
        // 成员同意签名凑够后，下一步由账户现在的控制者签名：单钥账户要求密钥在本钱包，多签账户要求本钱包有现任成员
        ready: !old && x.signed.length >= x.multisig.threshold && (!r.policy || (x.view.multisig ? x.view.multisig.members : [r.account]).some((m) => own.includes(m))),
        submitted: !!x.d && sent.has(x.d.requestId), text: exportText(r),
      };
    } catch (e) {
      return { signer: r.account, id: r.id, kind: r.policy ? 'policy' : 'action', account: r.account, summary: '', threshold: 0, members: [], signed: [], expiresAt: 0, canSign: false, ready: false, stale: false, submitted: false, error: gatewayError(e).message, text: '' };
    }
  }));
  return rows.filter((x) => !!x);
}

const exportText = (r: CosignRequest) => JSON.stringify({ hydoriaCosign: 1, chainDomain: r.chainDomain, account: r.account, intent: r.intent, move: r.move, policy: r.policy, proofs: r.proofs });

/** 导入其他成员发来的文本：核对后与本机同一请求的签名合并。 */
export async function importRequest(networkId: string | undefined, text: unknown): Promise<{ id: string }> {
  const born = walletEpoch();
  const n = await networkFor(networkId);
  let r: CosignRequest;
  try {
    if (typeof text !== 'string' || text.length > 65_536) throw new Error();
    const o = JSON.parse(text.trim());
    const str = (v: unknown, re: RegExp) => { if (typeof v !== 'string' || !re.test(v)) throw new Error(); return v; };
    if (o.hydoriaCosign !== 1 || !Array.isArray(o.proofs) || o.proofs.length > 16 || !o.intent === !o.policy) throw new Error();
    const p = o.policy;
    r = {
      id: '', networkId: n!.id, chainDomain: str(o.chainDomain, /^[0-9a-f]{64}$/), account: str(o.account, /^0x[0-9a-f]{40}$/),
      proofs: [...new Set<string>(o.proofs.map((x: unknown) => str(x, /^([0-9a-f]{2}){34,8192}$/)))],
      ...(p ? { policy: { account: str(p.account, /^0x[0-9a-f]{40}$/), nonce: str(p.nonce, /^[1-9]\d{0,18}$/), revision: str(p.revision, /^(0|[1-9]\d{0,18})$/), threshold: Number(p.threshold), members: p.members } }
        : { intent: str(o.intent, /^([0-9a-f]{2})+$/), move: o.move ? { from: str(o.move.from, /^(spot|perp)$/) as 'spot' | 'perp', amount: str(o.move.amount, /^[1-9]\d{0,38}$/) } : undefined }),
    };
    if (r.intent && r.intent.length > MAX_INTENT_HEX) throw new Error();
  } catch { throw new Error('HYDORIA_COSIGN_BAD'); }
  if (r.chainDomain !== n!.chainDomain) throw new Error('HYDORIA_COSIGN_CHAIN');
  if (r.policy) {
    checkPolicy(r.policy);
    r.id = policyAcceptance(n!, r.policy).signingDigest;
  } else {
    const move = r.move && { ...r.move, asset: n!.nativeAsset, evmChainId: n!.evmChainId };
    r.id = preparedFrom(decodeIntent(r.intent!, move), r.intent!, { evmChainId: BigInt(n!.evmChainId), chainDomain: n!.chainDomain }).signingDigest;
  }
  const x = await open(r);
  if (Date.now() > x.nonce + TTL_MS || x.nonce > Date.now() + TTL_MS / 2) throw new Error('HYDORIA_COSIGN_EXPIRED');
  if (await stale(x)) throw new Error('HYDORIA_COSIGN_STALE');
  // 本机已有同一请求时，同一成员只保留一份签名
  const old = (await requests()).find((y) => y.id === r.id);
  if (old) {
    const have = new Set((await open(old)).signed);
    r.proofs = r.proofs.filter((_, i) => !have.has(x.signed[i]!));
  }
  await save(r, born);
  if (!r.policy) await remember(n!.id, x.signer);
  return { id: r.id };
}

/** 某账户还在收集签名的操作：新建子账户、代理时避开它们占用的序号和槽位。 */
export const pendingOps = async (networkId: string, account: string) => (await requests()).flatMap((r) => {
  if (r.networkId !== networkId || r.account !== account || !r.intent || r.move) return [];
  try { return [decodeIntent(r.intent).op]; } catch { return []; }
});

/** 发起多签操作：保存请求，并由本钱包的一个成员先签名。 */
export async function startCosign(born: number, x: { n: HydoriaNetwork; prepared: PreparedNativeIntentV2; returnMove?: ReturnMove; source: RequestSource; note?: string; balanceBefore?: string }) {
  const { n, prepared, returnMove } = x;
  const acc = await walletMember(await accountView(client(n), prepared.signer));
  if (!acc) throw new Error('HYDORIA_NOT_MEMBER');
  const r: CosignRequest = { id: prepared.signingDigest, networkId: n.id, chainDomain: n.chainDomain, account: prepared.account, intent: prepared.canonicalIntent, move: returnMove && { from: returnMove.from, amount: returnMove.amount }, proofs: [] };
  await open(r);
  return createPlan(born, { ...x, acc, mode: 'cosign' }); // 签名后才存入待签请求，拒绝就什么都不留
}

async function get(id: unknown) {
  const r = (await requests()).find((x) => x.id === id);
  if (!r) throw new Error('HYDORIA_COSIGN_GONE');
  const x = await open(r);
  if (await stale(x)) throw new Error('HYDORIA_COSIGN_STALE');
  return x;
}

/** 用本钱包里还没签的一个成员账户签名。 */
export function signRequest(id: unknown, source = SOURCE) {
  const born = walletEpoch();
  return withPendingSlot(source, async () => {
    const x = await get(id);
    const acc = (await walletMembers(x.multisig.members)).find((a) => !x.signed.includes(a.address.toLowerCase()));
    if (!acc) throw new Error('HYDORIA_NOT_MEMBER');
    if (x.r.policy) return createPolicyPlan(born, { n: x.n, acc, policy: x.r.policy, source });
    const balance = await client(x.n).balance(x.move?.from ?? 'native', x.r.account, x.n.nativeAsset);
    return createPlan(born, { n: x.n, acc, prepared: x.prepared!, returnMove: x.move, source, mode: 'cosign', balanceBefore: balance.amount.toString() });
  });
}

/** 设置多签第一步：建立“新成员同意”请求。 */
export async function proposePolicy(accountIndex: unknown, networkId: string | undefined, target: HydoriaTarget | undefined, input: { threshold: unknown; members: unknown }) {
  const born = walletEpoch();
  const { n, acc, c } = await ownerContext(accountIndex, networkId);
  if (typeof target === 'number') throw new Error('HYDORIA_BAD_SUB');
  const account = (target ?? acc.address).toLowerCase();
  const view = await accountView(c, account);
  if (view.frozen || view.sub || target !== undefined && !view.multisig) throw new Error('HYDORIA_OWNER_REQUIRED');
  if (view.multisig && !await walletMember(view)) throw new Error('HYDORIA_NOT_MEMBER');
  const members = Array.isArray(input.members) ? input.members.map((m) => String(m).trim().toLowerCase()).sort() : [];
  const policy: MultisigPolicy = { account, nonce: (await freshNonce(c, account)).toString(), revision: view.multisigRevision.toString(), threshold: Number(input.threshold), members };
  checkPolicy(policy);
  const id = policyAcceptance(n, policy).signingDigest;
  await save({ id, networkId: n.id, chainDomain: n.chainDomain, account, policy, proofs: [] }, born);
  return { id };
}

/** 设置多签第二步：带上同意签名生成 MSG2。单钥账户直接签名提交；已是多签的，由现任成员继续联合签名。 */
export function migrate(id: unknown) {
  const born = walletEpoch();
  return withPendingSlot(SOURCE, async () => {
    const x = await get(id);
    const { r, n, multisig, view } = x;
    if (!r.policy) throw new Error('HYDORIA_COSIGN_BAD');
    if (x.signed.length < multisig.threshold) throw new Error('HYDORIA_COSIGN_MORE');
    const c = client(n);
    const [gas, bal] = await Promise.all([gasPolicy(c), c.balance('native', r.account, n.nativeAsset)]);
    const prepared = prepareAccountMigrationV2(
      { domain: await verifiedDomain(n), account: r.account, nonce: BigInt(r.policy.nonce), preconditions: { gas: { policyRevision: gas.revision, maximumUnits: MAX_NATIVE_UNITS } } },
      BigInt(r.policy.revision), multisig, pick(x), { keys: { account: { allowed: [1, 2, 3, 4] } } }); // 算法是否开放由链上规则决定
    const y = { n, prepared, source: SOURCE, balanceBefore: bal.amount.toString() };
    if (view.multisig) return startCosign(born, y); // 签名后由 cosignPlan 用新请求换掉这份同意
    const acc = (await walletMembers([r.account]))[0];
    if (!acc) throw new Error('HYDORIA_OWNER_REQUIRED');
    return createPlan(born, { ...y, acc, mode: 'submit' });
  });
}

/** 只带门限数量的签名，少付 Gas。 */
const pick = (x: Opened) => sortMultisigProofsV1(x.r.proofs.map(proofOf)).slice(0, x.multisig.threshold);

export async function submitRequest(id: unknown) {
  const x = await get(id);
  if (!x.d || !x.prepared) throw new Error('HYDORIA_COSIGN_BAD');
  if (x.signed.length < x.multisig.threshold) throw new Error('HYDORIA_COSIGN_MORE');
  if (!x.move) await checkBudget(x.n, x.d, (await client(x.n).balance('native', x.r.account, x.n.nativeAsset)).amount.toString());
  const proofs = pick(x);
  verifyMultisigProofsV1(x.multisig, hexToBytes(x.r.id), proofs);
  const action = signedAction(x.n, x.d, x.prepared, x.move, { kind: 'multisig', proofs }, `cosign-${x.r.id}`);
  await submitAction(action);
  return { actionId: action.actionId };
}
