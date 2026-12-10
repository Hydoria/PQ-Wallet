//! EVM 链适配（架构 §7.4）：地址、EIP-1559 交易构建、签名组装与解码。
//!
//! 确认窗口显示的内容来自 [`decode_unsigned`] 对待签字节的解码，而不是调用方或 AI 的描述（TM-26）。
#![no_std]
extern crate alloc;

use alloc::vec::Vec;
use alloy_consensus::{SignableTransaction, Signed, TxEip1559, TxEnvelope};
use alloy_eips::eip2718::{Decodable2718, Encodable2718};
use alloy_primitives::{Address, B256, Bytes, Signature, TxKind, U256, keccak256};
use k256::ecdsa::{SigningKey, VerifyingKey};

pub use alloy_primitives;

pub mod mldsa;
pub mod plan;
pub mod safe;

/// 单笔交易 gas 上限（防止误填或恶意构造的天量 gas 上限）。
/// EIP-8037（Glamsterdam）把状态创建 gas 单独计量，可超过 EIP-7825 的单笔执行上限：
/// 部署 ML-DSA 适配器（公钥块写成合约代码）一笔就要 3000 万以上。实际花费仍受确认窗口展示的最高手续费约束。
pub const MAX_GAS_LIMIT: u64 = 150_000_000;
pub const MIN_GAS_LIMIT: u64 = 21_000;
const EIP1559_TYPE: u8 = 0x02;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EvmError {
    InvalidChainId,
    GasLimitOutOfRange,
    /// 优先费高于最高费
    FeeInconsistent,
    /// 不支持的交易类型（v1 只支持 EIP-1559）
    UnsupportedType,
    /// 编码错误、尾随字节或非规范编码
    Malformed,
    BadSignature,
    Signing,
}

/// 交易请求。金额与费用均为最小单位（wei）。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TxRequest {
    pub chain_id: u64,
    pub nonce: u64,
    /// `None` 表示合约创建
    pub to: Option<Address>,
    pub value: U256,
    pub input: Bytes,
    pub gas_limit: u64,
    pub max_fee_per_gas: u128,
    pub max_priority_fee_per_gas: u128,
}

/// 构建 EIP-1559 交易，并做基本合理性检查。
pub fn build_eip1559(r: &TxRequest) -> Result<TxEip1559, EvmError> {
    if r.chain_id == 0 {
        return Err(EvmError::InvalidChainId);
    }
    if !(MIN_GAS_LIMIT..=MAX_GAS_LIMIT).contains(&r.gas_limit) {
        return Err(EvmError::GasLimitOutOfRange);
    }
    if r.max_priority_fee_per_gas > r.max_fee_per_gas {
        return Err(EvmError::FeeInconsistent);
    }
    Ok(TxEip1559 {
        chain_id: r.chain_id,
        nonce: r.nonce,
        gas_limit: r.gas_limit,
        max_fee_per_gas: r.max_fee_per_gas,
        max_priority_fee_per_gas: r.max_priority_fee_per_gas,
        to: r.to.map(TxKind::Call).unwrap_or(TxKind::Create),
        value: r.value,
        access_list: Default::default(),
        input: r.input.clone(),
    })
}

/// 待签字节：`0x02 ‖ rlp([chain_id, nonce, ...])`（EIP-2718/1559）。这是确认窗口解码与计划摘要的对象。
pub fn encode_unsigned(tx: &TxEip1559) -> Vec<u8> {
    let mut out = Vec::new();
    tx.encode_for_signing(&mut out);
    out
}

/// 签名哈希 = keccak256(待签字节)。
pub fn signing_hash(tx: &TxEip1559) -> B256 {
    tx.signature_hash()
}

/// 由公钥计算地址：keccak256(未压缩公钥去掉前缀) 的后 20 字节。
pub fn address_of(vk: &VerifyingKey) -> Address {
    let point = vk.to_sec1_point(false);
    let bytes = point.as_bytes();
    Address::from_slice(&keccak256(&bytes[1..])[12..])
}

/// 严格解码待签字节，供确认窗口显示。拒绝其他交易类型、尾随字节和非规范编码。
pub fn decode_unsigned(bytes: &[u8]) -> Result<TxEip1559, EvmError> {
    let (&ty, rest) = bytes.split_first().ok_or(EvmError::Malformed)?;
    if ty != EIP1559_TYPE {
        return Err(EvmError::UnsupportedType);
    }
    let mut buf = rest;
    let tx = <TxEip1559 as alloy_rlp_decode::Decodable>::decode(&mut buf)
        .map_err(|_| EvmError::Malformed)?;
    if !buf.is_empty() || encode_unsigned(&tx) != bytes {
        return Err(EvmError::Malformed);
    }
    Ok(tx)
}

mod alloy_rlp_decode {
    pub use alloy_consensus::private::alloy_rlp::Decodable;
}

/// 用 secp256k1 密钥签名，返回可广播的原始交易字节（EIP-2718 编码）。
/// 调用方（签名器）负责在此之前完成批准核验与策略检查。
pub fn sign(tx: TxEip1559, key: &SigningKey) -> Result<Vec<u8>, EvmError> {
    let hash = tx.signature_hash();
    let (sig, recid) = key.sign_prehash_recoverable(hash.as_slice());
    let bytes = sig.to_bytes();
    let signature = Signature::from_scalars_and_parity(
        B256::from_slice(&bytes[..32]),
        B256::from_slice(&bytes[32..]),
        recid.is_y_odd(),
    );
    let signed: Signed<TxEip1559> = tx.into_signed(signature);
    Ok(TxEnvelope::from(signed).encoded_2718())
}

/// 解码后的已签交易（用于执行记录核对与测试）。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DecodedSigned {
    pub tx: TxEip1559,
    pub from: Address,
    pub tx_hash: B256,
}

/// 严格解码已签名的原始交易并恢复发送方。
pub fn decode_signed(raw: &[u8]) -> Result<DecodedSigned, EvmError> {
    let mut buf = raw;
    let env = TxEnvelope::decode_2718(&mut buf).map_err(|_| EvmError::Malformed)?;
    if !buf.is_empty() {
        return Err(EvmError::Malformed);
    }
    let TxEnvelope::Eip1559(signed) = env else {
        return Err(EvmError::UnsupportedType);
    };
    if signed.signature().normalize_s().is_some() {
        // 高 s 值签名（可延展），拒绝
        return Err(EvmError::BadSignature);
    }
    // 用本项目锁定的 k256 恢复发送方（不依赖 alloy 内置的旧版 k256）
    let sig = signed.signature();
    let hash = signed.signature_hash();
    let k_sig = k256::ecdsa::Signature::from_scalars(
        sig.r().to_be_bytes::<32>(),
        sig.s().to_be_bytes::<32>(),
    )
    .map_err(|_| EvmError::BadSignature)?;
    let recid = k256::ecdsa::RecoveryId::new(sig.v(), false);
    let vk = VerifyingKey::recover_from_prehash(hash.as_slice(), &k_sig, recid)
        .map_err(|_| EvmError::BadSignature)?;
    let from = address_of(&vk);
    let tx_hash = *signed.hash();
    Ok(DecodedSigned {
        tx: signed.tx().clone(),
        from,
        tx_hash,
    })
}

/// 交易最多可能支付的费用（gas_limit × max_fee_per_gas），用于确认窗口与预算核对。
pub fn max_fee_wei(tx: &TxEip1559) -> U256 {
    U256::from(tx.gas_limit) * U256::from(tx.max_fee_per_gas)
}

// ---------------------------------------------------------------------------
// 消息签名：EIP-191 personal_sign 与 EIP-712 typed data（架构 §10.8）
// ---------------------------------------------------------------------------

/// typed data JSON 的大小上限，防止恶意 DApp 用超大结构耗尽资源。
pub const MAX_TYPED_DATA_BYTES: usize = 64 * 1024;
/// personal_sign 消息大小上限。
pub const MAX_PERSONAL_MESSAGE_BYTES: usize = 64 * 1024;

/// EIP-191 版本 0x45：`keccak256("\x19Ethereum Signed Message:\n" ‖ len ‖ msg)`。
pub fn eip191_hash(msg: &[u8]) -> Result<B256, EvmError> {
    if msg.len() > MAX_PERSONAL_MESSAGE_BYTES {
        return Err(EvmError::Malformed);
    }
    Ok(alloy_primitives::eip191_hash_message(msg))
}

/// 解析后的 EIP-712 数据摘要信息（确认窗口与风险引擎使用）。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TypedDataInfo {
    pub signing_hash: B256,
    pub primary_type: alloc::string::String,
    /// 域中的 chainId（若有）
    pub domain_chain_id: Option<u64>,
    /// 域中的 verifyingContract（若有）
    pub verifying_contract: Option<Address>,
    pub domain_name: Option<alloc::string::String>,
}

/// 严格解析 `eth_signTypedData_v4` 的 JSON，计算签名哈希。
pub fn eip712_parse(json: &[u8]) -> Result<TypedDataInfo, EvmError> {
    if json.len() > MAX_TYPED_DATA_BYTES {
        return Err(EvmError::Malformed);
    }
    let td: alloy_dyn_abi::TypedData =
        serde_json::from_slice(json).map_err(|_| EvmError::Malformed)?;
    let signing_hash = td.eip712_signing_hash().map_err(|_| EvmError::Malformed)?;
    let chain = td
        .domain
        .chain_id
        .map(|c| u64::try_from(c).map_err(|_| EvmError::InvalidChainId))
        .transpose()?;
    Ok(TypedDataInfo {
        signing_hash,
        primary_type: td.primary_type.clone(),
        domain_chain_id: chain,
        verifying_contract: td.domain.verifying_contract,
        domain_name: td.domain.name.as_ref().map(|n| n.clone().into_owned()),
    })
}

/// 对 32 字节哈希做可恢复签名，返回 65 字节 `r ‖ s ‖ v`（v = 27/28，低 s）。
/// 只供签名器在批准核验后调用。
pub fn sign_hash(hash: &B256, key: &SigningKey) -> Result<[u8; 65], EvmError> {
    let (sig, recid) = key.sign_prehash_recoverable(hash.as_slice());
    let mut out = [0u8; 65];
    out[..64].copy_from_slice(&sig.to_bytes());
    out[64] = 27 + u8::from(recid.is_y_odd());
    Ok(out)
}

/// 由 33 字节压缩公钥计算地址。
pub fn address_from_pubkey(pk: &[u8]) -> Result<Address, EvmError> {
    let vk = VerifyingKey::from_sec1_bytes(pk).map_err(|_| EvmError::BadSignature)?;
    Ok(address_of(&vk))
}

/// 组装已签交易：`sig` 为 r‖s‖recid（65 字节，recid ∈ {0,1}）。返回 EIP-2718 编码。
pub fn assemble_signed(tx: TxEip1559, sig: &[u8]) -> Result<Vec<u8>, EvmError> {
    if sig.len() != 65 || sig[64] > 1 {
        return Err(EvmError::BadSignature);
    }
    let signature = Signature::from_scalars_and_parity(
        B256::from_slice(&sig[..32]),
        B256::from_slice(&sig[32..64]),
        sig[64] == 1,
    );
    let signed: Signed<TxEip1559> = tx.into_signed(signature);
    Ok(TxEnvelope::from(signed).encoded_2718())
}

/// 从 65 字节签名恢复地址（测试与核对用）。
pub fn recover_hash(hash: &B256, sig65: &[u8; 65]) -> Result<Address, EvmError> {
    let k_sig =
        k256::ecdsa::Signature::from_slice(&sig65[..64]).map_err(|_| EvmError::BadSignature)?;
    let v = sig65[64];
    if v != 27 && v != 28 {
        return Err(EvmError::BadSignature);
    }
    let recid = k256::ecdsa::RecoveryId::new(v == 28, false);
    let vk = VerifyingKey::recover_from_prehash(hash.as_slice(), &k_sig, recid)
        .map_err(|_| EvmError::BadSignature)?;
    Ok(address_of(&vk))
}
