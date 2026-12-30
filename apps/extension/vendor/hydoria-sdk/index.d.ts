// 钱包用到的 Hydoria SDK 导出（类型按 SDK 源码 sdk/typescript/src 手写，只覆盖钱包调用的部分）。
export type Address = string;
export type SigningDomainV1 = Readonly<{ evmChainId: bigint; chainDomain: string }>;

export type PreparedNativeIntentV2 = Readonly<{
  canonicalIntent: string;
  requestId: string;
  signingDigest: string;
  domain: SigningDomainV1;
  account: Address;
  signer: Address;
  nonce: bigint;
  module: number;
  action: number;
}>;
export type NativeSignedSubmissionV2 = Readonly<{ canonicalFrame: string; requestId: string }>;
export type KeyProofV1 = Readonly<{ kind: 'wallet' | 'ed25519'; publicKey: string; signature: string }>;
export type NativeProofV1 = Readonly<{ kind: 'key'; proof: KeyProofV1 } | { kind: 'multisig'; proofs: readonly KeyProofV1[] }>;

export const NATIVE_GAS_POLICY_KEY_V1: Uint8Array;
export function decodeNativeGasPolicyV1(value: Uint8Array): { revision: bigint; effectiveHeight: bigint; pricePerUnit: bigint };
type GasBudget = { policyRevision: bigint; maximumUnits: bigint };
export type SubAccountLinkV1 = Readonly<{ master: Address; index: number }>;
export function subAccountAddressV1(master: Address, index: number): Address;

export type SchemeKeyV1 = Readonly<{ scheme: 'secp256k1' | 'ed25519' | 'mldsa65' | 'fndsa512'; key: string }>;
export type KeySignerV1 = Readonly<{ key: SchemeKeyV1; address: Address; signMessage(digest: Uint8Array): Uint8Array | Promise<Uint8Array> }>;
export function secp256k1SignerV1(secretKey: Uint8Array): KeySignerV1;
export function schemeKeyAddressV1(key: SchemeKeyV1): Address;
export type NativeAgentApprovalV1 = Readonly<{ slot: number; name: string; key: SchemeKeyV1; expiresMs: bigint }>;
export function agentPossessionV1(signer: KeySignerV1, chainDomain: string, account: Address, approval: NativeAgentApprovalV1): Promise<string>;
export function encodeApproveAgentV1(approval: NativeAgentApprovalV1, possession: string): Uint8Array;
export function encodeSetSubAccountV1(index: number, name: string): Uint8Array;
export type NativeAccountControlV1 =
  | Readonly<{ kind: 'approve_agent'; approval: NativeAgentApprovalV1; possession: string }>
  | Readonly<{ kind: 'revoke_agent'; slot: number }>
  | Readonly<{ kind: 'revoke_all_agents' }>
  | Readonly<{ kind: 'set_sub_account'; index: number; name: string }>;
export function prepareNativeAccountControlV1(
  header: { domain: SigningDomainV1; account: Address; subAccount?: SubAccountLinkV1; nonce: bigint; preconditions?: { gas: GasBudget } },
  control: NativeAccountControlV1,
): PreparedNativeIntentV2;

export type NativeLedgerRequestV3 = Readonly<{
  domain: SigningDomainV1;
  account: Address;
  subAccount?: SubAccountLinkV1;
  signer?: Address;
  nonce: bigint;
  preconditions?: { gas: GasBudget };
  ledgerRevision: bigint;
  fundsDomain: 'native';
  nativeAsset?: string;
  control:
    | Readonly<{ kind: 'ledger_transfer'; assetId: string; recipient: Address; amount: bigint }>
    | Readonly<{ kind: 'hydo_domain_transfer'; to: 'spot' | 'perp'; amount: bigint }>
    | Readonly<{ kind: 'hydo_domain_transfer'; to: 'evm'; destination: string; amount: bigint }>;
}>;

export function prepareNativeLedgerRequestV3(input: NativeLedgerRequestV3): PreparedNativeIntentV2;
export function nativeIntentTypedDataV2(prepared: PreparedNativeIntentV2): {
  types: Record<string, { name: string; type: string }[]>;
  primaryType: 'Action';
  domain: Record<string, unknown>;
  message: Record<string, unknown>;
};
export type MultisigV1 = Readonly<{ threshold: number; members: readonly Address[] }>;
export const KEY_SCHEMES_V1: Readonly<Record<'secp256k1' | 'ed25519' | 'mldsa65' | 'fndsa512', Readonly<{ byte: number; publicKeyBytes: number; signatureBytes: number }>>>;
export function canonicalMultisigV1(value: MultisigV1): MultisigV1;
export function encodeMultisigV1(value: MultisigV1): Uint8Array;
export function verifyMultisigProofsV1(multisig: MultisigV1, digest: Uint8Array, proofs: readonly KeyProofV1[]): void;
export function sortMultisigProofsV1(proofs: readonly KeyProofV1[]): KeyProofV1[];
export function keyProofSignerV1(proof: KeyProofV1, digest: Uint8Array): Address;
export function encodeKeyProofV1(proof: KeyProofV1): Uint8Array;
export function decodeKeyProofV1(bytes: Uint8Array, offset: number): { proof: KeyProofV1; next: number };
type MigrationHeader = { domain: SigningDomainV1; account: Address; nonce: bigint; preconditions?: { gas: GasBudget } };
export function preparePolicyAcceptanceV2(header: MigrationHeader, expectedRevision: bigint, multisig: MultisigV1): { signingDigest: string; typedData: Record<string, unknown> };
export function prepareAccountMigrationV2(header: MigrationHeader, expectedRevision: bigint, multisig: MultisigV1, acceptances: readonly KeyProofV1[], rules: { keys: { account: { allowed: readonly number[] } } }): PreparedNativeIntentV2;
export function walletProofFromSignatureV1(digest: Uint8Array, signature: string): KeyProofV1;
export function assembleSignedNativeIntentV2(prepared: PreparedNativeIntentV2, proof: NativeProofV1): NativeSignedSubmissionV2;
export function actionDigestV1(domain: SigningDomainV1, action: { account: Address; signer: Address; nonce: bigint; module: number; action: number; payload: Uint8Array }): Uint8Array;
export function nextNativeNonceV1(last?: bigint, now?: bigint): bigint;
export function checksumAddress(a: string): string;
export function parseAddress(a: string, name?: string): Address;
export function laneActionIdV3(signed: Uint8Array): string;

export type InspectedNativeIntentV2 = Readonly<{
  canonicalIntent: string;
  requestId: string;
  chainDomain: string;
  account: Address;
  signer: Address;
  nonce: bigint;
  module: number;
  action: number;
  gas?: GasBudget;
  body:
    | Readonly<{ kind: 'module'; moduleId: number; legCount: number }>
    | Readonly<{ kind: 'kernel-control'; ownerDomain: number; controlKind: number; controlVersion: number; expectedRevision?: bigint; payload: string }>;
}>;
export function inspectNativeIntentV2(canonicalIntent: string, maximumFrameBytes: number): InspectedNativeIntentV2;
export function inspectSignedNativeIntentV2(canonicalFrame: string, maximumFrameBytes: number, domain?: SigningDomainV1): InspectedNativeIntentV2 & { canonicalFrame: string; proof: NativeProofV1 };

export function nativeLedgerRevisionKeyV1(account: Address, domain?: 'native' | 'spot' | 'perp'): Uint8Array;
export function decodeNativeLedgerRevisionV1(bytes: Uint8Array): bigint;
export function nativeAccountModeKeyV1(account: Address): Uint8Array;
export function decodeNativeAccountModeV1(value: Uint8Array | null): { frozen: boolean; multisig: boolean; master: string | null };
export function nativeAccountViewKeyV1(account: Address): Uint8Array;
export function decodeNativeAccountViewV1(value: Uint8Array): Readonly<{
  frozen: boolean; agents: number; multisigRevision: bigint;
  multisig: Readonly<{ threshold: number; members: readonly Address[] }> | null;
  sub: Readonly<{ master: Address; index: number; name: string }> | null;
  subAccounts: readonly number[];
}>;
export function nativeAgentSlotKeyV1(account: Address, slot: number): Uint8Array;
type NativeAgentV1 = Readonly<{ name: string; key: SchemeKeyV1; approvedMs: bigint; expiresMs: bigint; revokedMs: bigint }>;
export function decodeNativeAgentSlotV1(value: Uint8Array): Readonly<{ account: Address; slot: number; frozen: boolean; agents: number; agent: NativeAgentV1 | null }>;
export function nativeAgentLiveV1(agent: NativeAgentV1, timeMs: bigint): boolean;
export const NATIVE_INTENT_RULES_KEY_V2: Uint8Array;
export function decodeNativeIntentRulesV2(value: Uint8Array): Readonly<{ maximumAgents: number }>;
export function nativeSignerNoncesKeyV1(signer: Address): Uint8Array;
export function decodeNativeSignerNoncesV1(bytes: Uint8Array): readonly bigint[];

export type LaneDomainV3 = 'native' | 'spot' | 'perp' | 'evm';
export type LaneActionStatusV3 = Readonly<{ state: 'pending' | 'accepted' | 'certified' | 'ordered' | 'executed' | 'expired'; batch?: string; index?: number; height?: number; applied?: string; rejected?: number }>;
export class LaneGatewayErrorV3 extends Error {
  readonly httpStatus: number;
  readonly code: string;
  readonly retryAfterMs: number | null;
  readonly status: LaneActionStatusV3 | null;
  get retryable(): boolean;
}
export class LaneGatewayClientV3 {
  constructor(options: { baseUrl: string; fetch?: typeof fetch; maximumResponseBytes?: number });
  submit(lane: LaneDomainV3, signed: Uint8Array, signal?: AbortSignal, waitExecuted?: boolean): Promise<{ id: string; status: LaneActionStatusV3 }>;
  submitNative(submission: NativeSignedSubmissionV2, signal?: AbortSignal): Promise<{ id: string; status: LaneActionStatusV3 }>;
  status(id: string, signal?: AbortSignal): Promise<LaneActionStatusV3>;
  signingDomain(signal?: AbortSignal): Promise<SigningDomainV1>;
  domains(signal?: AbortSignal): Promise<{ chainDomain: string; protocolDomain: string }>;
  head(signal?: AbortSignal): Promise<{ height: number; timeMs: number }>;
  balance(domain: LaneDomainV3, account: Address, asset: string, signal?: AbortSignal): Promise<{ height: number; amount: bigint }>;
  read(domain: LaneDomainV3, key: Uint8Array, signal?: AbortSignal): Promise<{ height: number; value: Uint8Array | null }>;
}

type ReturnTransfer = { to: 'native'; asset: string; amount: bigint };
type OwnerFrame = PreparedNativeIntentV2 & { laneHeader: string };
export const PROTOCOL_ADDRESSES: { readonly hydoCoreTransfer: string };
export function isProtocolAddress(address: string): boolean;
export const PERP_POLICY_AGENT: number;
export function prepareSpotOwnerFrameV1(input: { domain: SigningDomainV1; account: Address; subAccount?: SubAccountLinkV1; nonce: bigint; ops: [{kind: 'transfer'} & ReturnTransfer] }): OwnerFrame;
export function preparePerpLanePolicyV2(input: { domain: SigningDomainV1; subAccount?: SubAccountLinkV1; action: ReturnTransfer & { account: Address; nonce: bigint; agent: number } }): OwnerFrame;
export function assembleSpotOwnerFrameV1(input: OwnerFrame, proof: NativeProofV1): { canonicalTransaction: string; requestId: string };
export function assemblePerpLanePolicyV2(input: OwnerFrame, proof: NativeProofV1): { canonicalTransaction: string; requestId: string };
