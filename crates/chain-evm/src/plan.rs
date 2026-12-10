//! EVM 待签计划与签名适配器（[`chain_api::SigningAdapter`]）。
//!
//! 适配器只做链相关的工作：解码待签字节、核对链 ID、给出待签哈希与密钥路径、组装与自检；
//! 批准核验与签名由签名器统一完成（套件 `sig/secp256k1/ecdsa-prehash/rsv-lows/v1`，经注册表）。
use alloc::{collections::BTreeMap, string::String, vec::Vec};
use alloy_consensus::TxEip1559;
use alloy_primitives::{Address, B256};
use chain_api::{
    ChainError, KeyRef, Prepared, PublicKeys, SignRequest, SignedPart, SigningAdapter, SigningPlan,
    suite, suites,
};
use wallet_encoding::{Value, digest};

pub const PLAN_OBJECT_TYPE: &str = "EvmPlan";
pub const PLAN_SCHEMA_VERSION: &str = "0.1.0";
pub const MESSAGE_PLAN_OBJECT_TYPE: &str = "EvmMessagePlan";
pub const MESSAGE_PLAN_SCHEMA_VERSION: &str = "0.1.0";

/// EVM 账户密钥路径：`m/44'/60'/0'/0/{index}`。
pub fn account_key(index: u32) -> KeyRef {
    KeyRef::bip44(44, 60, 0, 0, index)
}

/// 待签计划（EVM）。`unsigned_tx` 为 EIP-1559 待签字节（[`crate::encode_unsigned`]）。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct EvmPlan {
    pub plan_id: String,
    pub revision: u32,
    pub chain_id: u64,
    pub account_index: u32,
    pub unsigned_tx: Vec<u8>,
    /// Unix 秒
    pub expires_at: u64,
    pub policy_version: String,
}

impl EvmPlan {
    fn to_value(&self) -> Value {
        let mut m = BTreeMap::new();
        m.insert("planId".into(), Value::Text(self.plan_id.clone()));
        m.insert("revision".into(), Value::Int(self.revision as i64));
        m.insert(
            "chainId".into(),
            Value::Text(alloc::format!("eip155:{}", self.chain_id)),
        );
        m.insert("accountIndex".into(), Value::Int(self.account_index as i64));
        m.insert(
            "unsignedTransaction".into(),
            Value::Bytes(self.unsigned_tx.clone()),
        );
        m.insert("expiresAt".into(), Value::Int(self.expires_at as i64));
        m.insert(
            "policyVersion".into(),
            Value::Text(self.policy_version.clone()),
        );
        Value::Map(m)
    }

    /// 计划摘要（规范编码 v1，ADR-003）。确认窗口显示其指纹，用户验证以其为挑战值。
    pub fn digest(&self) -> [u8; 32] {
        digest(PLAN_OBJECT_TYPE, PLAN_SCHEMA_VERSION, &self.to_value()).value
    }
}

impl SigningPlan for EvmPlan {
    fn plan_id(&self) -> &str {
        &self.plan_id
    }
    fn revision(&self) -> u32 {
        self.revision
    }
    fn chain_code(&self) -> u64 {
        self.chain_id
    }
    fn expires_at(&self) -> u64 {
        self.expires_at
    }
    fn digest(&self) -> [u8; 32] {
        EvmPlan::digest(self)
    }
}

/// 消息签名的类型。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MessageKind {
    /// EIP-191 `personal_sign`
    Personal,
    /// EIP-712 `eth_signTypedData_v4`（payload 为 JSON 字节）
    TypedDataV4,
}

impl MessageKind {
    fn as_str(self) -> &'static str {
        match self {
            Self::Personal => "personal",
            Self::TypedDataV4 => "typedDataV4",
        }
    }
}

/// 待签消息计划（EVM）。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct EvmMessagePlan {
    pub plan_id: String,
    pub revision: u32,
    pub chain_id: u64,
    pub account_index: u32,
    pub kind: MessageKind,
    pub payload: Vec<u8>,
    pub expires_at: u64,
    pub policy_version: String,
}

impl EvmMessagePlan {
    fn to_value(&self) -> Value {
        let mut m = BTreeMap::new();
        m.insert("planId".into(), Value::Text(self.plan_id.clone()));
        m.insert("revision".into(), Value::Int(self.revision as i64));
        m.insert(
            "chainId".into(),
            Value::Text(alloc::format!("eip155:{}", self.chain_id)),
        );
        m.insert("accountIndex".into(), Value::Int(self.account_index as i64));
        m.insert("kind".into(), Value::Text(self.kind.as_str().into()));
        m.insert("payload".into(), Value::Bytes(self.payload.clone()));
        m.insert("expiresAt".into(), Value::Int(self.expires_at as i64));
        m.insert(
            "policyVersion".into(),
            Value::Text(self.policy_version.clone()),
        );
        Value::Map(m)
    }

    /// 计划摘要（规范编码 v1）。
    pub fn digest(&self) -> [u8; 32] {
        digest(
            MESSAGE_PLAN_OBJECT_TYPE,
            MESSAGE_PLAN_SCHEMA_VERSION,
            &self.to_value(),
        )
        .value
    }

    /// 待签哈希；typed data 的域链 ID（若有）必须与计划一致。
    pub fn signing_hash(&self) -> Result<B256, ChainError> {
        match self.kind {
            MessageKind::Personal => crate::eip191_hash(&self.payload)
                .map_err(|_| ChainError::Malformed("personal message".into())),
            MessageKind::TypedDataV4 => {
                let info = crate::eip712_parse(&self.payload)
                    .map_err(|_| ChainError::Malformed("typed data".into()))?;
                if let Some(c) = info.domain_chain_id
                    && c != self.chain_id
                {
                    return Err(ChainError::ChainMismatch);
                }
                Ok(info.signing_hash)
            }
        }
    }
}

impl SigningPlan for EvmMessagePlan {
    fn plan_id(&self) -> &str {
        &self.plan_id
    }
    fn revision(&self) -> u32 {
        self.revision
    }
    fn chain_code(&self) -> u64 {
        self.chain_id
    }
    fn expires_at(&self) -> u64 {
        self.expires_at
    }
    fn digest(&self) -> [u8; 32] {
        EvmMessagePlan::digest(self)
    }
}

fn expected_from(account_index: u32, keys: &dyn PublicKeys) -> Result<Address, ChainError> {
    let pk = keys.public_key(
        &account_key(account_index),
        &suite(suites::SECP256K1_ECDSA)?,
    )?;
    crate::address_from_pubkey(&pk.0).map_err(|_| ChainError::Key)
}

fn one_part(parts: Vec<SignedPart>) -> Result<SignedPart, ChainError> {
    let mut it = parts.into_iter();
    match (it.next(), it.next()) {
        (Some(p), None) if p.signature.0.len() == 65 => Ok(p),
        _ => Err(ChainError::SelfCheck),
    }
}

/// EIP-1559 交易签名适配器。
pub struct EvmTxAdapter;

impl SigningAdapter for EvmTxAdapter {
    type Plan = EvmPlan;
    /// (待签交易, 预期发送方)
    type Unsigned = (TxEip1559, Address);

    fn prepare(
        &self,
        plan: &EvmPlan,
        keys: &dyn PublicKeys,
    ) -> Result<Prepared<Self::Unsigned>, ChainError> {
        let tx = crate::decode_unsigned(&plan.unsigned_tx)
            .map_err(|_| ChainError::Malformed("unsigned transaction".into()))?;
        if tx.chain_id != plan.chain_id {
            return Err(ChainError::ChainMismatch);
        }
        let max_fee = crate::max_fee_wei(&tx).saturating_to::<u128>();
        let hash = crate::signing_hash(&tx);
        let from = expected_from(plan.account_index, keys)?;
        Ok(Prepared {
            requests: alloc::vec![SignRequest {
                key: account_key(plan.account_index),
                mode: suites::MODE_PREHASH.into(),
                suite: suite(suites::SECP256K1_ECDSA)?,
                message: hash.to_vec(),
                context: alloc::vec::Vec::new(),
            }],
            unsigned: (tx, from),
            max_fee,
        })
    }

    fn assemble(
        &self,
        _plan: &EvmPlan,
        (tx, from): Self::Unsigned,
        parts: Vec<SignedPart>,
    ) -> Result<Vec<u8>, ChainError> {
        let p = one_part(parts)?;
        let raw = crate::assemble_signed(tx, &p.signature.0).map_err(|_| ChainError::SelfCheck)?;
        let check = crate::decode_signed(&raw).map_err(|_| ChainError::SelfCheck)?;
        if check.from != from {
            return Err(ChainError::SelfCheck);
        }
        Ok(raw)
    }
}

/// EIP-191 / EIP-712 消息签名适配器。输出 65 字节 `r ‖ s ‖ v`（v = 27/28）。
pub struct EvmMessageAdapter;

impl SigningAdapter for EvmMessageAdapter {
    type Plan = EvmMessagePlan;
    type Unsigned = (B256, Address);

    fn prepare(
        &self,
        plan: &EvmMessagePlan,
        keys: &dyn PublicKeys,
    ) -> Result<Prepared<Self::Unsigned>, ChainError> {
        let hash = plan.signing_hash()?;
        let from = expected_from(plan.account_index, keys)?;
        Ok(Prepared {
            requests: alloc::vec![SignRequest {
                key: account_key(plan.account_index),
                mode: suites::MODE_PREHASH.into(),
                suite: suite(suites::SECP256K1_ECDSA)?,
                message: hash.to_vec(),
                context: alloc::vec::Vec::new(),
            }],
            unsigned: (hash, from),
            max_fee: 0,
        })
    }

    fn assemble(
        &self,
        _plan: &EvmMessagePlan,
        (hash, from): Self::Unsigned,
        parts: Vec<SignedPart>,
    ) -> Result<Vec<u8>, ChainError> {
        let p = one_part(parts)?;
        let mut out = [0u8; 65];
        out.copy_from_slice(&p.signature.0);
        if out[64] > 1 {
            return Err(ChainError::SelfCheck);
        }
        out[64] += 27;
        if crate::recover_hash(&hash, &out).map_err(|_| ChainError::SelfCheck)? != from {
            return Err(ChainError::SelfCheck);
        }
        Ok(out.to_vec())
    }
}
