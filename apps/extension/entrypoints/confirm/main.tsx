import type { BusinessOutcome } from '@/lib/types';
import { businessLabel, broadcastLabel } from '@/lib/business-label';
import { SessionBoundary } from '@/ui/session';
// 可信确认窗口（架构 §10.3，ADR-004）。
// 显示内容只来自：待签字节的解码（WASM）、本窗口重新计算的计划摘要、风险引擎与本地记录。
// AI 或 DApp 的说明折叠显示，并标明不作为确认依据。
import { watchBackground } from '@/ui/stale';
import { StrictMode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../ui/ui.css';
import './confirm.css';

document.title = tr('PQ Wallet · 可信确认');
import { decodeCall, functionName, type DecodedCall, type VaultDeployCall } from '@/lib/abi';
import { SAFE_DEPLOYMENTS } from '@/lib/safe-deployments.gen';
import { assessAddress, type AddressContext } from '@/lib/address-safety';
import { call, onEvent, WalletError } from '@/lib/client';
import { loadCore } from '@/lib/core';
import { paymentHistory, reconcileOutcome } from '@/background/business-outcome';
import type { SafeProposal } from '@/lib/types';
import { STORES, getAll, kvGet } from '@/lib/db';
import { hexToBytes } from '@/lib/hex';
import { assessPersonal, assessTx, assessTypedData, confirmMode, longMessage, LEVEL_ORDER, maxLevel, type DecodedTx, type TypedDataInfo } from '@/lib/risk';
import type { SiteNetwork } from '@/lib/site-network';
import { sanitizeText } from '@/lib/text-safety';
import type { Account, Execution, HydoriaPlan, Network, Plan, Recipient, RiskFinding, RiskLevel, SafeOwnerPlan, SimChanges, Token, Vault } from '@/lib/types';
import { formatUnits } from '@/lib/units';
import { isCoreReturn, DOMAIN_LABEL, HYDO_DECIMALS, decodeIntent, isFundsOp, opAmount, type DecodedIntent, type HydoriaNetwork } from '@/lib/hydoria';
import { nativeIntentTypedDataV2, preparePolicyAcceptanceV2 } from '@/vendor/hydoria-sdk/index.js';
import { Address, describeError, useAsync, useLive } from '@/ui/components';
import { assertWithDigest } from '@/ui/webauthn';
import { locale, tr } from '@/lib/i18n';
import { syncPrefs } from '@/ui/prefs';

const LEVEL_TEXT: Record<RiskLevel, string> = { standard: tr('标准'), elevated: tr('升高'), high: tr('高危'), blocked: tr('已阻止') };
const params = new URL(location.href).searchParams;

interface View {
  plan: Plan;
  digestOk: boolean;
  fingerprint: string;
  network?: Network;
  findings: RiskFinding[];
  level: RiskLevel;
  tx?: DecodedTx;
  call?: DecodedCall;
  typed?: { info: TypedDataInfo; json: any };
  personalText?: string | null;
  recipients: Recipient[];
  btc?: { outputs: { address: string; value: string; isChange: boolean }[]; fee: string; vsize: number; txid: string; totalIn: string; network: string };
  /** 需要尾号核对的收款地址 */
  recipientAddr?: string;
  hydoria?: { decoded?: DecodedIntent; net?: HydoriaNetwork };
  safe?: { vault?: Vault; name: string; risk: string; hashOk: boolean; signers: number; member?: string; token?: Token; change?: string };
  /** 保险箱部署调用对上的本机记录 */
  vaultDeployOf?: { label: string; role?: string; fingerprint?: string };
}

const SAFE_CALL_TEXT: Record<string, string> = {
  transfer: tr('原生币转账'),
  call: tr('合约调用'),
  erc20Transfer: tr('代币转账'),
  delegatecall: tr('委托调用（delegatecall）'),
  addOwnerWithThreshold: tr('添加成员'),
  removeOwner: tr('删除成员'),
  swapOwner: tr('替换成员'),
  changeThreshold: tr('修改门限'),
  enableModule: tr('启用模块'),
  disableModule: tr('停用模块'),
  setGuard: tr('设置交易守卫'),
  setModuleGuard: tr('设置模块守卫'),
  setFallbackHandler: tr('修改 fallback'),
  safeSelfCall: tr('保险箱自调用（未识别）'),
  rejection: tr('作废同序号的其他提案（空交易）'),
};

async function buildSafeView(plan: SafeOwnerPlan, ctx: AddressContext & { recipientsList: Recipient[] }, networks: Network[]): Promise<View> {
  const core = await loadCore();
  const findings: RiskFinding[] = [];
  const network = networks.find((n) => n.id === plan.networkId);
  const body = { planId: plan.planId, revision: plan.revision, chainId: plan.chainId, safe: plan.safe, ownerIndex: plan.ownerIndex, hybrid: plan.hybrid, tx: plan.tx, expiresAt: plan.expiresAt, policyVersion: plan.policyVersion };
  let digest = '';
  let hash = '';
  try {
    digest = core.safe_owner_plan_digest(JSON.stringify(body));
    hash = core.safe_tx_hash(BigInt(plan.chainId), plan.safe, JSON.stringify(plan.tx));
  } catch (e) {
    findings.push({ code: 'UNDECODABLE', level: 'blocked', message: tr('待签数据无法解析：{0}', { 0: describeError(e) }) });
  }
  const digestOk = !!digest && digest === plan.digest;
  if (!digestOk) findings.push({ code: 'DIGEST_MISMATCH', level: 'blocked', message: tr('计划摘要不一致，内容可能被篡改') });
  const hashOk = hash === plan.safeTxHash && hash === plan.proposalId;
  if (!hashOk) findings.push({ code: 'SAFE_HASH_MISMATCH', level: 'blocked', message: tr('Safe 交易哈希与内容不一致') });
  if (!network) findings.push({ code: 'UNKNOWN_NETWORK', level: 'blocked', message: tr('未知网络') });
  const list = await call<{ vaults: Vault[]; proposals: { id: string; signers: string[] }[]; tokens?: Token[] }>('safeList');
  const tokenOf = (addr: string) => (list.tokens ?? []).find((t) => t.networkId === plan.networkId && t.address.toLowerCase() === addr.toLowerCase());
  const vault = list.vaults.find((x) => x.address.toLowerCase() === plan.safe.toLowerCase() && x.chainId === plan.chainId);
  const me = vault?.members.find((m) => m.ownerIndex === plan.ownerIndex);
  if (!vault || !me || me.hybrid !== plan.hybrid) findings.push({ code: 'VAULT_MISMATCH', level: 'blocked', message: tr('保险箱或成员身份与本机记录不一致') });
  let name = 'call';
  let risk = 'normal';
  try {
    const r = JSON.parse(core.safe_classify(plan.safe, JSON.stringify(plan.tx)));
    name = r.name;
    risk = r.risk;
  } catch (e) {
    findings.push({ code: 'UNDECODABLE', level: 'blocked', message: tr('调用无法识别：{0}', { 0: describeError(e) }) });
  }
  if (risk === 'critical') findings.push({ code: 'SAFE_CRITICAL', level: 'high', message: tr('高危：{0}：可能让保险箱失去保护或被他人控制', { 0: SAFE_CALL_TEXT[name] ?? name }) });
  else if (risk === 'sensitive') findings.push({ code: 'SAFE_SENSITIVE', level: 'elevated', message: tr('敏感操作：{0}（改变成员或门限，执行后立即生效）', { 0: SAFE_CALL_TEXT[name] ?? name }) });
  const v: View = { plan, digestOk, fingerprint: digest ? core.digest_fingerprint(digest) : '—', network, findings, level: 'standard', recipients: ctx.recipientsList };
  if (name === 'transfer') {
    findings.push(...assessAddress(plan.tx.to, ctx, '收款人'));
    v.recipientAddr = plan.tx.to;
  } else if (name === 'erc20Transfer') {
    const c = decodeCall(plan.tx.data);
    if (c.kind === 'erc20-transfer') {
      findings.push(...assessAddress(c.to, ctx, '收款人'));
      v.recipientAddr = c.to;
    }
    if (!tokenOf(plan.tx.to)) findings.push({ code: 'UNKNOWN_TOKEN', level: 'elevated', message: tr('未知代币：金额按最小单位显示，请核对合约地址') });
  }
  // 成员与门限改动：解出具体内容（执行后立即生效）
  let change: string | undefined;
  if (name === 'changeThreshold' || name === 'swapOwner') {
    const h = plan.tx.data.slice(10);
    const w = (i: number) => h.slice(i * 64, (i + 1) * 64);
    const who = (a: string) => {
      const m = vault?.members.find((x) => x.adapter.toLowerCase() === a.toLowerCase());
      return m ? tr('成员 {role}（指纹 {fingerprint}）', { role: m.role, fingerprint: m.fingerprint }) : a;
    };
    if (name === 'changeThreshold' && h.length === 64) {
      const t = BigInt(`0x${w(0)}`);
      change = tr('门限改为 {t}/{1}', { t, 1: vault?.members.length ?? '?' });
      // 全员门限：任何一位成员丢失密钥，资产就永久无法动用，也无法换人（整体审计 LK-03）
      // 只允许 2/3、2/4、3/4（用户决定 2026-12-08）；全员门限任何一把钥匙丢失就永久锁死（整体审计 LK-03）
      const allowed: Record<number, number[]> = { 3: [2], 4: [2, 3] };
      if (vault && !allowed[vault.members.length]?.includes(Number(t))) findings.push({ code: 'THRESHOLD_NOT_ALLOWED', level: 'blocked', message: tr('{t}/{length} 不允许（只支持 2/3、2/4、3/4）{2}', { t, length: vault.members.length, 2: t === BigInt(vault.members.length) ? tr('：丢一把钥匙即永久锁死') : '' }) });
    }
    else if (name === 'swapOwner' && h.length === 192) change = tr('把 {0} 换成新地址 0x{1}', { 0: who(`0x${w(1).slice(24)}`), 1: w(2).slice(24) });
    else findings.push({ code: 'UNDECODABLE', level: 'blocked', message: tr('改动内容无法解析') });
  }
  if (Math.floor(Date.now() / 1000) >= plan.expiresAt) findings.push({ code: 'PLAN_EXPIRED', level: 'blocked', message: tr('签名计划已过期') });
  const signers = list.proposals.find((p) => p.id === plan.proposalId)?.signers.length ?? 0;
  v.safe = { vault, name, risk, hashOk, signers, member: me ? tr('{role}（{1}，指纹 {fingerprint}）', { role: me.role, 1: me.hybrid ? tr('ECDSA + ML-DSA-44 混合') : tr('纯 ML-DSA-44'), fingerprint: me.fingerprint }) : undefined, token: name === 'erc20Transfer' ? tokenOf(plan.tx.to) : undefined, change };
  v.level = maxLevel(findings);
  return v;
}

function SafeDetails({ v }: { v: View }) {
  if (v.plan.kind !== 'safe-owner' || !v.safe) return null;
  const p = v.plan;
  const sym = v.network?.nativeSymbol ?? '';
  const c = v.safe.name === 'erc20Transfer' ? decodeCall(p.tx.data) : null;
  return (
    <>
      <dt>{tr('操作')}</dt>
      <dd data-testid="action">{tr('保险箱成员签名 ·')}{' '}<b className={v.safe.risk === 'critical' ? 'err' : v.safe.risk === 'sensitive' ? 'warnc' : ''}>{SAFE_CALL_TEXT[v.safe.name] ?? v.safe.name}</b></dd>
      <dt>{tr('保险箱')}</dt>
      <dd><Address value={p.safe} /><br /><span className="small">{tr('{0} · 门限 {1}/{2} · 已有 {signers} 个签名', { 0: sanitizeText(v.safe.vault?.label ?? '', 40), 1: v.safe.vault?.threshold ?? '?', 2: v.safe.vault?.members.length ?? '?', signers: v.safe.signers })}</span></dd>
      <dt>{tr('签名身份')}</dt>
      <dd className="small" data-testid="safe-member">{tr('成员')}{' '}{v.safe.member ?? tr('未知')}</dd>
      {v.safe.name === 'transfer' && (
        <>
          <dt>{tr('收款地址')}</dt>
          <dd><Address value={p.tx.to} /><br /><RecipientStatus addr={p.tx.to} recipients={v.recipients} /></dd>
          <dt>{tr('金额')}</dt>
          <dd className="big" data-testid="amount">{formatUnits(BigInt(p.tx.value), 18)} {sym}</dd>
        </>
      )}
      {c?.kind === 'erc20-transfer' && (
        <>
          <dt>{tr('收款地址')}</dt>
          <dd><Address value={c.to} /></dd>
          <dt>{tr('金额')}</dt>
          <dd className="big" data-testid="amount">{v.safe.token ? `${formatUnits(c.amount, v.safe.token.decimals)} ${v.safe.token.symbol}` : tr('{0}（最小单位）', { 0: c.amount.toString() })}</dd>
          <dt>{tr('代币合约')}</dt>
          <dd><Address value={p.tx.to} /></dd>
        </>
      )}
      {v.safe.change && (
        <>
          <dt>{tr('改动内容')}</dt>
          <dd data-testid="safe-change"><b className="warnc">{v.safe.change}</b><br /><span className="small muted">{tr('凑齐签名并执行后立即生效。')}</span></dd>
        </>
      )}
      {v.safe.name === 'rejection' && (
        <>
          <dt>{tr('作用')}</dt>
          <dd data-testid="safe-rejection">{tr('不动用资产。执行后序号 {nonce} 的其他提案失效。', { nonce: p.tx.nonce })}</dd>
        </>
      )}
      {v.safe.name !== 'transfer' && c?.kind !== 'erc20-transfer' && (
        <>
          <dt>{tr('目标')}</dt>
          <dd><Address value={p.tx.to} /></dd>
          <dt>{tr('附带原生币')}</dt>
          <dd className="mono">{formatUnits(BigInt(p.tx.value), 18)} {sym}</dd>
        </>
      )}
      {p.tx.operation === 1 && <><dt>{tr('操作类型')}</dt><dd className="err">{tr('delegatecall（高危）')}</dd></>}
      <dt>{tr('说明')}</dt>
      <dd className="small muted">{tr('只签名，不上链。凑齐 {0} 个签名后执行。', { 0: v.safe.vault?.threshold ?? 2 })}</dd>
    </>
  );
}

async function buildBtcView(plan: Extract<Plan, { kind: 'btc-tx' }>, ctx: AddressContext & { recipientsList: Recipient[] }): Promise<View> {
  const core = await loadCore();
  const findings: RiskFinding[] = [];
  let digest = '';
  try {
    digest = core.btc_plan_digest(JSON.stringify(plan.btc));
  } catch (e) {
    findings.push({ code: 'UNDECODABLE', level: 'blocked', message: tr('待签数据无法解析：{0}', { 0: describeError(e) }) });
  }
  const digestOk = digest === plan.digest && plan.btc.planId === plan.planId && plan.btc.expiresAt === plan.expiresAt && plan.networkId === `btc:${plan.btc.network}`;
  if (!digestOk) findings.push({ code: 'DIGEST_MISMATCH', level: 'blocked', message: tr('计划摘要不一致，内容可能被篡改') });
  const v: View = { plan, digestOk, fingerprint: digest ? core.digest_fingerprint(digest) : '—', findings, level: 'standard', recipients: ctx.recipientsList };
  try {
    v.btc = JSON.parse(core.btc_describe_plan(JSON.stringify(plan.btc)));
  } catch (e) {
    findings.push({ code: 'UNDECODABLE', level: 'blocked', message: tr('交易无法构建：{0}', { 0: describeError(e) }) });
    v.level = 'blocked';
    return v;
  }
  const b = v.btc!;
  const pays = b.outputs.filter((o) => !o.isChange);
  for (const o of pays) findings.push(...assessAddress(o.address, ctx, '收款人'));
  v.recipientAddr = pays.length === 1 ? pays[0]!.address : undefined;
  const sent = pays.reduce((a, o) => a + BigInt(o.value), 0n);
  const fee = BigInt(b.fee);
  const rate = Number(fee) / b.vsize;
  if (rate > 200) findings.push({ code: 'HIGH_FEE_RATE', level: 'high', message: tr('手续费率约 {0} 聪/vB，明显偏高', { 0: Math.round(rate) }) });
  else if (fee * 10n > sent) findings.push({ code: 'FEE_OVER_10PCT', level: 'elevated', message: tr('手续费超过付款金额的 10%') });
  if (plan.btc.inputs.some((i) => i.kind === 'p2tr')) findings.push({ code: 'TAPROOT_INPUT', level: 'standard', message: tr('花费 Taproot（P2TR）输出：该地址的公钥已在链上可见（量子暴露）') });
  if (plan.btc.network === 'bitcoin') findings.push({ code: 'MAINNET', level: 'standard', message: tr('比特币主网：交易不可撤销') });
  if (Math.floor(Date.now() / 1000) >= plan.expiresAt) findings.push({ code: 'PLAN_EXPIRED', level: 'blocked', message: tr('签名计划已过期') });
  v.level = maxLevel(findings);
  return v;
}

/**
 * Hydoria 原生请求：本窗口独立解码意图，并用意图与本机保存的链身份“钉”重建 EIP-712 待签数据，
 * 要求与后台交来的待签数据逐字节相同，再由钱包自己的 EIP-712 实现核对摘要。
 */
async function buildHydoriaView(plan: HydoriaPlan, accounts: Account[], ctx: AddressContext & { recipientsList: Recipient[] }): Promise<View> {
  const core = await loadCore();
  const findings: RiskFinding[] = [];
  const base = { planId: plan.planId, revision: plan.revision, chainId: plan.chainId, accountIndex: plan.accountIndex, expiresAt: plan.expiresAt, policyVersion: plan.policyVersion };
  const digest = core.evm_message_plan_digest(JSON.stringify({ ...base, kind: plan.messageKind, payload: plan.payload }));
  const digestOk = digest === plan.digest;
  if (!digestOk) findings.push({ code: 'DIGEST_MISMATCH', level: 'blocked', message: tr('计划摘要不一致，内容可能被篡改') });
  const { networks } = await call<{ networks: HydoriaNetwork[] }>('hydoriaNetworks');
  const net = networks.find((n) => n.id === plan.hydoria.networkId);
  if (!net || net.evmChainId !== plan.chainId || net.chainDomain !== plan.hydoria.chainDomain) findings.push({ code: 'UNKNOWN_NETWORK', level: 'blocked', message: tr('Hydoria 网络与本机保存的链身份不一致') });
  const own = accounts.find((a) => a.index === plan.accountIndex);
  const v: View = { plan, digestOk, fingerprint: core.digest_fingerprint(digest), findings, level: 'standard', recipients: ctx.recipientsList, hydoria: { net } };
  const cosign = plan.hydoria.mode === 'cosign';
  if (plan.hydoria.policy && net) {
    // 同意加入多签：用本机保存的链身份重建 AcceptPolicy，必须与待签数据逐字节相同
    const p = plan.hydoria.policy;
    let ok = false;
    try {
      const x = preparePolicyAcceptanceV2({ domain: { evmChainId: BigInt(net.evmChainId), chainDomain: net.chainDomain }, account: p.account, nonce: BigInt(p.nonce) }, BigInt(p.revision), { threshold: p.threshold, members: p.members });
      const text = new TextDecoder().decode(hexToBytes(plan.payload));
      ok = cosign && text === JSON.stringify(x.typedData) && x.signingDigest === plan.hydoria.signingDigest &&
        String(JSON.parse(core.eip712_info(text)).signingHash).replace(/^0x/, '') === x.signingDigest;
    } catch { ok = false; }
    if (!ok) findings.push({ code: 'HYDORIA_BINDING', level: 'blocked', message: tr('待签数据与解码出的操作不一致，内容可能被篡改') });
    if (!own || own.address.toLowerCase() !== plan.from.toLowerCase() || !p.members.includes(own.address.toLowerCase()))
      findings.push({ code: 'ACCOUNT_MISMATCH', level: 'blocked', message: tr('签名账户与钱包记录不一致') });
    if (Math.floor(Date.now() / 1000) >= plan.expiresAt) findings.push({ code: 'PLAN_EXPIRED', level: 'blocked', message: tr('签名计划已过期') });
    v.level = maxLevel(findings);
    return v;
  }
  let decoded: DecodedIntent | undefined;
  try {
    decoded = decodeIntent(plan.hydoria.canonicalIntent, plan.hydoria.returnMove);
    v.hydoria!.decoded = decoded;
  } catch {
    findings.push({ code: 'UNDECODABLE', level: 'blocked', message: tr('钱包不认识这种 Hydoria 操作，不能签名') });
  }
  if (decoded && net) {
    // 联合签名时，请求的签名者是多签账户，本机账户是它的成员
    if (!own || !cosign && decoded.signer !== own.address.toLowerCase() || own.address.toLowerCase() !== plan.from.toLowerCase())
      findings.push({ code: 'ACCOUNT_MISMATCH', level: 'blocked', message: tr('签名账户与钱包记录不一致') });
    if (decoded.op.kind !== 'return' && (!decoded.gas || !plan.hydoria.gasPrice))
      findings.push({ code: 'HYDORIA_GAS_POLICY', level: 'blocked', message: tr('Native Gas 策略不可用、已变化或超出钱包上限，请刷新后重试') });
    if (decoded.chainDomain !== net.chainDomain) findings.push({ code: 'HYDORIA_DOMAIN', level: 'blocked', message: tr('请求属于另一条链') });
    if ('asset' in decoded.op && decoded.op.asset !== net.nativeAsset) findings.push({ code: 'HYDORIA_ASSET', level: 'blocked', message: tr('转账资产不是本网络的 HYDO') });
    const expected = JSON.stringify(
      nativeIntentTypedDataV2({
        canonicalIntent: plan.hydoria.canonicalIntent,
        requestId: decoded.requestId,
        signingDigest: plan.hydoria.signingDigest,
        domain: { evmChainId: BigInt(net.evmChainId), chainDomain: net.chainDomain },
        account: decoded.account,
        signer: decoded.signer,
        nonce: BigInt(decoded.nonce),
        module: decoded.module,
        action: decoded.action,
      }),
    );
    const text = new TextDecoder().decode(hexToBytes(plan.payload));
    let hashOk = false;
    try {
      hashOk = String(JSON.parse(core.eip712_info(text)).signingHash).replace(/^0x/, '') === plan.hydoria.signingDigest;
    } catch {
      hashOk = false;
    }
    if (text !== expected || !hashOk) findings.push({ code: 'HYDORIA_BINDING', level: 'blocked', message: tr('待签数据与解码出的操作不一致，内容可能被篡改') });
    const dest = decoded.op.kind === 'ledger-transfer' ? decoded.op.recipient : decoded.op.kind === 'domain-move' && decoded.op.to === 'evm' ? decoded.op.destination : undefined;
    if (dest && dest !== decoded.account) {
      findings.push(...assessAddress(dest, ctx, '收款人'));
      v.recipientAddr = dest;
    }
  }
  if (decoded && plan.hydoria.balanceBefore !== undefined && BigInt(plan.hydoria.balanceBefore) < opAmount(decoded.op))
    findings.push({ code: 'HYDORIA_INSUFFICIENT', level: 'elevated', message: tr('来源资金域余额不足') });
  if (decoded?.op.kind === 'set-multisig') {
    const { members } = decoded.op;
    if (!cosign) findings.push({ code: 'HYDORIA_MULTISIG', level: 'high', message: tr('改为多签后不能变回单钥账户，普通 EVM 交易也会停用，请先把 EVM 域里的资产转出，否则本钱包动不了它们。已有代理仍然有效。同一地址在其他链上仍由原私钥控制') });
    if (!accounts.some((a) => members.includes(a.address.toLowerCase()))) findings.push({ code: 'HYDORIA_MULTISIG_OUT', level: 'high', message: tr('新成员里没有本钱包的账户，生效后本钱包不能再为它签名') });
  }
  if (net?.kind === 'mainnet') findings.push({ code: 'HYDORIA_MAINNET', level: 'elevated', message: tr('这是 Hydoria 主网，资产有真实价值，提交后不可撤销') });
  if (Math.floor(Date.now() / 1000) >= plan.expiresAt) findings.push({ code: 'PLAN_EXPIRED', level: 'blocked', message: tr('签名计划已过期') });
  v.level = maxLevel(findings);
  return v;
}

const Members = ({ threshold, members }: { threshold: number; members: string[] }) => (
  <>
    <dt>{tr('多签规则')}</dt>
    <dd data-testid="hydoria-manage"><b>{tr('{m}/{n}：{n} 名成员中需 {m} 人签名', { m: threshold, n: members.length })}</b></dd>
    <dt>{tr('成员##list')}</dt>
    <dd>{members.map((m) => <div key={m}><Address value={m} /></div>)}</dd>
  </>
);

function HydoriaDetails({ v }: { v: View }) {
  if (v.plan.kind !== 'hydoria-native') return null;
  const policy = v.plan.hydoria.policy;
  if (policy) return (
    <>
      <dt>{tr('操作')}</dt>
      <dd data-testid="action"><b>{tr('同意成为多签成员')}</b></dd>
      <dt>{tr('多签账户')}</dt>
      <dd><Address value={policy.account} /></dd>
      <Members threshold={policy.threshold} members={policy.members} />
      <dt>{tr('提交方式')}</dt>
      <dd className="small" data-testid="hydoria-mode">{tr('只签名，不提交。签名存入待签请求')}</dd>
    </>
  );
  if (!v.hydoria?.decoded) return null;
  const d = v.hydoria.decoded;
  const op = d.op;
  const amt = `${formatUnits(opAmount(op), HYDO_DECIMALS)} HYDO`;
  const p = v.plan;
  const maxGas = d.gas ? d.gas.maximumUnits * BigInt(p.hydoria.gasPrice ?? '0') : 0n;
  return (
    <>
      <dt>{tr('操作')}</dt>
      <dd data-testid="action">
        {!isFundsOp(op) ? <b>{op.kind === 'set-sub-account' ? (p.hydoria.subName === undefined ? tr('开立子账户') : tr('修改子账户名称')) : op.kind === 'approve-agent' ? tr('授权代理') : op.kind === 'revoke-agent' ? tr('撤销一个代理') : op.kind === 'set-multisig' ? tr('设置多签成员和门限') : tr('撤销全部代理')}</b>
          : op.kind === 'ledger-transfer' ? <>{tr('Native 账本转账')}{' '}<b className="mono" data-testid="amount">{amt}</b></> : <>{tr('把')}{' '}<b className="mono" data-testid="amount">{amt}</b>{' '}{op.kind === 'return' ? DOMAIN_LABEL[op.from] + ' →' : tr('从 Native 移到')}{' '}<b>{DOMAIN_LABEL[op.to]}</b></>}
      </dd>
      {p.hydoria.mode === 'cosign' && (
        <>
          <dt>{d.sub ? tr('签名的多签账户') : tr('操作账户')}</dt>
          <dd data-testid={d.sub ? 'hydoria-joint' : 'hydoria-sub'}><b>{tr('多签账户')}</b><br /><Address value={d.signer} /></dd>
        </>
      )}
      {op.kind === 'set-multisig' && <Members threshold={op.threshold} members={op.members} />}
      {d.sub && (
        <>
          <dt>{tr('操作账户')}</dt>
          <dd data-testid="hydoria-sub"><b>{tr('子账户 {index}', { index: d.sub.index })}</b><br /><Address value={d.account} /></dd>
        </>
      )}
      {op.kind === 'set-sub-account' && (
        <>
          <dt>{tr('子账户##one')}</dt>
          <dd data-testid="hydoria-manage">{p.hydoria.subName !== undefined && <>{sanitizeText(p.hydoria.subName, 32)} → </>}<b>{sanitizeText(op.name, 32)}</b> · {tr('子账户 {index}', { index: op.index })}</dd>
        </>
      )}
      {op.kind === 'approve-agent' && (
        <>
          <dt>{tr('代理')}</dt>
          <dd data-testid="hydoria-manage"><b>{sanitizeText(op.name, 32)}</b> · {tr('槽位 {slot}', { slot: op.slot })}<br /><Address value={op.agent} /></dd>
          <dt>{tr('代理有效期至')}</dt>
          <dd>{new Date(Number(op.expiresMs)).toLocaleString(locale())}</dd>
          <dt>{tr('代理权限')}</dt>
          <dd className="small">{tr('能在 Spot 交易，也能在本账户的资金域之间移动部分资产；不能对外转账。用于 Perp 前要另设权限范围。')}</dd>
        </>
      )}
      {op.kind === 'revoke-agent' && (
        <>
          <dt>{tr('代理')}</dt>
          <dd data-testid="hydoria-manage">
            {p.hydoria.revokedAgent && <><b>{sanitizeText(p.hydoria.revokedAgent.name, 32)}</b> · </>}
            {tr('槽位 {slot}', { slot: op.slot })}
            {p.hydoria.revokedAgent?.address && <><br /><Address value={p.hydoria.revokedAgent.address} /></>}
          </dd>
        </>
      )}
      {d.op.kind === 'ledger-transfer' && (
        <>
          <dt>{tr('收款人')}</dt>
          <dd><Address value={d.op.recipient} /><br /><RecipientStatus addr={d.op.recipient} recipients={v.recipients} /></dd>
        </>
      )}
      {d.op.kind === 'domain-move' && d.op.to === 'evm' && (
        <>
          <dt>{tr('EVM 地址')}</dt>
          <dd><Address value={d.op.destination} />{d.op.destination === d.account ? <span className="okc small">{' '}{tr('· 本账户自己的 EVM 地址')}</span> : <><br /><RecipientStatus addr={d.op.destination} recipients={v.recipients} /></>}</dd>
        </>
      )}
      {d.op.kind === 'domain-move' && d.op.to !== 'evm' && (
        <>
          <dt>{tr('说明')}</dt>
          <dd className="small">{tr('同一账户的 {0} 余额', { 0: DOMAIN_LABEL[d.op.to] })}</dd>
        </>
      )}
      {p.hydoria.balanceBefore !== undefined && (
        <>
          <dt>{d.op.kind === 'return' ? DOMAIN_LABEL[d.op.from] : tr('Native 余额')}</dt>
          <dd className="small mono">{formatUnits(BigInt(p.hydoria.balanceBefore), HYDO_DECIMALS)} → {BigInt(p.hydoria.balanceBefore) >= opAmount(op) + maxGas ? `${formatUnits(BigInt(p.hydoria.balanceBefore) - opAmount(op) - maxGas, HYDO_DECIMALS)} HYDO` : <span className="err">{tr('余额不足')}</span>}</dd>
        </>
      )}
      <dt>{tr('手续费')}</dt>
      <dd className="small">{d.gas ? tr('最高手续费') + ' · ' + formatUnits(maxGas, 18) + ' HYDO (' + d.gas.maximumUnits.toString() + ' gas)' : '0 HYDO'}</dd>
      <dt>{tr('最高支出')}</dt>
      <dd className="mono" data-testid="hydoria-total-debit">{formatUnits(opAmount(op) + maxGas, HYDO_DECIMALS)} HYDO</dd>
      <dt>{tr('提交方式')}</dt>
      <dd className="small" data-testid="hydoria-mode">{p.hydoria.mode === 'cosign' ? tr('只签名，不提交。签名存入待签请求') : p.hydoria.mode === 'sign' ? tr('只签名，已签请求交给网站，由网站提交') : <>{tr('钱包提交到')}{' '}<span className="mono">{sanitizeText(p.hydoria.gateway, 120)}</span></>}</dd>
    </>
  );
}

async function addressContext(accounts: Account[], plan: Plan): Promise<AddressContext & { recipientsList: Recipient[] }> {
  const recipients = await getAll<Recipient>(STORES.recipients);
  const ex = await getAll<Execution>(STORES.executions);
  const proposals = await kvGet<SafeProposal[]>('safeProposals') ?? [];
  const vs = await call<{ vaults: Vault[] }>('safeList').then((r) => r.vaults).catch(() => [] as Vault[]);
  return {
    vaultMembers: vs.flatMap((v) => v.members.map((m) => m.adapter)),
    recipients,
    recipientsList: recipients,
    ownAccounts: accounts.map((a) => a.address),
    history: [...new Set(paymentHistory(ex.map(e => reconcileOutcome(e, proposals)), plan.chainId, plan.from))],
  };
}

/** 读过网页的 AI 对话发起的请求：在确认窗口明确标出，并要求逐项勾选。网页内容可能误导 AI。 */
async function buildView(plan: Plan, accounts: Account[], networks: Network[]): Promise<View> {
  const v = await buildViewBase(plan, accounts, networks);
  const s = plan.requestedBy;
  if (s.kind !== 'chat' || !Array.isArray(s.web) || !s.web.length) return v;
  const hosts = s.web.slice(0, 6).map((h) => sanitizeText(h, 80)).join(tr('、'));
  v.findings.unshift({ code: 'AI_WEB_CONTEXT', level: 'elevated', message: tr('这个 AI 对话读过网页（{hosts}）。网页内容可能误导 AI：以本窗口显示的收款地址和金额为准', { hosts }) });
  if (s.webUnverifiedTo) v.findings.unshift({ code: 'AI_WEB_ADDRESS', level: 'high', message: tr('收款地址不是你在对话里输入的，可能来自网页。不确定就拒绝') });
  if (v.level !== 'blocked') v.level = maxLevel(v.findings);
  return v;
}

async function buildViewBase(plan: Plan, accounts: Account[], networks: Network[]): Promise<View> {
  const core = await loadCore();
  const ctx = await addressContext(accounts, plan);
  if (plan.kind === 'btc-tx') return buildBtcView(plan, ctx);
  if (plan.kind === 'safe-owner') return buildSafeView(plan, ctx, networks);
  if (plan.kind === 'hydoria-native') return buildHydoriaView(plan, accounts, ctx);
  const network = networks.find((n) => n.id === plan.networkId);
  // 本窗口独立重新计算摘要，与后台保存的值比较（TM-26/TM-29）
  const base = { planId: plan.planId, revision: plan.revision, chainId: plan.chainId, accountIndex: plan.accountIndex, expiresAt: plan.expiresAt, policyVersion: plan.policyVersion };
  const digest = plan.kind === 'evm-tx'
    ? core.evm_plan_digest(JSON.stringify({ ...base, unsignedTx: plan.unsignedTx }))
    : core.evm_message_plan_digest(JSON.stringify({ ...base, kind: plan.messageKind, payload: plan.payload }));
  const digestOk = digest === plan.digest;
  const fingerprint = core.digest_fingerprint(digest);
  const now = Math.floor(Date.now() / 1000);
  const findings: RiskFinding[] = [];
  if (!digestOk) findings.push({ code: 'DIGEST_MISMATCH', level: 'blocked', message: tr('计划摘要不一致，内容可能被篡改') });
  if (!network) findings.push({ code: 'UNKNOWN_NETWORK', level: 'blocked', message: tr('未知网络') });
  const own = accounts.find((a) => a.index === plan.accountIndex);
  if (!own || own.address.toLowerCase() !== plan.from.toLowerCase()) findings.push({ code: 'ACCOUNT_MISMATCH', level: 'blocked', message: tr('发送账户与钱包记录不一致') });
  const v: View = { plan, digestOk, fingerprint, network, findings, level: 'standard', recipients: ctx.recipientsList };
  if (plan.kind === 'evm-tx') {
    let tx: DecodedTx;
    try {
      tx = JSON.parse(core.evm_decode_unsigned(plan.unsignedTx));
    } catch (e) {
      findings.push({ code: 'UNDECODABLE', level: 'blocked', message: tr('待签数据无法解码：{0}', { 0: describeError(e) }) });
      v.level = 'blocked';
      return v;
    }
    // 发往内置保险箱工厂（地址随包编译）的部署调用：由 WASM 严格解码
    const dep = network ? SAFE_DEPLOYMENTS[network.chainId] : undefined;
    let vaultDeploy: VaultDeployCall | null = null;
    if (dep && tx.to) {
      const dj = JSON.stringify({ singleton: dep.singleton, proxyFactory: dep.proxyFactory, ownerFactory: dep.ownerFactory });
      try { vaultDeploy = JSON.parse(core.safe_decode_deploy_call(dj, tx.to, tx.data)); } catch { vaultDeploy = null; /* 解不出就按无法解码处理 */ }
    }
    // 与本机登记的保险箱对照：创建调用的成员、门限必须对应某个已登记的保险箱；适配器部署能对上就显示是哪位成员
    let vaultKnown: boolean | undefined;
    if (vaultDeploy) {
      const vs = await call<{ vaults: Vault[] }>('safeList').then((x) => x.vaults.filter((y) => y.chainId === network!.chainId)).catch(() => [] as Vault[]);
      const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
      if (vaultDeploy.kind === 'create') {
        const { owners, threshold } = vaultDeploy;
        const hit = vs.find((x) => String(x.threshold) === threshold && x.members.length === owners.length && x.members.every((m, k) => same(m.adapter, owners[k]!)));
        vaultKnown = !!hit;
        if (hit) v.vaultDeployOf = { label: hit.label };
      } else {
        for (const x of vs) for (const m of x.members) {
          if (v.vaultDeployOf) break;
          try {
            if (core.safe_deploy_adapter_calldata(m.hybrid ? m.ecdsa : '', m.mldsaPk).toLowerCase() === tx.data.toLowerCase()) v.vaultDeployOf = { label: x.label, role: m.role, fingerprint: m.fingerprint };
          } catch { /* 公钥无效的记录不参与对照 */ }
        }
      }
    }
    const r = assessTx({
      vaultDeploy,
      vaultKnown,
      decoded: tx,
      expectedChainId: network?.chainId ?? -1,
      toIsContract: null,
      spenderIsAccount: plan.spenderIsAccount,
      simulation: plan.simulation,
      addressCtx: ctx,
      expiresAt: plan.expiresAt,
      now,
      externalSource: plan.requestedBy.kind !== 'wallet-ui',
    });
    findings.push(...r.findings);
    v.tx = tx;
    v.call = r.call;
  } else if (plan.messageKind === 'typedDataV4') {
    const text = new TextDecoder().decode(hexToBytes(plan.payload));
    try {
      const info = JSON.parse(core.eip712_info(text)) as TypedDataInfo;
      const json = JSON.parse(text);
      findings.push(...assessTypedData(info, json, network?.chainId ?? -1, ctx, plan.spenderIsAccount));
      findings.push(...longMessage(typedText(json)));
      v.typed = { info, json };
    } catch (e) {
      findings.push({ code: 'UNDECODABLE', level: 'blocked', message: tr('结构化数据无法解析：{0}', { 0: describeError(e) }) });
    }
    if (now >= plan.expiresAt) findings.push({ code: 'PLAN_EXPIRED', level: 'blocked', message: tr('签名计划已过期') });
  } else {
    const { kind, origin } = plan.requestedBy;
    const r = assessPersonal(plan.payload, kind === 'dapp' && origin ? { origin, from: plan.from, chainId: plan.chainId } : undefined);
    findings.push(...r.findings);
    v.personalText = r.text;
    if (now >= plan.expiresAt) findings.push({ code: 'PLAN_EXPIRED', level: 'blocked', message: tr('签名计划已过期') });
  }
  v.level = maxLevel(findings);
  return v;
}

function Source({ plan }: { plan: Plan }) {
  const s = plan.requestedBy;
  const kinds: Record<string, string> = { 'wallet-ui': tr('钱包页面'), chat: tr('AI 对话'), 'custom-page': tr('自定义页面'), dapp: tr('网站（DApp）') };
  return (
    <span data-testid="source">
      {kinds[s.kind] ?? s.kind}{s.kind === 'chat' && s.web?.length ? tr('（读过网页）') : ''}
      {s.origin ? <> · <b className="mono">{sanitizeText(s.origin, 120)}</b></> : null}
      {s.label ? <> · {sanitizeText(s.label, 60)}</> : null}
    </span>
  );
}

function RecipientStatus({ addr, recipients }: { addr: string; recipients: Recipient[] }) {
  const r = recipients.find((x) => x.address.toLowerCase() === addr.toLowerCase());
  return r ? <span className="okc small">{tr('收款人记录：{0}', { 0: sanitizeText(r.label, 40) })}</span> : <span className="warnc small">{tr('不在收款人记录中')}</span>;
}

function SimulatedChanges({ c, sym }: { c: SimChanges; sym: string }) {
  const signed = (v: string, decimals: number) => `${v.startsWith('-') ? '−' : '+'}${formatUnits(BigInt(v.replace('-', '')), decimals)}`;
  const empty = c.native === '0' && !c.tokens.length && !c.nfts.length && !c.approvals.length;
  return (
    <>
      <dt>{tr('预计资产变化')}</dt>
      <dd data-testid="sim-changes">
        {empty && <span className="muted small">{tr('模拟没有发现资产变化')}</span>}
        {c.native !== '0' && <div className="mono">{signed(c.native, 18)} {sym}</div>}
        {c.tokens.map((t) => (
          <div key={t.token}>
            <span className="mono">{t.decimals === undefined ? tr('{0}（最小单位，代币精度未知）', { 0: t.amount }) : `${signed(t.amount, t.decimals)} ${sanitizeText(t.symbol, 16)}`}</span>
            {!t.known && <div className="small"><span className="warnc">{tr('未添加过的代币')}</span> <Address value={t.token} /></div>}
          </div>
        ))}
        {c.nfts.slice(0, 20).map((n, i) => <div key={i} className="small">{n.out ? '−' : '+'}{n.amount} NFT #{sanitizeText(n.id, 24)} <Address value={n.token} /></div>)}
        {c.nfts.length > 20 && <div className="small">{tr('另有 {0} 个 NFT', { 0: c.nfts.length - 20 })}</div>}
        {c.approvals.map((a) => <div key={a.token + a.spender} className="small err">{tr('授权对象')} <Address value={a.spender} /> {tr('代币合约')} <Address value={a.token} /></div>)}
        <div className="muted small">{tr('由节点模拟得出，不含手续费，仅供参考')}</div>
      </dd>
    </>
  );
}

function TxDetails({ v }: { v: View }) {
  const tx = v.tx!;
  const c = v.call!;
  const net = v.network;
  const sym = net?.nativeSymbol ?? '';
  const hint = v.plan.kind === 'evm-tx' ? v.plan.tokenHint : undefined;
  const coreReturn = v.plan.kind === 'evm-tx' && v.plan.requestedBy.kind === 'wallet-ui' && sym === 'HYDO' &&
    isCoreReturn(v.plan.from, tx);
  const tokenMeta = hint && tx.to && hint.address.toLowerCase() === tx.to.toLowerCase() ? hint : undefined;
  const tokAmt = (amt: bigint) => (tokenMeta ? `${formatUnits(amt, tokenMeta.decimals)} ${tokenMeta.symbol}` : tr('{0}（最小单位，代币精度未知）', { 0: amt.toString() }));
  return (
    <>
      <dt>{tr('操作')}</dt>
      <dd data-testid="action">
        {sym === 'HYDO' && (c.kind === 'none' || c.kind === 'erc20-transfer') && <b>EVM → EVM · </b>}
        {c.kind === 'none' && tr('原生币转账')}
        {c.kind === 'erc20-transfer' && tr('代币转账')}
        {c.kind === 'erc20-transferFrom' && tr('代他人转出代币')}
        {c.kind === 'erc20-approve' && (c.amount === 0n ? tr('撤销代币授权') : tr('代币授权'))}
        {c.kind === 'erc20-increaseAllowance' && tr('增加代币授权')}
        {c.kind === 'setApprovalForAll' && (c.approved ? tr('NFT 全部授权') : tr('撤销 NFT 全部授权'))}
        {c.kind === 'permit2-approve' && (c.amount === 0n ? tr('撤销 Permit2 授权') : tr('Permit2 授权'))}
        {c.kind === 'vault-adapter' && tr('部署保险箱成员适配器')}
        {c.kind === 'vault-create' && tr('创建保险箱')}
        {c.kind === 'unknown' && (coreReturn ? 'HYDO · EVM → Native' : tx.to ? tr('合约调用（无法解码）') : tr('部署合约'))}
      </dd>
      {c.kind === 'vault-adapter' && (
        <>
          <dt>{tr('成员')}</dt>
          <dd data-testid="adapter-member">{v.vaultDeployOf ? <>{tr('{label} · 成员 {role} · 指纹', { label: v.vaultDeployOf.label, role: v.vaultDeployOf.role })}{' '}<span className="mono">{v.vaultDeployOf.fingerprint}</span></> : <span className="muted">{tr('新成员（不在本机保险箱记录中）')}</span>}</dd>
          <dt>{tr('成员类型')}</dt>
          <dd data-testid="adapter-type">{c.ecdsa ? tr('混合（ECDSA + ML-DSA）') : tr('纯 ML-DSA')}</dd>
          {c.ecdsa && (<><dt>{tr('ECDSA 签名地址')}</dt><dd><Address value={c.ecdsa} /></dd></>)}
          <dt>{tr('影响')}</dt>
          <dd className="small muted">{tr('只新建一个验签合约，不转资产、不改保险箱')}</dd>
        </>
      )}
      {c.kind === 'vault-create' && (
        <>
          {v.vaultDeployOf && (<><dt>{tr('保险箱')}</dt><dd data-testid="vault-create-label">{v.vaultDeployOf.label}</dd></>)}
          <dt>{tr('门限')}</dt>
          <dd data-testid="vault-threshold">{c.threshold}/{c.owners.length}</dd>
          <dt>{tr('成员适配器')}</dt>
          <dd>{c.owners.map((o) => <div key={o}><Address value={o} /></div>)}</dd>
        </>
      )}
      {c.kind === 'none' && tx.to && (
        <>
          <dt>{tr('收款地址')}</dt>
          <dd><Address value={tx.to} /><br /><RecipientStatus addr={tx.to} recipients={v.recipients} /></dd>
          <dt>{tr('金额')}</dt>
          <dd className="big" data-testid="amount">{formatUnits(BigInt(tx.value), 18)} {sym}</dd>
        </>
      )}
      {(c.kind === 'erc20-transfer' || c.kind === 'erc20-transferFrom') && (
        <>
          <dt>{tr('收款地址')}</dt>
          <dd><Address value={c.to} /><br /><RecipientStatus addr={c.to} recipients={v.recipients} /></dd>
          <dt>{tr('金额')}</dt>
          <dd className="big" data-testid="amount">{tokAmt(c.amount)}</dd>
          <dt>{tr('代币合约')}</dt>
          <dd><Address value={tx.to!} /></dd>
        </>
      )}
      {(c.kind === 'erc20-approve' || c.kind === 'erc20-increaseAllowance') && (
        <>
          <dt>{tr('授权对象（spender）')}</dt>
          <dd><Address value={c.spender} /></dd>
          <dt>{tr('授权额度')}</dt>
          <dd className="big" data-testid="amount">{c.amount >= 1n << 255n ? tr('无限') : tokAmt(c.amount)}</dd>
          <dt>{tr('代币合约')}</dt>
          <dd><Address value={tx.to!} /></dd>
        </>
      )}
      {c.kind === 'setApprovalForAll' && (
        <>
          <dt>{tr('操作者')}</dt>
          <dd><Address value={c.operator} /></dd>
          <dt>{tr('NFT 合约')}</dt>
          <dd><Address value={tx.to!} /></dd>
        </>
      )}
      {c.kind === 'permit2-approve' && (
        <>
          <dt>{tr('代币 / 授权对象')}</dt>
          <dd><Address value={c.token} /><br /><Address value={c.spender} /></dd>
          <dt>{tr('额度 / 到期')}</dt>
          <dd className="mono">{c.amount === 0n ? tr('清零（撤销）') : `${c.amount.toString()} / ${new Date(Number(c.expiration) * 1000).toLocaleString(locale())}`}</dd>
        </>
      )}
      {c.kind === 'unknown' && (
        <>
          <dt>{tr('目标合约')}</dt>
          <dd>{tx.to ? <Address value={tx.to} /> : tr('（新合约）')}</dd>
          <dt>{tr('附带原生币')}</dt>
          <dd className="mono">{formatUnits(BigInt(tx.value), 18)} {sym}</dd>
          {functionName(c.selector) && <><dt>{tr('函数名')}</dt><dd data-testid="function-name"><span className="mono">{functionName(c.selector)}</span> <span className="muted small">{tr('（按常见函数推测，合约可以冒用）')}</span></dd></>}
          {v.plan.simulation?.changes && <SimulatedChanges c={v.plan.simulation.changes} sym={sym} />}
        </>
      )}
      {c.kind !== 'none' && c.kind !== 'unknown' && BigInt(tx.value) > 0n && (
        <>
          <dt>{tr('附带原生币')}</dt>
          <dd className="mono">{formatUnits(BigInt(tx.value), 18)} {sym}</dd>
        </>
      )}
      <dt>{tr('最高手续费')}</dt>
      <dd className="mono" data-testid="max-fee">{formatUnits(BigInt(tx.maxFeeWei), 18, sym === 'HYDO' ? 18 : 8)} {sym}</dd>
      {sym === 'HYDO' && (c.kind === 'none' || coreReturn) && <>
        <dt>{tr('最高支出')}</dt>
        <dd className="mono" data-testid="hydoria-total-debit">{formatUnits(BigInt(tx.value) + BigInt(tx.maxFeeWei), 18)} HYDO</dd>
      </>}
      {v.plan.kind === 'evm-tx' && v.plan.siteFeeIgnored && <><dt>{tr('网站建议的手续费')}</dt><dd className="small muted" data-testid="site-fee">{tr('未采用，按钱包的估算出价')}</dd></>}
    </>
  );
}

const BTC_NET: Record<string, string> = { bitcoin: tr('比特币主网'), testnet: tr('比特币测试网'), signet: tr('比特币 Signet'), regtest: tr('比特币 Regtest（本地）') };

function BtcDetails({ v }: { v: View }) {
  const b = v.btc;
  if (!b || v.plan.kind !== 'btc-tx') return null;
  const pays = b.outputs.filter((o) => !o.isChange);
  const change = b.outputs.filter((o) => o.isChange);
  return (
    <>
      <dt>{tr('操作')}</dt>
      <dd data-testid="action">{tr('比特币转账')}</dd>
      {v.plan.psbt && (
        <>
          <dt>{tr('来源')}</dt>
          <dd className="small">{tr('导入的 PSBT，输入已核对属于本钱包。')}</dd>
          <dt>{tr('签名后')}</dt>
          <dd data-testid="psbt-mode"><b>{v.plan.psbt.broadcast ? tr('立即广播') : tr('只生成已签 PSBT，不广播')}</b></dd>
        </>
      )}
      {pays.map((o, i) => (
        <span key={i} style={{ display: 'contents' }}>
          <dt>{tr('收款地址')}</dt>
          <dd><Address value={o.address} /><br /><RecipientStatus addr={o.address} recipients={v.recipients} /></dd>
          <dt>{tr('金额')}</dt>
          <dd className="big" data-testid="amount">{formatUnits(BigInt(o.value), 8)} BTC</dd>
        </span>
      ))}
      {change.map((o, i) => (
        <span key={`c${i}`} style={{ display: 'contents' }}>
          <dt>{tr('找零')}</dt>
          <dd className="small"><span className="mono">{formatUnits(BigInt(o.value), 8)} BTC</span> → <span className="mono">{o.address}</span><br /><span className="okc">{tr('本钱包找零地址（签名器会核对其派生路径）')}</span></dd>
        </span>
      ))}
      <dt>{tr('手续费')}</dt>
      <dd className="mono" data-testid="max-fee">{formatUnits(BigInt(b.fee), 8)} BTC <span className="muted small">{tr('（约 {0} 聪/vB，{vsize} vB）', { 0: Math.round((Number(b.fee) / b.vsize) * 10) / 10, vsize: b.vsize })}</span></dd>
    </>
  );
}

const typedText = (json: any) => JSON.stringify(json.message, null, 2) ?? '';

/** 待签内容必须全部可见：不截断，只去掉不可见字符。 */
const fullText = (s: string) => sanitizeText(s, s.length);

function MessageDetails({ v }: { v: View }) {
  if (v.plan.kind !== 'evm-message') return null;
  if (v.typed) {
    const { info, json } = v.typed;
    return (
      <>
        <dt>{tr('签名类型')}</dt>
        <dd>{tr('结构化数据（EIP-712）·')}{' '}<b>{sanitizeText(info.primaryType, 60)}</b></dd>
        <dt>{tr('签名域')}</dt>
        <dd className="small">
          {sanitizeText(info.domainName ?? tr('（无名称）'), 60)}{' '}{tr('· 链')}{' '}{info.domainChainId ?? tr('未指定')}
          {info.verifyingContract ? <><br />{tr('合约')}{' '}<Address value={info.verifyingContract} /></> : null}
        </dd>
        <dt>{tr('内容')}</dt>
        <dd><pre className="mono small msg" tabIndex={0} data-testid="typed-message">{fullText(typedText(json))}</pre></dd>
      </>
    );
  }
  return (
    <>
      <dt>{tr('签名类型')}</dt>
      <dd>{tr('文本消息（personal_sign）')}</dd>
      <dt>{tr('内容')}</dt>
      <dd><pre className="mono small msg" tabIndex={0} data-testid="message">{v.personalText !== null && v.personalText !== undefined ? fullText(v.personalText) : v.plan.payload}</pre></dd>
    </>
  );
}

/** 技术信息：默认收起。影响是否应该确认的内容（收款人、金额、授权、警告）不放在这里。 */
function TechDetails({ v }: { v: View }) {
  const { plan: p, tx, btc: b } = v;
  const d = v.hydoria?.decoded;
  const data = p.kind === 'safe-owner' ? p.tx.data : tx?.data;
  return (
    <details className="tech" data-testid="tech">
      <summary>{tr('详细信息')}</summary>
      <dl className="details">
        {tx && (
          <>
            <dt>Gas</dt>
            <dd className="small">{tr('上限 {gasLimit}，最高单价 {1} gwei', { gasLimit: tx.gasLimit, 1: formatUnits(BigInt(tx.maxFeePerGas), 9, 3) })}</dd>
            <dt>Nonce</dt>
            <dd className="mono">{tx.nonce}</dd>
            <dt>{tr('模拟')}</dt>
            <dd>
              {p.simulation?.status === 'ok' && <span className="okc">{tr('模拟通过')}</span>}
              {p.simulation?.status === 'revert' && <span className="err">{tr('模拟失败')}</span>}
              {p.simulation?.status === 'unavailable' && <span className="warnc">{tr('无法模拟')}</span>}
              <span className="muted small">
                {' '}{tr('（来自 RPC，')}{p.simulation?.crossCheck === 'consistent' ? tr('多源一致') : p.simulation?.crossCheck === 'inconsistent' ? tr('多源不一致') : tr('单一来源')}{tr('）')}
              </span>
            </dd>
          </>
        )}
        {p.kind === 'safe-owner' && (
          <>
            <dt>{tr('操作类型')}</dt>
            <dd>{p.tx.operation === 1 ? tr('delegatecall（高危）') : 'call'}</dd>
            <dt>Safe nonce</dt>
            <dd className="mono">{p.tx.nonce}</dd>
            <dt>safeTxHash</dt>
            <dd className="mono small" data-testid="safe-tx-hash">{p.safeTxHash}</dd>
          </>
        )}
        {p.kind === 'hydoria-native' && d && (
          <>
            <dt>{tr('签名方式')}</dt>
            <dd className="small">{p.hydoria.mode === 'cosign' ? tr('EIP-712 Hydoria Action（多签成员签名，序号 {nonce}，账本版本 {1}）', { nonce: d.nonce, 1: d.expectedRevision ?? '—' }) : d.sub ? tr('EIP-712 Hydoria Action（主账户签名，序号 {nonce}，账本版本 {1}）', { nonce: d.nonce, 1: d.expectedRevision ?? '—' }) : tr('EIP-712 Hydoria Action（账户 = 签名者，序号 {nonce}，账本版本 {1}）', { nonce: d.nonce, 1: d.expectedRevision ?? '—' })}</dd>
            <dt>{tr('请求 ID')}</dt>
            <dd className="mono small" data-testid="hydoria-request">{d.requestId}</dd>
          </>
        )}
        {p.kind === 'btc-tx' && b && (
          <>
            <dt>{tr('输入')}</dt>
            <dd className="small">{tr('{length} 个，合计', { length: p.btc.inputs.length })}{' '}<span className="mono">{formatUnits(BigInt(b.totalIn), 8)} BTC</span></dd>
            <dt>{tr('交易 ID')}</dt>
            <dd className="mono small">{b.txid}</dd>
          </>
        )}
        {data && data !== '0x' && <><dt>{tr('调用数据')}</dt><dd><pre className="mono small msg" tabIndex={0} data-testid="call-data">{data}</pre></dd></>}
        <dt>{tr('有效期至')}</dt>
        <dd>{new Date(p.expiresAt * 1000).toLocaleTimeString(locale())}</dd>
        <dt title={tr('用于核对两台设备看到的是同一笔交易')}>{tr('交易指纹')}</dt>
        <dd className="mono fp" data-testid="fingerprint">{v.fingerprint}</dd>
      </dl>
    </details>
  );
}

/** 警告放在最上面（重的在前）；只作说明的放在内容后面。 */
function Findings({ list, acks, onAck }: { list: RiskFinding[]; acks?: Record<string, boolean>; onAck?: (code: string, on: boolean) => void }) {
  return list.map((f) => (
    <div key={f.code} className={`finding f-${f.level}`} data-code={f.code}>
      {acks && f.level !== 'blocked' ? (
        <label className="ack">
          <input type="checkbox" checked={!!acks[f.code]} onChange={(e) => onAck!(f.code, e.target.checked)} data-testid={`ack-${f.code}`} />
          <span>{f.message}</span>
        </label>
      ) : (
        <span>{f.message}</span>
      )}
    </div>
  ));
}

type OnUnavailable = (error: unknown) => void;

type PlanReply = { plan: Plan; outcome?: { business?: BusinessOutcome; execStatus?: string; broadcastPhase?: import('@/lib/types').BroadcastAttempt['phase']; txHash?: string } };

function PlanConfirm({ planId, unavailable, onClosed, submitting }: {
  planId: string; unavailable: OnUnavailable; onClosed: (reply: PlanReply) => void; submitting: { current: boolean };
}) {
  const [v, setV] = useState<View>();
  const [err, setErr] = useState<string>();
  const [acks, setAcks] = useState<Record<string, boolean>>({});
  const [tail, setTail] = useState('');
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string>();
  const [needPassword, setNeedPassword] = useState<'unlock' | 'approve' | null>(null);
  const [password, setPassword] = useState('');
  const [hasAuth, setHasAuth] = useState<boolean>();
  const lifetime = useRef<AbortController>(null);
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => controller.abort();
  }, []);
  const shownAt = useRef(Date.now());

  useEffect(() => {
    (async () => {
      const st = await call('state').catch(unavailable);
      if (!st) return;
      if (syncPrefs(st.settings)) return;
      setHasAuth(!!st.hasAuthenticator);
      const reply = await call<PlanReply>('getPlan', { planId }).catch(unavailable);
      if (!reply) return;
      const { plan } = reply;
      if (plan.status !== 'awaiting') return onClosed(reply);
      setV(await buildView(plan, st.accounts, st.networks));
    })().catch((e) => setErr(describeError(e)));
  }, [planId]);

  const mode = v ? confirmMode(v.level) : null;
  useEffect(() => {
    if (!mode?.canApprove) return;
    // 窗口获得焦点并显示后才开始计时（防点击劫持，架构 §10.3 第 6 条）
    const start = () => {
      shownAt.current = Date.now();
      setReady(false);
      const t = setTimeout(() => setReady(document.hasFocus() && document.visibilityState === 'visible'), mode.cooldownMs);
      return t;
    };
    let t = start();
    const onFocus = () => {
      clearTimeout(t);
      t = start();
    };
    const onBlur = () => setReady(false);
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);
    return () => {
      clearTimeout(t);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
    };
  }, [mode?.canApprove, mode?.cooldownMs]);

  const warnings = useMemo(() => (v ? v.findings.filter((f) => f.level !== 'standard').sort((a, b) => LEVEL_ORDER.indexOf(b.level) - LEVEL_ORDER.indexOf(a.level)) : []), [v]);
  const notes = useMemo(() => v?.findings.filter((f) => f.level === 'standard') ?? [], [v]);
  const firstTime = v?.findings.some((f) => f.code === 'FIRST_TIME_RECIPIENT' || f.code === 'ADDRESS_LOOKALIKE' || f.code === 'AI_WEB_ADDRESS');
  const recipientAddr = v?.recipientAddr ?? (v?.call?.kind === 'none' ? v.tx?.to : v?.call?.kind === 'erc20-transfer' ? v.call.to : undefined);
  const tailOk = !firstTime || !recipientAddr || tail.trim().toLowerCase() === recipientAddr.slice(-4).toLowerCase();
  const acksOk = warnings.every((f) => acks[f.code]);

  if (err) return <div className="page"><h2>{tr('无法显示')}</h2><p className="err">{err}</p></div>;
  if (!v) return <div className="page"><p className="muted">{tr('正在解码待签数据…')}</p></div>;

  async function doApprove(ev: React.MouseEvent) {
    if (!ev.isTrusted) return; // 拒绝脚本合成的点击
    if (!v) return;
    setBusy(true);
    setErr(undefined);
    try {
      const signal = lifetime.current!.signal;
      const reply = await call<PlanReply>('getPlan', { planId }).catch(unavailable);
      if (!reply) return;
      const { plan } = reply;
      signal.throwIfAborted();
      if (plan.status !== 'awaiting') return onClosed(reply);
      if (plan.digest !== v.plan.digest) {
        setPassword('');
        return setErr(tr('无法核对结果，请先查看交易记录。'));
      }
      let proof: object;
      if (hasAuth) {
        const { credentialId } = await call('authenticatorOptions');
        proof = await assertWithDigest(credentialId, v.plan.digest, signal);
      } else {
        if (!password) {
          setNeedPassword('approve');
          setBusy(false);
          return;
        }
        proof = { kind: 'password', password };
      }
      signal.throwIfAborted();
      submitting.current = true;
      const r = await call('approve', { planId: v.plan.planId, planDigest: v.plan.digest, proof }).catch(error => {
        submitting.current = false;
        if (error instanceof WalletError && error.code !== 'NO_RESPONSE' && error.message !== 'PLAN_NOT_AWAITING') throw error;
        // 回包丢失时只查询持久化结果，不重发批准。
        unavailable(error);
      });
      if (!r) return;
      const evmStatus = v.plan.kind === 'evm-tx' && r.txHash
        ? broadcastLabel(r.execStatus, r.broadcastPhase) ?? (r.execStatus === 'submitted' ? tr('已广播，等待上链') : undefined)
        : undefined;
      setResult(evmStatus ? evmStatus + ' · ' + r.txHash : v.plan.kind === 'hydoria-native' ? (v.plan.hydoria.mode === 'cosign' ? tr('已签名，请回到“账户管理”查看待签请求') : v.plan.hydoria.mode === 'sign' ? tr('已签名，已交给网站（由网站提交）') : tr('已签名并提交到 Hydoria 网关，请求 {txHash}', { txHash: r.txHash })) : r.txHash ? tr('已签名，交易哈希 {txHash}，请在记录中核对广播结果', { txHash: r.txHash }) : v.plan.kind === 'safe-owner' ? tr('已签名，签名已在链上验证并加入提案') : tr('已签名'));
      setPassword('');
      setTimeout(() => window.close(), 1500);
    } catch (e) {
      const m = describeError(e);
      if (String((e as Error).message).startsWith('LOCKED')) setNeedPassword('unlock');
      setErr(m);
    } finally {
      setBusy(false);
    }
  }

  async function doUnlock() {
    setBusy(true);
    try {
      await call('unlock', { password });
      setPassword('');
      setNeedPassword(null);
      setErr(undefined);
    } catch (e) {
      setErr(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  async function doReject() {
    await call('reject', { planId: v!.plan.planId }).catch(() => {});
    window.close();
  }

  return (
    <div className={`page level-${v.level}`}>
      <header className="confirm-head">
        <h1>{v.plan.kind === 'evm-message' ? tr('确认签名') : v.plan.kind === 'safe-owner' ? tr('保险箱签名') : tr('确认交易')}</h1>
        <span className={`risk risk-${v.level}`} data-testid="risk-level">{LEVEL_TEXT[v.level]}</span>
      </header>
      {warnings.length > 0 && (
        <div className="findings top" data-testid="findings">
          <Findings list={warnings} acks={mode?.canApprove ? acks : undefined} onAck={(code, on) => setAcks({ ...acks, [code]: on })} />
        </div>
      )}
      <dl className="details">
        <dt>{tr('请求来源')}</dt>
        <dd><Source plan={v.plan} /></dd>
        <dt>{tr('网络')}</dt>
        {v.plan.kind === 'hydoria-native' ? (
          <dd data-testid="network">Hydoria · {sanitizeText(v.hydoria?.net?.name ?? v.plan.hydoria.networkName, 40)} <span className="muted small">{tr('（链 ID {chainId}）', { chainId: v.plan.chainId })}</span>{v.hydoria?.net?.kind !== 'mainnet' && <span className="badge test">{tr('测试网')}</span>}</dd>
        ) : v.plan.kind === 'btc-tx' ? (
          <dd>{BTC_NET[v.plan.btc.network] ?? v.plan.btc.network}{v.plan.btc.network !== 'bitcoin' && <span className="badge test">{tr('测试网')}</span>}</dd>
        ) : (
          <dd>{v.network?.name ?? tr('未知')} <span className="muted small">{tr('（链 ID {0}）', { 0: v.tx?.chainId ?? v.plan.chainId })}</span>{v.network?.testnet && <span className="badge test">{tr('测试网')}</span>}</dd>
        )}
        {v.plan.kind !== 'safe-owner' && <dt>{v.plan.kind === 'hydoria-native' && (v.hydoria?.decoded?.sub || v.plan.hydoria.mode === 'cosign') ? tr('签名账户') : tr('发送账户')}</dt>}
        {v.plan.kind !== 'safe-owner' && <dd>{v.plan.kind === 'btc-tx' ? tr('账户 {0}（比特币）', { 0: v.plan.accountIndex + 1 }) : <Address value={v.plan.from} />}</dd>}
        {v.plan.kind === 'evm-tx' ? <TxDetails v={v} /> : v.plan.kind === 'btc-tx' ? <BtcDetails v={v} /> : v.plan.kind === 'safe-owner' ? <SafeDetails v={v} /> : v.plan.kind === 'hydoria-native' ? <HydoriaDetails v={v} /> : <MessageDetails v={v} />}
      </dl>

      {notes.length > 0 && <div className="findings" data-testid="notes"><Findings list={notes} /></div>}

      {firstTime && recipientAddr && mode?.canApprove && (
        <div className="card">
          <label>{tr('请输入收款地址的最后 4 位以核对')}</label>
          <input value={tail} onChange={(e) => setTail(e.target.value)} maxLength={4} data-testid="tail-input" autoComplete="off" />
        </div>
      )}

      <TechDetails v={v} />

      {v.plan.note && (
        <details className="note">
          <summary>{tr('附带说明（来自')}{v.plan.requestedBy.kind === 'dapp' ? tr('网站') : v.plan.requestedBy.kind === 'wallet-ui' ? tr('钱包') : 'AI'}{tr('，不作为确认依据）')}</summary>
          <p className="small">{sanitizeText(v.plan.note, 1000)}</p>
        </details>
      )}

      {needPassword && !result && (
        <div className="card">
          <label>{needPassword === 'unlock' ? tr('钱包已锁定，输入密码解锁') : tr('输入钱包密码确认')}</label>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} data-testid="confirm-password" autoFocus />
          {needPassword === 'unlock' && <button onClick={doUnlock} disabled={busy || !password}>{tr('解锁')}</button>}
        </div>
      )}
      {hasAuth === false && !needPassword && mode?.canApprove && <p className="warnc small">{tr('未启用系统验证，用密码确认较弱。')}</p>}

      {result && <p className="okc" data-testid="result">{result}</p>}
      {err && <p className="err" role="alert" data-testid="error">{err}</p>}

      {!result && mode?.canApprove && (!acksOk || !tailOk) && (
        <p className="todo small" role="status" data-testid="todo">{!acksOk ? tr('请先勾选上方的提示') : tr('请填写收款地址的最后 4 位')}</p>
      )}
      <div className="row actions">
        {result ? <button className="primary" onClick={() => window.close()} data-testid="close">{tr('关闭')}</button> : <button onClick={doReject} disabled={busy} data-testid="reject">{tr('拒绝')}</button>}
        <span className="spacer" />
        {result ? null : mode?.canApprove ? (
          <button className="primary" onClick={doApprove} disabled={!ready || busy || !acksOk || !tailOk || !!result || needPassword === 'unlock'} data-testid="approve">
            {hasAuth ? tr('确认并验证身份') : tr('确认')}
          </button>
        ) : (
          <span className="err" data-testid="blocked">{tr('此请求已被阻止，不能确认')}</span>
        )}
      </div>
    </div>
  );
}

type SiteRequest = { origin: string } & (
  | { kind: 'connect'; networkId: string; current?: string }
  | { kind: 'addNetwork'; network: SiteNetwork; switches: boolean }
  | { kind: 'watchAsset'; networkId: string; token: { address: string; symbol: string; decimals: number } }
);

/** 网站请求添加网络或代币。 */
function SiteAdd({ info, site, network, ready, err, onApprove, onReject }: {
  info: Exclude<SiteRequest, { kind: 'connect' }>; site: React.ReactNode; network?: Network; ready: boolean; err?: string; onApprove: () => void; onReject: () => void;
}) {
  return (
    <div className="page">
      <header className="confirm-head"><h1>{info.kind === 'addNetwork' ? tr('添加新网络') : tr('添加代币')}</h1></header>
      <p>{tr('网站')}{' '}{site}{' '}{info.kind === 'addNetwork' ? tr('请求添加一个网络。') : tr('请求把一个代币加到资产列表。')}</p>
      <dl className="details" style={{ marginTop: 10 }} data-testid="site-add">
        {info.kind === 'addNetwork' ? (
          <>
            <dt>{tr('网络名称')}</dt><dd>{info.network.name}</dd>
            <dt>{tr('链 ID')}</dt><dd className="mono">{info.network.chainId}</dd>
            <dt>{tr('原生币')}</dt><dd>{info.network.nativeSymbol}</dd>
            <dt>RPC</dt><dd className="mono small">{info.network.rpcUrl}</dd>
            {info.network.explorerUrl && <><dt>{tr('区块浏览器')}</dt><dd className="mono small">{info.network.explorerUrl}</dd></>}
          </>
        ) : (
          <>
            <dt>{tr('网络')}</dt><dd>{network?.name ?? tr('未知')}</dd>
            <dt>{tr('符号')}</dt><dd>{info.token.symbol}</dd>
            <dt>{tr('合约地址')}</dt><dd><Address value={info.token.address} /></dd>
          </>
        )}
      </dl>
      <p className="warnc small">{info.kind === 'addNetwork'
        ? tr('名称和 RPC 由网站提供。这个 RPC 会看到你的地址，也可能给出假的余额和模拟结果，只在信任该网站时添加。')
        : tr('符号谁都能起，认代币只看合约地址')}</p>
      {info.kind === 'addNetwork' && info.switches && <p className="muted small">{tr('添加后，该网站会切换到这个网络。')}</p>}
      {err && <p className="err" role="alert" data-testid="error">{err}</p>}
      <div className="row actions">
        <button onClick={onReject} data-testid="reject">{tr('拒绝')}</button>
        <span className="spacer" />
        <button className="primary" disabled={!ready} data-testid="approve" onClick={(ev) => { if (ev.isTrusted) onApprove(); }}>{tr('添加')}</button>
      </div>
    </div>
  );
}

function ConnectConfirm({ id, unavailable }: { id: string; unavailable: OnUnavailable }) {
  const [info, setInfo] = useState<SiteRequest>();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [choice, setChoice] = useState<string>();
  const [preferred, setPreferred] = useState<{ account: string; vault?: string }>();
  const options = useAsync(async () => {
    if (info?.kind !== 'connect') return;
    const [list, hyd] = await Promise.all([
      call<{ vaults: Vault[] }>('safeList'),
      call<{ networks: HydoriaNetwork[]; selected: string | null }>('hydoriaNetworks'),
    ]);
    return { vaults: list.vaults, hydoria: hyd.networks.find(n => n.id === hyd.selected) };
  }, [], info?.kind);
  useLive(options.reload);
  const hydoria = options.data?.hydoria;
  const [ready, setReady] = useState(false);
  const [err, setErr] = useState<string>();
  const [network, setNetwork] = useState<Network>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    (async () => {
      const r = await call('getPlan', { connect: id }).catch(unavailable);
      if (!r) return;
      const st = await call('state').catch(unavailable);
      if (!st) return;
      if (syncPrefs(st.settings)) return;
      setAccounts(st.accounts);
      const target = r.connect.kind === 'addNetwork' ? undefined : r.connect.networkId;
      const net = st.networks.find((n: Network) => n.id === target);
      setNetwork(net);
      if (r.connect.kind !== 'connect') return setInfo(r.connect);
      const { current } = r.connect;
      const own = current
        ? st.accounts.find((a: Account) => a.address.toLowerCase() === current.toLowerCase())
        : st.accounts.find((a: Account) => a.index === st.selectedAccount) ?? st.accounts[0];
      setPreferred({ account: own ? `a:${own.index}` : '', vault: current ?? st.selectedVault });
      setInfo(r.connect);
      if (!st.unlocked) setErr(tr('钱包已锁定：连接只授权读取地址，无需解锁'));
    })().catch((e) => setErr(describeError(e)));
    const t = setTimeout(() => setReady(true), 1000);
    return () => clearTimeout(t);
  }, [id]);
  if (!info || (info.kind === 'connect' && !options.data && !options.error)) return <div className="page"><p className="muted">{err ?? tr('加载中…')}</p></div>;
  const site = <b className="mono" data-testid="connect-origin">{sanitizeText(info.origin, 120)}</b>;
  const answer = async (payload: Record<string, unknown>) => {
    setBusy(true);
    setErr(undefined);
    try {
      await call('approve', { connect: id, hydoriaDomain: hydoria?.chainDomain ?? null, ...payload });
      window.close();
    } catch (e) {
      if (e instanceof Error && e.message === 'HYDORIA_NETWORK_CHANGED') options.reload();
      setErr(describeError(e));
    } finally {
      setBusy(false);
    }
  };
  const refuse = async () => { await call('reject', { connect: id }).catch(() => {}); window.close(); };
  if (info.kind !== 'connect') return <SiteAdd info={info} site={site} network={network} ready={ready && !busy} err={err} onApprove={() => answer({})} onReject={refuse} />;
  const vaults = (options.data?.vaults ?? []).filter(v => v.chainId === network?.chainId);
  const vault = vaults.find(v => v.address.toLowerCase() === preferred?.vault?.toLowerCase());
  const selected = choice ?? (vault ? `v:${vault.address}` : preferred?.account ?? '');
  const sel = selected.startsWith('v:') && !vaults.some(v => `v:${v.address}` === selected) ? '' : selected;
  return (
    <div className="page">
      <header className="confirm-head"><h1>{tr('连接请求')}</h1></header>
      <p>{tr('网站')}{' '}{site}{' '}{tr('请求读取你的账户地址。')}</p>
      <p className="small" data-testid="connect-network">{tr('EVM 网络')}{' '}<b>{network?.name ?? tr('未知')}</b>{network?.testnet && <span className="badge test">{tr('测试网')}</span>}</p>
      {hydoria && <p className="small" data-testid="connect-hydoria">{tr('Hydoria 网络')}{' '}<b>{hydoria.name}</b>{hydoria.kind !== 'mainnet' && <span className="badge test">{hydoria.kind === 'local' ? tr('本地链') : tr('测试网')}</span>}</p>}
      <p className="muted small">{tr('网站可以读取所选地址和网络信息，签名和交易仍需单独确认。')}</p>
      {!!options.error && <p role="alert" className="err small">{describeError(options.error)}</p>}
      {!sel && info.current && <p className="warnc small" data-testid="connection-unavailable">
        {tr('原授权地址在本机不可用，请重新选择。')}<br /><Address value={info.current} />
      </p>}
      <label>{tr('选择向网站暴露的地址')}</label>
      <select value={sel} onChange={(e) => setChoice(e.target.value)} data-testid="connect-account">
        {!sel && <option value="" disabled>{tr('请选择地址')}</option>}
        <optgroup label={tr('普通账户')}>
          {accounts.map((a) => <option key={a.index} value={`a:${a.index}`}>{a.label} · {a.address.slice(0, 8)}…{a.address.slice(-6)}</option>)}
        </optgroup>
        {vaults.length > 0 && (
          <optgroup label={tr('抗量子保险箱')}>
            {vaults.map((x) => <option key={x.address} value={`v:${x.address}`}>{x.label} · {x.threshold}/{x.members.length} · {x.address.slice(0, 8)}…{x.address.slice(-6)}</option>)}
          </optgroup>
        )}
      </select>
      {vaults.length > 0 && !sel.startsWith('v:') && <p className="muted small" data-testid="connect-vault-hint">{tr('也可选择 {length} 个保险箱。', { length: vaults.length })}</p>}
      {sel.startsWith('v:') && <p className="warnc small">{tr('网站发起的交易会转为待签提案，需 {0} 人签名。不支持消息签名。', { 0: vaults.find((x) => `v:${x.address}` === sel)?.threshold ?? 2 })}</p>}
      <div className="row actions">
        <button onClick={refuse} data-testid="reject">{tr('拒绝')}</button>
        <span className="spacer" />
        <button className="primary" disabled={!ready || busy || !sel || !options.data || !!options.error} data-testid="approve" onClick={(ev) => {
          if (ev.isTrusted) void answer(sel.startsWith('v:') ? { vault: sel.slice(2) } : { accountIndex: Number(sel.slice(2)) });
        }}>{tr('连接')}</button>
      </div>
      {err && <p className="muted small">{err}</p>}
    </div>
  );
}

function ApprovedResult({ outcome }: { outcome: PlanReply['outcome'] }) {
  const labels: Record<string, string> = {
    signed: tr('已签名'), submitted: tr('已发出'), included: tr('已上链，等待最终确认'),
    finalized: tr('已确认'), failed: tr('执行失败'), dropped: tr('已作废'), unknown: tr('核对中'),
  };
  return <div className="page" role="status" data-testid="approved-result" data-status={outcome?.execStatus ?? 'approved'}>
    <h2>{tr('请求已批准，请勿重复发起。')}</h2>
    <p data-testid="result" style={{ overflowWrap: 'anywhere' }}>
      {businessLabel(outcome?.business) ?? broadcastLabel(outcome?.execStatus, outcome?.broadcastPhase) ?? labels[outcome?.execStatus ?? ''] ?? tr('请查看请求记录核对结果。')} {outcome?.txHash}
    </p>
    <button onClick={() => window.close()}>{tr('关闭')}</button>
  </div>;
}

function App() {
  const planId = params.get('plan');
  const connect = params.get('connect');
  const [ended, setEnded] = useState<string>();
  const submitting = useRef(false);
  const [approved, setApproved] = useState<PlanReply>();
  const onClosed = useCallback((reply: PlanReply) => {
    if (reply.plan.status === 'approved') setApproved(reply);
    else setEnded(reply.plan.endReason ?? reply.plan.status);
  }, []);
  const [recovering, setRecovering] = useState(false);
  const unavailable = useCallback((error: unknown) => {
    if (error instanceof Error && ['UNKNOWN_PLAN', 'UNKNOWN_REQUEST'].includes(error.message)) setEnded(error.message === 'UNKNOWN_REQUEST' ? 'ended' : 'unknown');
    else setRecovering(true);
  }, []);
  useEffect(() => {
    if (ended || (!connect && !planId)) return;
    if (approved && (!approved.outcome?.execStatus || ['finalized', 'failed', 'dropped'].includes(approved.outcome.execStatus))) return;
    let disposed = false;
    let pending = false;
    const check = async () => {
      if (pending) return;
      pending = true;
      try {
        const reply = await call('getPlan', connect ? { connect } : { planId });
        const { plan } = reply;
        if (disposed) return;
        if (plan && plan.status !== 'awaiting') {
          if (plan.status !== 'approved' || recovering || !submitting.current) onClosed(reply);
          setRecovering(false);
        }
        else if (recovering) setRecovering(false);
      } catch (error) {
        if (!disposed) unavailable(error);
      } finally {
        pending = false;
      }
    };
    const off = onEvent(e => {
      if (planId && e.event === 'planClosed' && e.planId === planId) setEnded(String(e.reason));
      if (e.event === 'changed') void check();
    });
    window.addEventListener('focus', check);
    const timer = setInterval(check, 2000);
    return () => {
      disposed = true;
      off();
      clearInterval(timer);
      window.removeEventListener('focus', check);
    };
  }, [connect, planId, ended, recovering, unavailable, onClosed, approved]);
  if (approved) return <ApprovedResult outcome={approved.outcome} />;
  if (ended) return <div className="page" data-testid="request-ended">{
    ended === 'PLAN_EXPIRED' || ended === 'expired' ? tr('确认窗口已过期，没有发出。可以重新发起。') :
    ended === 'USER_REJECTED' ? tr('你已拒绝这笔交易。') :
    ended === 'unknown' ? tr('无法核对结果，请先查看交易记录。') : tr('请求已结束，请重新发起。')
  }</div>;
  if (recovering) return <div className="page" role="status" data-testid="request-recovering">{tr('暂时无法核对请求，正在重试…')}</div>;
  if (connect) return <ConnectConfirm id={connect} unavailable={unavailable} />;
  if (planId) return <PlanConfirm planId={planId} unavailable={unavailable} onClosed={onClosed} submitting={submitting} />;
  return <p>{tr('无效请求')}</p>;
}

watchBackground();
createRoot(document.getElementById('root')!).render(<StrictMode><SessionBoundary><App /></SessionBoundary></StrictMode>);
