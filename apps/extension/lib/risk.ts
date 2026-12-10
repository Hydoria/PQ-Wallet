// 风险引擎（架构 §10.3 第 4 条）：确定性规则，输入只来自待签数据解码与本地记录。
import { decodeCall, type DecodedCall, type VaultDeployCall } from './abi';
import { assessAddress, sameAddress, type AddressContext } from './address-safety';
import { hexToBytes } from './hex';
import { sanitizeText } from './text-safety';
import type { RiskFinding, RiskLevel, Simulation } from './types';
import { MAX_UINT256 } from './units';
import { tr } from '@/lib/i18n';

export const LEVEL_ORDER: RiskLevel[] = ['standard', 'elevated', 'high', 'blocked'];

export function maxLevel(fs: RiskFinding[]): RiskLevel {
  let i = 0;
  for (const f of fs) i = Math.max(i, LEVEL_ORDER.indexOf(f.level));
  return LEVEL_ORDER[i]!;
}

/** 来自 bindings-wasm `evm_decode_unsigned` 的结构。 */
export interface DecodedTx {
  chainId: number;
  nonce: number;
  to: string | null;
  value: string;
  data: string;
  gasLimit: number;
  maxFeePerGas: string;
  maxPriorityFeePerGas: string;
  maxFeeWei: string;
  signingHash: string;
}

export interface TxRiskInput {
  decoded: DecodedTx;
  expectedChainId: number;
  /** 目标地址是否为合约（null 表示未知） */
  toIsContract: boolean | null;
  nativeBalance?: bigint;
  simulation?: Simulation;
  addressCtx: AddressContext;
  /** 签名计划的有效期（秒） */
  expiresAt: number;
  now: number;
  /** 来源于外部内容的地址（AI 由外部文本提出、DApp 发起） */
  externalSource: boolean;
  /** 目标是内置保险箱工厂时的解码结果（WASM safe_decode_deploy_call）；null 表示不是 */
  vaultDeploy?: VaultDeployCall | null;
  /** 创建保险箱时：成员与门限是否与本机登记的某个保险箱一致（确认窗口核对） */
  vaultKnown?: boolean;
}

const UNLIMITED = MAX_UINT256 >> 1n; // ≥ 2^255 视为无限

export function assessTx(i: TxRiskInput): { findings: RiskFinding[]; level: RiskLevel; call: DecodedCall } {
  const f: RiskFinding[] = [];
  const d = i.decoded;
  if (d.chainId !== i.expectedChainId) {
    f.push({ code: 'CHAIN_MISMATCH', level: 'blocked', message: tr('交易链 ID {chainId} 与当前网络 {expectedChainId} 不一致', { chainId: d.chainId, expectedChainId: i.expectedChainId }) });
  }
  if (i.now >= i.expiresAt) f.push({ code: 'PLAN_EXPIRED', level: 'blocked', message: tr('签名计划已过期，请重新发起') });

  const vd = d.to === null ? null : i.vaultDeploy;
  const call: DecodedCall =
    d.to === null ? { kind: 'unknown', selector: 'create' }
    : vd?.kind === 'adapter' ? { kind: 'vault-adapter', ecdsa: vd.ecdsa }
    : vd?.kind === 'create' ? { kind: 'vault-create', owners: vd.owners, threshold: vd.threshold, clean: vd.clean }
    : decodeCall(d.data);
  const value = BigInt(d.value);

  if (d.to === null) {
    f.push({ code: 'CONTRACT_CREATION', level: 'high', message: tr('这是一笔合约部署交易') });
  } else {
    switch (call.kind) {
      case 'none':
        f.push(...assessAddress(d.to, i.addressCtx, '收款人'));
        if (i.toIsContract) f.push({ code: 'SEND_TO_CONTRACT', level: 'elevated', message: tr('收款地址是合约，请确认对方能接收原生币') });
        break;
      case 'erc20-transfer':
        f.push(...assessAddress(call.to, i.addressCtx, '收款人'));
        if (i.toIsContract === false) f.push({ code: 'TOKEN_NOT_CONTRACT', level: 'high', message: tr('代币地址上没有合约代码') });
        break;
      case 'erc20-transferFrom':
        f.push({ code: 'TRANSFER_FROM', level: 'elevated', message: tr('代他人转出代币（transferFrom）') });
        f.push(...assessAddress(call.to, i.addressCtx, '收款人'));
        break;
      case 'erc20-approve':
      case 'erc20-increaseAllowance':
        f.push(...assessAddress(call.spender, i.addressCtx, '授权对象').filter((x) => x.code !== 'FIRST_TIME_RECIPIENT'));
        if (call.kind === 'erc20-approve' && call.amount === 0n) {
          f.push({ code: 'REVOKE_ALLOWANCE', level: 'standard', message: tr('撤销代币授权') });
        } else if (call.amount >= UNLIMITED) {
          f.push({ code: 'UNLIMITED_APPROVAL', level: 'high', message: tr('无限额度授权：对方可随时转走该代币的全部余额') });
        } else {
          f.push({ code: 'TOKEN_APPROVAL', level: 'elevated', message: tr('代币授权：对方可在额度内转走你的代币') });
        }
        break;
      case 'setApprovalForAll':
        f.push(
          call.approved
            ? { code: 'APPROVAL_FOR_ALL', level: 'high', message: tr('授权对方转走该合约下你的全部 NFT（setApprovalForAll）') }
            : { code: 'REVOKE_APPROVAL_FOR_ALL', level: 'standard', message: tr('撤销 NFT 全部授权') },
        );
        break;
      case 'permit2-approve':
        f.push(
          call.amount === 0n
            ? { code: 'REVOKE_PERMIT2_APPROVAL', level: 'standard', message: tr('撤销 Permit2 授权') }
            : { code: 'PERMIT2_APPROVAL', level: 'high', message: tr('Permit2 授权：对方可在额度与有效期内转走代币') },
        );
        break;
      case 'vault-adapter':
        if (value > 0n) f.push({ code: 'VALUE_TO_FACTORY', level: 'high', message: tr('部署适配器不需要附带转账') });
        break;
      case 'vault-create':
        if (value > 0n) f.push({ code: 'VALUE_TO_FACTORY', level: 'high', message: tr('创建保险箱不需要附带转账') });
        if (!call.clean) f.push({ code: 'VAULT_SETUP_EXTRA', level: 'high', message: tr('保险箱初始化含额外设置（模块、回调、付费或不允许的门限），不是本钱包生成的') });
        if (i.vaultKnown === false) f.push({ code: 'VAULT_CREATE_UNKNOWN', level: 'high', message: tr('成员或门限与本机登记的保险箱不一致') });
        break;
      case 'unknown':
        f.push({ code: 'UNDECODED_CALL', level: 'high', message: tr('无法解码的合约调用（函数 {selector}），钱包不能说明它会做什么', { selector: call.selector }) });
        break;
    }
  }
  if (i.nativeBalance !== undefined && value + BigInt(d.maxFeeWei) > i.nativeBalance) {
    f.push({ code: 'INSUFFICIENT_BALANCE', level: 'elevated', message: tr('余额可能不足以支付金额与最高手续费') });
  }
  const sim = i.simulation;
  if (sim) {
    if (sim.status === 'revert') f.push({ code: 'SIMULATION_REVERT', level: 'elevated', message: tr('模拟执行失败：{0}', { 0: sanitizeText(sim.detail, 120) }) });
    if (sim.status === 'unavailable') f.push({ code: 'SIMULATION_UNAVAILABLE', level: 'elevated', message: tr('无法模拟执行，结果未知') });
    if (sim.crossCheck === 'inconsistent') f.push({ code: 'RPC_INCONSISTENT', level: 'elevated', message: tr('多个 RPC 返回的余额或 nonce 不一致') });
  }
  if (i.externalSource && (call.kind === 'vault-adapter' || call.kind === 'vault-create')) {
    // 保险箱部署只应由钱包自己的保险箱页面发起；网站或 AI 发起的，成员不是你核对过的
    f.push({ code: 'EXTERNAL_VAULT_DEPLOY', level: 'high', message: tr('由外部来源发起的保险箱部署：成员不是你在钱包里核对过的') });
  }
  if (i.externalSource && call.kind !== 'none' && call.kind !== 'erc20-transfer') {
    // 外部来源发起的权限变化，至少升高
    if (!f.some((x) => LEVEL_ORDER.indexOf(x.level) >= 1)) f.push({ code: 'EXTERNAL_REQUEST', level: 'elevated', message: tr('由外部来源发起') });
  }
  return { findings: f, level: maxLevel(f), call };
}

// ---------------------------------------------------------------------------
// 消息签名语义（架构 §10.8）
// ---------------------------------------------------------------------------

export interface TypedDataInfo {
  signingHash: string;
  primaryType: string;
  domainChainId: number | null;
  verifyingContract: string | null;
  domainName: string | null;
}

const PERMIT2 = '0x000000000022D473030F116dDEE9F6B43aC78BA3';
const SEAPORT_TYPES = new Set(['OrderComponents', 'BulkOrder']);
const PERMIT_TYPES = new Set(['Permit', 'PermitSingle', 'PermitBatch', 'PermitTransferFrom', 'PermitBatchTransferFrom', 'PermitWitnessTransferFrom']);

export function assessTypedData(info: TypedDataInfo, json: unknown, expectedChainId: number, ctx: AddressContext): RiskFinding[] {
  const f: RiskFinding[] = [];
  if (info.domainChainId !== null && info.domainChainId !== expectedChainId) {
    f.push({ code: 'CHAIN_MISMATCH', level: 'blocked', message: tr('签名域链 ID {domainChainId} 与当前网络 {expectedChainId} 不一致', { domainChainId: info.domainChainId, expectedChainId }) });
  }
  const isPermit2 = info.verifyingContract !== null && sameAddress(info.verifyingContract, PERMIT2);
  if (PERMIT_TYPES.has(info.primaryType) || isPermit2) {
    f.push({ code: 'OFFCHAIN_PERMIT', level: 'high', message: tr('离线授权签名（Permit / Permit2）：签名后对方无需你再次确认即可转走代币') });
    const spender = (json as any)?.message?.spender;
    if (typeof spender === 'string' && /^0x[0-9a-fA-F]{40}$/.test(spender)) {
      f.push(...assessAddress(spender, ctx, '授权对象').filter((x) => x.code !== 'FIRST_TIME_RECIPIENT'));
    }
  } else if (info.domainName === 'Hydoria' && info.primaryType === 'Action') {
    f.push({ code: 'HYDORIA_BLIND_ACTION', level: 'high', message: tr('Hydoria 原生操作签名：内容只以哈希出现，钱包看不到要做什么（可能是转走全部资产）。请让网站改用 hydoria_signNativeIntent，钱包会解码并显示完整内容') });
  } else if (SEAPORT_TYPES.has(info.primaryType)) {
    f.push({ code: 'OFFCHAIN_ORDER', level: 'high', message: tr('NFT/代币挂单签名（Seaport）：签名即同意按单中条件转出资产') });
  } else {
    f.push({ code: 'TYPED_DATA', level: 'elevated', message: tr('结构化数据签名：可能被用于链上操作，请确认来源可信') });
  }
  if (!info.domainChainId) f.push({ code: 'NO_DOMAIN_CHAIN', level: 'elevated', message: tr('签名域未绑定链 ID，可能被跨链重放') });
  return f;
}

export function assessPersonal(payloadHex: string): { findings: RiskFinding[]; text: string | null } {
  const bytes = hexToBytes(payloadHex);
  let text: string | null = null;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    text = null;
  }
  const f: RiskFinding[] = [];
  if (bytes.length === 32 || text === null) {
    f.push({ code: 'BLIND_SIGN', level: 'high', message: tr('要求签名的是不可读的字节（可能是交易或授权的哈希），钱包无法说明其含义') });
  } else {
    f.push({ code: 'PERSONAL_SIGN', level: 'standard', message: tr('签名一段文本消息（不会直接转移资产）') });
  }
  return { findings: f, text };
}

export function confirmMode(level: RiskLevel): { canApprove: boolean; ackRequired: boolean; cooldownMs: number } {
  switch (level) {
    case 'standard':
      return { canApprove: true, ackRequired: false, cooldownMs: 1200 };
    case 'elevated':
      return { canApprove: true, ackRequired: true, cooldownMs: 1500 };
    case 'high':
      return { canApprove: true, ackRequired: true, cooldownMs: 5000 };
    case 'blocked':
      return { canApprove: false, ackRequired: false, cooldownMs: 0 };
  }
}
