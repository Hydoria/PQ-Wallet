//! 签名器（架构 §7.3，ADR-004）。
//!
//! 唯一的签名入口是 [`Signer::authorize_and_sign`]，对任何链执行同一套检查：
//! 1. 重新计算计划摘要，与批准记录一致（批准绑定实际待签数据，架构约束第 9 条）；
//! 2. 批准与计划都未过期；
//! 3. 链代码在计划、批准、待签数据三处一致；
//! 4. 最高费用不超过批准的上限；
//! 5. 系统级用户验证（WebAuthn）有效，且挑战值为计划摘要（ADR-004）；
//!    未登记认证器时，回退为钱包密码（ADR-004 §4，较弱，界面需标注）；已登记认证器后不接受密码回退（防降级）；
//! 6. 同一计划不能签两次。
//!
//! 链相关的工作（解码、待签哈希、密钥路径、组装与自检）由链适配器（[`chain_api::SigningAdapter`]）完成；
//! 签名按套件 ID 从注册表（[`crypto_registry::Registry`]）取实现，签名后用同一套件验证。
//! 新增一条链只需新增适配器，不修改本模块。
//! 不对外提供“密钥 + 任意字节”的签名接口（TM-33）：私钥只在批准核验通过后按适配器给出的路径派生。
#![no_std]
extern crate alloc;

use alloc::{collections::BTreeSet, string::String, vec::Vec};
use base64::Engine as _;
use chain_api::{ChainError, KeyRef, PublicKeys, SignedPart, SigningAdapter, SigningPlan};
use crypto_api::{Operation, PublicKey, SignatureInput, SigningRandomness, SuiteId, VerifyOutcome};
use crypto_registry::Registry;
use key_vault::{EncryptedVault, UnlockedVault};
use p256::ecdsa::{
    Signature as P256Signature, VerifyingKey as P256VerifyingKey, signature::Verifier,
};
use sha2::{Digest as _, Sha256};

pub use chain_bitcoin::plan::{
    BTC_PLAN_OBJECT_TYPE, BTC_PLAN_SCHEMA_VERSION, BtcAdapter, BtcInputRef, BtcOutputPlan, BtcPlan,
    BtcPsbtImport, PsbtImportError, btc_chain_code,
};
pub use chain_evm::plan::{
    EvmMessageAdapter, EvmMessagePlan, EvmPlan, EvmTxAdapter, MESSAGE_PLAN_OBJECT_TYPE,
    MESSAGE_PLAN_SCHEMA_VERSION, MessageKind, PLAN_OBJECT_TYPE, PLAN_SCHEMA_VERSION,
};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SignerError {
    DigestMismatch,
    PlanMismatch,
    Expired,
    ChainMismatch,
    FeeExceedsApproval,
    /// 用户验证未通过，附原因
    UserVerification(UvError),
    Replay,
    MalformedTransaction,
    Key,
    /// 签名后自检失败（不应发生）
    SelfCheck,
    /// 已登记认证器却提交了密码回退，或未配置任何批准方式
    ProofKindNotAllowed,
    /// 密码回退核验失败
    Password,
    /// 消息内容无法解析，或 typed data 的域链 ID 与计划不一致
    MalformedMessage,
    /// 待签数据中的密钥、找零与本钱包派生结果不符
    Ownership,
    /// 套件未注册或其生命周期不允许签名
    Suite,
}

impl From<ChainError> for SignerError {
    fn from(e: ChainError) -> Self {
        match e {
            ChainError::Malformed(_) => Self::MalformedTransaction,
            ChainError::ChainMismatch => Self::ChainMismatch,
            ChainError::Ownership => Self::Ownership,
            ChainError::SelfCheck => Self::SelfCheck,
            ChainError::Key => Self::Key,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum UvError {
    Credential,
    ClientData,
    Type,
    Origin,
    Challenge,
    RpId,
    Flags,
    SignCount,
    Signature,
}

// ---------------------------------------------------------------------------
// 公钥查询（供适配器核对归属）；私钥派生只在签名器内部
// ---------------------------------------------------------------------------

/// 由密钥库与注册表提供的公钥查询：按路径派生种子，经套件的 Provider 生成公钥。
pub struct VaultKeys<'a> {
    vault: &'a UnlockedVault,
    registry: Registry,
}

impl<'a> VaultKeys<'a> {
    pub fn new(vault: &'a UnlockedVault) -> Self {
        Self {
            vault,
            registry: Registry::release(),
        }
    }
}

impl PublicKeys for VaultKeys<'_> {
    fn public_key(&self, key: &KeyRef, suite: &SuiteId) -> Result<PublicKey, ChainError> {
        // 已有密钥的公钥：套件停止生成新密钥后仍要能签名（若仍允许）与核对（ADR-010 §5）
        let p = self
            .registry
            .resolve_existing_key(suite)
            .map_err(|_| ChainError::Key)?;
        let seed = derive_seed(self.vault, key, suite).map_err(|_| ChainError::Key)?;
        p.keygen_from_seed(suite, seed)
            .map(|(_, pk)| pk)
            .map_err(|_| ChainError::Key)
    }
}

/// 按密钥引用派生种子：经典套件走 BIP-32 路径，后量子套件走 ADR-008 的 `pq_seed`。
fn derive_seed(
    vault: &UnlockedVault,
    key: &KeyRef,
    suite: &SuiteId,
) -> Result<crypto_api::SecretSeed, key_vault::VaultError> {
    match key {
        KeyRef::Bip32(path) => vault.bip32_seed(path),
        KeyRef::Pq { account } => vault.pq_seed(suite, *account),
    }
}

// ---------------------------------------------------------------------------
// Bitcoin PSBT（BIP-174）：导出本钱包计划、导入外部协调器生成的待签交易
// ---------------------------------------------------------------------------

/// 主密钥指纹（HASH160(主公钥) 前 4 字节）。
pub fn btc_master_fingerprint(vault: &UnlockedVault) -> Result<[u8; 4], SignerError> {
    let pk = vault.btc_master_pubkey().map_err(|_| SignerError::Key)?;
    let h = chain_bitcoin::hash160(&pk);
    Ok([h[0], h[1], h[2], h[3]])
}

/// 导入 PSBT（见 [`chain_bitcoin::plan::import_psbt`]）。
pub fn import_btc_psbt(
    vault: &UnlockedVault,
    network: chain_bitcoin::Network,
    bytes: &[u8],
) -> Result<(chain_bitcoin::psbt::Psbt, BtcPsbtImport), PsbtImportError> {
    let fp = btc_master_fingerprint(vault).map_err(|_| PsbtImportError::Key)?;
    chain_bitcoin::plan::import_psbt(&VaultKeys::new(vault), fp, network, bytes)
}

/// 导出计划的未签 PSBT。
pub fn btc_plan_psbt(
    vault: &UnlockedVault,
    plan: &BtcPlan,
) -> Result<chain_bitcoin::psbt::Psbt, SignerError> {
    let fp = btc_master_fingerprint(vault)?;
    Ok(plan.to_psbt(&VaultKeys::new(vault), fp)?)
}

/// 由计划构建待签交易（核对输入与找零归属）。
pub fn btc_build(
    vault: &UnlockedVault,
    plan: &BtcPlan,
) -> Result<chain_bitcoin::UnsignedTx, SignerError> {
    Ok(plan.build(&VaultKeys::new(vault))?)
}

/// WebAuthn 断言（确认窗口提交，字节均已从 base64url 解码）。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct UserVerification {
    pub credential_id: Vec<u8>,
    pub authenticator_data: Vec<u8>,
    pub client_data_json: Vec<u8>,
    /// DER 编码的 ES256 签名
    pub signature: Vec<u8>,
}

/// 批准记录（与 `schemas/core/approval-record.schema.json` 对应）。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Approval {
    pub plan_id: String,
    pub plan_revision: u32,
    pub plan_digest: [u8; 32],
    /// 链代码：EVM 为链 ID，其他链见各适配器（如 [`btc_chain_code`]）
    pub chain_id: u64,
    /// 费用上限（链的最小单位：wei、聪…）
    pub max_fee: u128,
    pub expires_at: u64,
    pub proof: ApprovalProof,
}

/// 批准证明（ADR-004）。
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ApprovalProof {
    /// 系统级用户验证，挑战值 = 计划摘要
    WebAuthn(UserVerification),
    /// 回退：钱包密码（仅在未登记认证器时接受）
    Password(Vec<u8>),
}

impl Drop for ApprovalProof {
    fn drop(&mut self) {
        if let Self::Password(p) = self {
            zeroize::Zeroize::zeroize(p);
        }
    }
}

/// 已登记的平台认证器（公钥保存在加密密钥库内，ADR-004 §3）。
#[derive(Clone, Debug)]
pub struct RegisteredAuthenticator {
    pub credential_id: Vec<u8>,
    pub public_key: P256VerifyingKey,
    /// 例如 `chrome-extension://<扩展ID>`
    pub origin: String,
    /// RP ID；Chrome 扩展为完整来源（S03 实测）
    pub rp_id: String,
    pub sign_count: u32,
}

#[derive(serde::Deserialize)]
struct ClientData<'a> {
    #[serde(rename = "type")]
    ty: &'a str,
    challenge: &'a str,
    origin: &'a str,
}

impl RegisteredAuthenticator {
    /// 核验断言：挑战值必须等于给定的计划摘要。成功后更新签名计数。
    pub fn verify(&mut self, challenge: &[u8; 32], uv: &UserVerification) -> Result<(), UvError> {
        if uv.credential_id != self.credential_id {
            return Err(UvError::Credential);
        }
        let cd: ClientData =
            serde_json::from_slice(&uv.client_data_json).map_err(|_| UvError::ClientData)?;
        if cd.ty != "webauthn.get" {
            return Err(UvError::Type);
        }
        if cd.origin != self.origin {
            return Err(UvError::Origin);
        }
        let expected = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(challenge);
        if cd.challenge != expected {
            return Err(UvError::Challenge);
        }
        let ad = &uv.authenticator_data;
        if ad.len() < 37 {
            return Err(UvError::RpId);
        }
        if ad[..32] != Sha256::digest(self.rp_id.as_bytes())[..] {
            return Err(UvError::RpId);
        }
        let flags = ad[32];
        if flags & 0x01 == 0 || flags & 0x04 == 0 {
            return Err(UvError::Flags); // 需要用户在场（UP）与用户验证（UV）
        }
        let count = u32::from_be_bytes([ad[33], ad[34], ad[35], ad[36]]);
        if count != 0 && count <= self.sign_count {
            return Err(UvError::SignCount);
        }
        let mut msg = Vec::with_capacity(ad.len() + 32);
        msg.extend_from_slice(ad);
        msg.extend_from_slice(&Sha256::digest(&uv.client_data_json));
        let sig = P256Signature::from_der(&uv.signature).map_err(|_| UvError::Signature)?;
        self.public_key
            .verify(&msg, &sig)
            .map_err(|_| UvError::Signature)?;
        if count != 0 {
            self.sign_count = count;
        }
        Ok(())
    }
}

/// 签名器状态：批准方式（已登记的认证器，或密码回退）与已签计划摘要（防重放）。
pub struct Signer {
    authenticator: Option<RegisteredAuthenticator>,
    password_vault: Option<EncryptedVault>,
    used_plans: BTreeSet<[u8; 32]>,
}

impl Signer {
    /// 已登记认证器：只接受 WebAuthn 批准。
    pub fn new(authenticator: RegisteredAuthenticator) -> Self {
        Self {
            authenticator: Some(authenticator),
            password_vault: None,
            used_plans: BTreeSet::new(),
        }
    }

    /// 未登记认证器：用钱包密码确认（ADR-004 §4 回退）。
    pub fn with_password_fallback(vault: EncryptedVault) -> Self {
        Self {
            authenticator: None,
            password_vault: Some(vault),
            used_plans: BTreeSet::new(),
        }
    }

    /// 当前认证器状态（签名计数更新后由调用方持久化）。
    pub fn authenticator(&self) -> Option<&RegisteredAuthenticator> {
        self.authenticator.as_ref()
    }

    /// 记录在本会话之外已经签过的计划（例如从执行记录恢复）。
    pub fn mark_used(&mut self, digest: [u8; 32]) {
        self.used_plans.insert(digest);
    }

    fn check_common(
        &self,
        plan: &dyn SigningPlan,
        d: [u8; 32],
        approval: &Approval,
        now: u64,
    ) -> Result<(), SignerError> {
        if approval.plan_digest != d {
            return Err(SignerError::DigestMismatch);
        }
        if approval.plan_id != plan.plan_id() || approval.plan_revision != plan.revision() {
            return Err(SignerError::PlanMismatch);
        }
        if now >= approval.expires_at || now >= plan.expires_at() {
            return Err(SignerError::Expired);
        }
        if self.used_plans.contains(&d) {
            return Err(SignerError::Replay);
        }
        if approval.chain_id != plan.chain_code() {
            return Err(SignerError::ChainMismatch);
        }
        Ok(())
    }

    fn check_proof(&mut self, d: &[u8; 32], proof: &ApprovalProof) -> Result<(), SignerError> {
        match (proof, &mut self.authenticator, &self.password_vault) {
            (ApprovalProof::WebAuthn(uv), Some(a), _) => {
                a.verify(d, uv).map_err(SignerError::UserVerification)
            }
            (ApprovalProof::Password(pw), None, Some(v)) => {
                v.unlock(pw).map(|_| ()).map_err(|_| SignerError::Password)
            }
            _ => Err(SignerError::ProofKindNotAllowed),
        }
    }

    /// 核验批准并签名任意链的计划。`rnd` 为签名随机数（BIP-340 辅助随机数等；确定性套件忽略）。
    pub fn authorize_and_sign<A: SigningAdapter>(
        &mut self,
        vault: &UnlockedVault,
        adapter: &A,
        plan: &A::Plan,
        approval: &Approval,
        now: u64,
        rnd: &SigningRandomness,
    ) -> Result<Vec<u8>, SignerError> {
        let d = plan.digest();
        self.check_common(plan, d, approval, now)?;
        let keys = VaultKeys::new(vault);
        let prepared = adapter.prepare(plan, &keys)?;
        if prepared.max_fee > approval.max_fee {
            return Err(SignerError::FeeExceedsApproval);
        }
        self.check_proof(&d, &approval.proof)?;

        let mut parts = Vec::with_capacity(prepared.requests.len());
        for r in &prepared.requests {
            let signer = keys
                .registry
                .resolve(&r.suite, Operation::Sign)
                .map_err(|_| SignerError::Suite)?;
            let verifier = keys
                .registry
                .resolve(&r.suite, Operation::Verify)
                .map_err(|_| SignerError::Suite)?;
            let seed = derive_seed(vault, &r.key, &r.suite).map_err(|_| SignerError::Key)?;
            let (handle, public_key) = signer
                .keygen_from_seed(&r.suite, seed)
                .map_err(|_| SignerError::Key)?;
            let input = SignatureInput {
                suite_id: r.suite.clone(),
                mode: r.mode.clone(),
                message: r.message.clone(),
                context: r.context.clone(),
            };
            let signature = signer
                .sign(&handle, &input, rnd)
                .map_err(|_| SignerError::Key)?;
            if verifier.verify(&r.suite, &public_key, &input, &signature)
                != Ok(VerifyOutcome::Valid)
            {
                return Err(SignerError::SelfCheck);
            }
            parts.push(SignedPart {
                public_key,
                signature,
            });
        }
        let out = adapter.assemble(plan, prepared.unsigned, parts)?;
        self.used_plans.insert(d);
        Ok(out)
    }

    /// EVM 交易：返回可广播的原始交易。
    pub fn authorize_and_sign_evm(
        &mut self,
        vault: &UnlockedVault,
        plan: &EvmPlan,
        approval: &Approval,
        now: u64,
    ) -> Result<Vec<u8>, SignerError> {
        let rnd = SigningRandomness::deterministic();
        self.authorize_and_sign(vault, &EvmTxAdapter, plan, approval, now, &rnd)
    }

    /// Bitcoin 交易：返回带见证的原始交易。`aux_rand` 为 BIP-340 辅助随机数（宿主提供）。
    pub fn authorize_and_sign_btc(
        &mut self,
        vault: &UnlockedVault,
        plan: &BtcPlan,
        approval: &Approval,
        now: u64,
        aux_rand: &[u8; 32],
    ) -> Result<Vec<u8>, SignerError> {
        let rnd = SigningRandomness::from_bytes(*aux_rand);
        self.authorize_and_sign(vault, &BtcAdapter, plan, approval, now, &rnd)
    }

    /// Safe 保险箱成员签名（ADR-006 修订 2）：返回适配器签名（混合 2485 字节 / 纯 2420 字节）。
    /// `rnd` 为 ML-DSA hedged 签名随机数（宿主安全随机数）。
    pub fn authorize_and_sign_safe(
        &mut self,
        vault: &UnlockedVault,
        plan: &chain_evm::safe::SafeOwnerPlan,
        approval: &Approval,
        now: u64,
        rnd: &[u8; 32],
    ) -> Result<Vec<u8>, SignerError> {
        let rnd = SigningRandomness::from_bytes(*rnd);
        self.authorize_and_sign(
            vault,
            &chain_evm::safe::SafeOwnerAdapter,
            plan,
            approval,
            now,
            &rnd,
        )
    }

    /// EVM 消息（EIP-191 / EIP-712）：返回 65 字节签名。
    pub fn authorize_and_sign_evm_message(
        &mut self,
        vault: &UnlockedVault,
        plan: &EvmMessagePlan,
        approval: &Approval,
        now: u64,
    ) -> Result<[u8; 65], SignerError> {
        let rnd = SigningRandomness::deterministic();
        let out = self
            .authorize_and_sign(vault, &EvmMessageAdapter, plan, approval, now, &rnd)
            .map_err(|e| match e {
                SignerError::MalformedTransaction => SignerError::MalformedMessage,
                e => e,
            })?;
        out.try_into().map_err(|_| SignerError::SelfCheck)
    }
}
