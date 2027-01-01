// 扩展内的领域类型。与 Rust 侧 JSON 字段一致的部分见 crates/bindings-wasm。
import type { Hex } from './hex';

export interface Network {
  /** CAIP-2，例如 eip155:1 */
  id: string;
  chainId: number;
  name: string;
  /** 多个 RPC 用于交叉核对余额与 nonce（架构 §2.2 约束 8） */
  rpcUrls: string[];
  nativeSymbol: string;
  explorerUrl?: string;
  testnet: boolean;
  custom?: boolean;
}

export interface Account {
  index: number;
  address: string;
  label: string;
}

export interface Token {
  networkId: string;
  address: string;
  symbol: string;
  decimals: number;
  /** 用户手动添加（元数据来自链上，不可信，见 TM 地址投毒） */
  addedAt: number;
}

/** 请求来源：由宿主判定，不取请求自报值（TM-01）。 */
export interface RequestSource {
  chatSession?: string;
  grantId?: string;
  connectedAt?: number;
  kind: 'wallet-ui' | 'chat' | 'custom-page' | 'dapp';
  origin?: string;
  /** 例如页面标题或 DApp 名称，只作展示，不可信 */
  label?: string;
  /** AI 对话发起时：这个对话读过哪些网站。读过网页的对话可能被网页内容误导，确认窗口据此提示 */
  web?: string[];
  /** 收款地址没有在用户自己的消息里出现过，也不是已保存的收款人（可能来自网页） */
  webUnverifiedTo?: boolean;
}

export type RiskLevel = 'standard' | 'elevated' | 'high' | 'blocked';

export interface RiskFinding {
  code: string;
  level: RiskLevel;
  /** 中文说明，由钱包可信代码生成 */
  message: string;
}

export interface Simulation {
  /** ok：模拟成功；revert：模拟失败；unavailable：RPC 不支持或出错 */
  status: 'ok' | 'revert' | 'unavailable';
  detail?: string;
  /** 交叉核对：多个 RPC 的余额与 nonce 是否一致 */
  crossCheck: 'consistent' | 'inconsistent' | 'single-source';
  /** 合约调用的预计资产变化；节点不支持时没有 */
  changes?: SimChanges;
}

/** 模拟得出的本账户资产变化（不含手续费）。来自节点和合约事件，只作参考。 */
export interface SimChanges {
  /** 原生币净变化，最小单位，转出为负 */
  native: string;
  /** known：用户自己添加过的代币；其余的符号和精度来自合约，不可信 */
  tokens: { token: string; amount: string; symbol?: string; decimals?: number; known?: boolean }[];
  nfts: { token: string; id: string; amount: string; out: boolean }[];
  approvals: { token: string; spender: string }[];
}

export interface PlanBase {
  endReason?: string;
  endedAt?: number;
  planId: string;
  revision: number;
  networkId: string;
  chainId: number;
  accountIndex: number;
  from: string;
  expiresAt: number;
  policyVersion: string;
  digest: Hex;
  requestedBy: RequestSource;
  /** AI 或 DApp 的附带说明：折叠显示，标明不作为确认依据 */
  note?: string;
  createdAt: number;
  status: 'awaiting' | 'approved' | 'rejected' | 'expired';
  simulation?: Simulation;
  /** 授权对象里有普通账户（不是合约） */
  spenderIsAccount?: boolean;
}

export interface TxPlan extends PlanBase {
  safeProposalId?: Hex;
  kind: 'evm-tx';
  unsignedTx: Hex;
  /** 资产元数据（代币转账时显示单位），来自用户已添加的代币表 */
  tokenHint?: { address: string; symbol: string; decimals: number };
  /** 网站指定了手续费，但钱包按自己的估算出价：在确认窗口说明 */
  siteFeeIgnored?: boolean;
}

export interface MessagePlan extends PlanBase {
  kind: 'evm-message';
  messageKind: 'personal' | 'typedDataV4';
  payload: Hex;
}

/** Bitcoin 计划的待签结构（与 bindings-wasm `BtcPlanJson` 一致，摘要由 Rust 计算）。 */
export interface BtcPlanJson {
  planId: string;
  revision: number;
  network: BtcNetworkName;
  accountIndex: number;
  inputs: { txid: string; vout: number; value: string; kind: BtcKind; change: number; index: number }[];
  outputs: { address: string; value: string; changeKind?: BtcKind; changeIndex?: number }[];
  lockTime: number;
  expiresAt: number;
  policyVersion: string;
}

export type BtcNetworkName = 'bitcoin' | 'testnet' | 'signet' | 'regtest';
export type BtcKind = 'p2wpkh' | 'p2tr';

export interface BtcPlan extends PlanBase {
  kind: 'btc-tx';
  btc: BtcPlanJson;
  /** 来自导入的 PSBT：原文（base64）与签名后是否广播 */
  psbt?: { original: string; broadcast: boolean };
  /** 估算的费率（聪/vB），只作显示 */
  feeRate: number;
}

/** Safe 交易（与 bindings-wasm `SafeTxJson` 一致；金额与 nonce 为十进制字符串）。 */
export interface SafeTxJson {
  to: string;
  value: string;
  data: Hex;
  /** 0 = call，1 = delegatecall */
  operation: number;
  nonce: string;
}

/** 保险箱成员签名计划（ADR-006 修订 2）：本钱包以第 ownerIndex 号成员密钥对 safeTxHash 签名。 */
export interface SafeOwnerPlan extends PlanBase {
  kind: 'safe-owner';
  safe: string;
  ownerIndex: number;
  hybrid: boolean;
  tx: SafeTxJson;
  safeTxHash: Hex;
  proposalId: Hex;
}

/**
 * Hydoria 原生意图（Ledger 控制）：以 EIP-712 typed data 签名（钱包账户 = 以太坊地址），
 * 组装成 NUP7 后提交到网关 /v3/lanes/native。payload 为 typed data 的 JSON（十六进制），与 evm-message 一致。
 */
export interface HydoriaPlan extends PlanBase {
  kind: 'hydoria-native';
  messageKind: 'typedDataV4';
  payload: Hex;
  hydoria: {
    gasPrice?: string;
    returnMove?: import('./hydoria').ReturnMove;
    networkId: string;
    networkName: string;
    gateway: string;
    canonicalIntent: string;
    requestId: string;
    signingDigest: string;
    evmChainId: number;
    chainDomain: string;
    /** 后台读到的余额（atoms，显示用） */
    balanceBefore?: string;
    /** cosign：作为多签成员签名，签名存入待签请求；submit：钱包签名并提交；sign：只签名，已签帧交还网站（DApp 的 hydoria_signNativeIntent） */
    mode?: 'submit' | 'sign' | 'cosign';
    /** 新成员同意加入多签：此时没有 canonicalIntent，待签数据是 AcceptPolicy */
    policy?: import('./hydoria').MultisigPolicy;
    /** 给已有子账户改名时，它在链上现在的名字；开立时没有 */
    subName?: string;
    /** 撤销确认时展示的链上代理资料，签名目标仍是槽位。 */
    revokedAgent?: { name: string; address: string | null };
  };
}

/** 已提交的 Hydoria 原生请求（保存在 KV.hydoriaActions，保留所有待处理记录及最近 200 条终态记录）。 */
export interface HydoriaAction {
  nextCheckAt?: number;
  retryCount?: number;
  operation?: import('./hydoria').HydoriaOp;
  refusalCode?: string;
  lane?: 'spot' | 'perp';
  chainDomain?: string;
  planId: string;
  requestId: string;
  actionId: string;
  networkId: string;
  account: string;
  /** 已签 NUP7（十六进制）：回复丢失时原样重发是安全的（内容寻址、nonce 在执行时检查） */
  frame: string;
  summary: string;
  state: 'pending' | 'accepted' | 'certified' | 'ordered' | 'executed' | 'expired' | 'refused';
  rejected?: number;
  height?: number;
  error?: string;
  createdAt: number;
  updatedAt: number;
}

export type Plan = TxPlan | MessagePlan | BtcPlan | SafeOwnerPlan | HydoriaPlan;

/** 保险箱基础合约（按链）。 */
export interface SafeDeployment {
  chainId: number;
  f1600Helper: string;
  verifier: string;
  verifierCodeHash: string;
  ownerFactory: string;
  singleton: string;
  singletonCodeHash: string;
  proxyFactory: string;
}

/** 保险箱成员（一个 PQ 所有者适配器）。 */
export interface VaultMember {
  /** A：本机；B：第二台设备；C：恢复助记词；其他为后来加入的成员 */
  role: string;
  adapter: string;
  ecdsa: string;
  mldsaPk: Hex;
  fingerprint: string;
  hybrid: boolean;
  /** 本钱包持有该成员密钥时的成员序号 */
  ownerIndex?: number;
}

/** 抗量子保险箱（Safe v1.4.1 + PQ 所有者适配器）。 */
export interface Vault {
  address: string;
  networkId: string;
  chainId: number;
  label: string;
  threshold: number;
  members: VaultMember[];
  saltNonce: string;
  createdAt: number;
  /** 用户确认已保存备份文件的时间，以及当时的成员集合（成员变了要重新备份） */
  backup?: { at: number; key: string };
}

export interface SafeProposal {
  /** safeTxHash */
  id: Hex;
  vault: string;
  networkId: string;
  chainId: number;
  tx: SafeTxJson;
  signatures: { owner: string; signature: Hex }[];
  status: 'collecting' | 'executing' | 'executed' | 'failed';
  note?: string;
  createdAt: number;
  requestedBy: RequestSource;
  unverified?: boolean;
  rebroadcastHeld?: string;
  nonceConflict?: { height: number; hash: string };
  execTxHash?: Hex;
  execPlanId?: string;
  execBlockNumber?: number;
  execBlockHash?: string;
  execPayment?: PaymentEvidence;
  paymentRetryAt?: number;
  /** 与 Safe 交易服务的同步状态（只在有官方服务的网络上） */
  service?: { synced: boolean; at: number; error?: string };
  /** 换成员提案：执行后用新成员替换旧适配器 */
  swap?: { old: string; member: VaultMember };
}

export type ExecStatus =
  | 'signed' // 已签名并持久化，尚未广播
  | 'submitted'
  | 'unknown' // 广播超时或 RPC 出错：先查链再决定
  | 'included'
  | 'finalized'
  | 'failed' // 上链但执行失败
  | 'dropped'; // nonce 已被其他交易占用

export interface BusinessOutcome {
  outerStatus: ExecStatus;
  businessStatus: 'pending' | 'executed' | 'failed';
}

export type EvidenceVersion = 2;

export interface BroadcastAttempt {
  phase: 'prepared' | 'sending' | 'unknown' | 'accepted' | 'blocked' | 'superseded';
  sequence: number;
  at: number;
}

export interface PaymentEvidence {
  version?: EvidenceVersion;
  asset: 'native' | 'erc20';
  token?: string;
  amount?: string;
  blockHash?: string;
  chainId: number;
  payer: string;
  recipient: string;
  txHash: Hex;
}

export type HistoryVersion = string;

export interface Execution {
  /** 仅终态复核使用，不把交易退回可广播状态。 */
  reviewedAt?: number;
  replacementHash?: string;
  replacementBlockNumber?: number;
  replacementBlockHash?: string;
  terminalAt?: number;
  historyVersion?: HistoryVersion;
  receiptConflict?: boolean;
  finalityCheck?: 'conflict' | 'checked';
  paymentEvidence?: PaymentEvidence;
  broadcast?: BroadcastAttempt;
  safeProposalId?: Hex;
  /** 仅供展示。执行器始终读取原始外层状态。 */
  business?: BusinessOutcome;
  /** 仅用于本地对账，不能随业务状态直接发送给 AI。 */
  paymentRecipient?: string;
  /** 仅供记录页展示：从已签交易读出的转出金额，不入库。 */
  payment?: { amount: string; symbol: string; decimals: number };
  planId: string;
  digest: Hex;
  networkId: string;
  chainId: number;
  from: string;
  nonce: number;
  raw: Hex;
  txHash: Hex;
  status: ExecStatus;
  attempts: number;
  lastError?: string;
  createdAt: number;
  updatedAt: number;
  blockNumber?: number;
  blockHash?: string;
  receiptStatus?: '0x0' | '0x1';
  gasUsed?: string;
  effectiveGasPrice?: string;
  report?: PostTradeReport;
  requestedBy: RequestSource;
  /** 付款对象（原生币收款人或代币收款人），用于地址投毒比对 */
  counterparty?: string;
  /** 链类型；缺省为 EVM */
  chain?: 'evm' | 'btc';
  /** Bitcoin：付款金额与手续费（聪） */
  btcAmount?: string;
  btcFee?: string;
  /** 导入 PSBT 签名后的已终结 PSBT（base64） */
  sealedHold?: string;
  signedPsbt?: string;
  /** 只签名不广播（用户在导入 PSBT 时选择），直到用户手动广播 */
  hold?: boolean;
}

/** 交易后总结（架构 §10.5）。数字全部由确定性代码计算。 */
export interface PostTradeReport {
  planId: string;
  txHash: Hex;
  status: ExecStatus;
  networkId: string;
  feeWei: string;
  /** 手续费的精度（EVM 18，Bitcoin 8）；缺省 18 */
  feeDecimals?: number;
  nativeSymbol: string;
  balanceChanges: Array<{ asset: string; symbol: string; decimals: number; before: string; after: string; delta: string }>;
  allowanceChanges: Array<{ token: string; spender: string; before: string; after: string }>;
  generatedAt: number;
  /** AI 叙述（可选），与数字区分开显示 */
  narrative?: string;
}

export interface Recipient {
  address: string;
  label: string;
  addedAt: number;
  /** 已成功付款次数 */
  uses: number;
}

export interface DappConnection {
  origin: string;
  accounts: string[];
  networkId: string;
  grantId?: string;
  connectedAt: number;
}

export interface AuditEvent {
  id?: number;
  at: number;
  actor: string;
  action: string;
  detail: string;
}
