//! Safe 抗量子保险箱（ADR-006 修订 2）：成员密钥、Safe 交易哈希、成员签名适配器、合约签名编码与调用数据。
//!
//! 保险箱是 Safe v1.4.1（2-of-3），三个所有者是 PQ 所有者适配器（ERC-1271）。每个成员对
//! `safeTxHash` 签名：混合期 = ECDSA(裸摘要) ‖ ML-DSA-44(pure, 空上下文)，纯期只有 ML-DSA。
use alloc::{collections::BTreeMap, string::String, vec::Vec};
use alloy_primitives::{Address, B256, Bytes, U256, keccak256};
use alloy_sol_types::{SolCall, SolValue, sol};
use chain_api::{
    ChainError, KeyRef, Prepared, PublicKeys, SignRequest, SignedPart, SigningAdapter, SigningPlan,
    suite, suites,
};
use wallet_encoding::{Value, digest};

use crate::mldsa;

/// 成员 ECDSA 密钥的 BIP-44 账户号（0x5AFE），与普通账户 `m/44'/60'/0'` 分开
pub const VAULT_ECDSA_ACCOUNT: u32 = 0x5AFE;
/// 成员 ML-DSA 密钥的 ADR-008 账户号基数
pub const VAULT_PQ_ACCOUNT_BASE: u32 = 0x5AFE_0000;
/// 适配器签名长度
pub const HYBRID_SIG_LEN: usize = 65 + mldsa::SIGNATURE_LEN;

pub const PLAN_OBJECT_TYPE: &str = "SafeOwnerPlan";
pub const PLAN_SCHEMA_VERSION: &str = "0.1.0";

/// `keccak256("EIP712Domain(uint256 chainId,address verifyingContract)")`
const DOMAIN_TYPEHASH: B256 =
    alloy_primitives::b256!("47e79534a245952e8b16893a336b85a3d9ea9fa8c573f3d803afb92a79469218");
/// Safe v1.4.1 `SAFE_TX_TYPEHASH`
const SAFE_TX_TYPEHASH: B256 =
    alloy_primitives::b256!("bb8310d486368db6bd6f849402fdd73ad53d316b5a4b2644ad6efe0f941286d8");

sol! {
    function execTransaction(address to, uint256 value, bytes data, uint8 operation, uint256 safeTxGas, uint256 baseGas, uint256 gasPrice, address gasToken, address refundReceiver, bytes signatures) external payable returns (bool);
    function setup(address[] owners, uint256 threshold, address to, bytes data, address fallbackHandler, address paymentToken, uint256 payment, address paymentReceiver) external;
    function createProxyWithNonce(address singleton, bytes initializer, uint256 saltNonce) external returns (address);
    function addOwnerWithThreshold(address owner, uint256 threshold) external;
    function removeOwner(address prevOwner, address owner, uint256 threshold) external;
    function swapOwner(address prevOwner, address oldOwner, address newOwner) external;
    function changeThreshold(uint256 threshold) external;
    function enableModule(address module) external;
    function disableModule(address prevModule, address module) external;
    function setGuard(address guard) external;
    function setModuleGuard(address guard) external;
    function setFallbackHandler(address handler) external;
    function transfer(address to, uint256 amount) external returns (bool);
    function deploy(address ecdsaSigner, bytes blob) external returns (address);
    function isValidSignature(bytes32 hash, bytes signature) external view returns (bytes4);
}

/// 成员 ECDSA 密钥：`m/44'/60'/23294'/0/{index}`。
pub fn owner_ecdsa_key(index: u32) -> KeyRef {
    KeyRef::bip44(44, 60, VAULT_ECDSA_ACCOUNT, 0, index)
}

/// 成员 ML-DSA-44 密钥：`pq_seed(ML-DSA-44, 0x5AFE0000 + index)`。
pub fn owner_pq_key(index: u32) -> KeyRef {
    KeyRef::Pq {
        account: VAULT_PQ_ACCOUNT_BASE.wrapping_add(index),
    }
}

/// 成员公钥（可导出给创建保险箱的设备）。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct OwnerPublic {
    pub ecdsa: Address,
    pub mldsa_pk: Vec<u8>,
}

/// 由本钱包派生第 `index` 个保险箱的成员公钥。
pub fn owner_public(keys: &dyn PublicKeys, index: u32) -> Result<OwnerPublic, ChainError> {
    let e = keys.public_key(&owner_ecdsa_key(index), &suite(suites::SECP256K1_ECDSA)?)?;
    let ecdsa = crate::address_from_pubkey(&e.0).map_err(|_| ChainError::Key)?;
    let p = keys.public_key(&owner_pq_key(index), &suite(suites::ML_DSA_44)?)?;
    if p.0.len() != mldsa::PUBLIC_KEY_LEN {
        return Err(ChainError::Key);
    }
    Ok(OwnerPublic {
        ecdsa,
        mldsa_pk: p.0,
    })
}

/// 成员公钥指纹（给用户逐字核对）：`keccak256(ecdsa ‖ mldsa_pk)` 前 8 字节，十六进制。
pub fn owner_fingerprint(o: &OwnerPublic) -> String {
    let mut b = Vec::with_capacity(20 + o.mldsa_pk.len());
    b.extend_from_slice(o.ecdsa.as_slice());
    b.extend_from_slice(&o.mldsa_pk);
    let h = keccak256(&b);
    let mut s = String::with_capacity(16);
    for x in &h[..8] {
        s.push_str(&alloc::format!("{x:02x}"));
    }
    s
}

/// Safe 交易（v1.4.1 `SafeTx`）。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SafeTx {
    pub to: Address,
    pub value: U256,
    pub data: Vec<u8>,
    /// 0 = call，1 = delegatecall
    pub operation: u8,
    pub safe_tx_gas: U256,
    pub base_gas: U256,
    pub gas_price: U256,
    pub gas_token: Address,
    pub refund_receiver: Address,
    pub nonce: U256,
}

impl SafeTx {
    /// 无退款的普通调用。
    pub fn call(to: Address, value: U256, data: Vec<u8>, nonce: U256) -> Self {
        Self {
            to,
            value,
            data,
            operation: 0,
            safe_tx_gas: U256::ZERO,
            base_gas: U256::ZERO,
            gas_price: U256::ZERO,
            gas_token: Address::ZERO,
            refund_receiver: Address::ZERO,
            nonce,
        }
    }

    fn to_value(&self) -> Value {
        let mut m = BTreeMap::new();
        m.insert("to".into(), Value::Bytes(self.to.to_vec()));
        m.insert("value".into(), Value::Bytes(self.value.to_be_bytes_vec()));
        m.insert("data".into(), Value::Bytes(self.data.clone()));
        m.insert("operation".into(), Value::Int(i64::from(self.operation)));
        m.insert(
            "safeTxGas".into(),
            Value::Bytes(self.safe_tx_gas.to_be_bytes_vec()),
        );
        m.insert(
            "baseGas".into(),
            Value::Bytes(self.base_gas.to_be_bytes_vec()),
        );
        m.insert(
            "gasPrice".into(),
            Value::Bytes(self.gas_price.to_be_bytes_vec()),
        );
        m.insert("gasToken".into(), Value::Bytes(self.gas_token.to_vec()));
        m.insert(
            "refundReceiver".into(),
            Value::Bytes(self.refund_receiver.to_vec()),
        );
        m.insert("nonce".into(), Value::Bytes(self.nonce.to_be_bytes_vec()));
        Value::Map(m)
    }
}

/// Safe v1.4.1 域分隔符。
pub fn domain_separator(chain_id: u64, safe: Address) -> B256 {
    keccak256((DOMAIN_TYPEHASH, U256::from(chain_id), safe).abi_encode())
}

/// `safeTxHash`（= `keccak256(encodeTransactionData(...))`，适配器验签的摘要）。
pub fn safe_tx_hash(chain_id: u64, safe: Address, tx: &SafeTx) -> B256 {
    let struct_hash = keccak256(
        (
            SAFE_TX_TYPEHASH,
            tx.to,
            tx.value,
            keccak256(&tx.data),
            U256::from(tx.operation),
            tx.safe_tx_gas,
            tx.base_gas,
            tx.gas_price,
            tx.gas_token,
            tx.refund_receiver,
            tx.nonce,
        )
            .abi_encode(),
    );
    let mut pre = Vec::with_capacity(66);
    pre.extend_from_slice(&[0x19, 0x01]);
    pre.extend_from_slice(domain_separator(chain_id, safe).as_slice());
    pre.extend_from_slice(struct_hash.as_slice());
    keccak256(&pre)
}

/// 成员签名计划：本钱包作为保险箱第 `owner_index` 号成员对一笔 Safe 交易签名。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SafeOwnerPlan {
    pub plan_id: String,
    pub revision: u32,
    pub chain_id: u64,
    pub safe: Address,
    /// 成员密钥序号（`owner_ecdsa_key` / `owner_pq_key` 的 index）
    pub owner_index: u32,
    /// 本成员适配器是否为混合（ECDSA + ML-DSA）
    pub hybrid: bool,
    pub tx: SafeTx,
    pub expires_at: u64,
    pub policy_version: String,
}

impl SafeOwnerPlan {
    fn to_value(&self) -> Value {
        let mut m = BTreeMap::new();
        m.insert("planId".into(), Value::Text(self.plan_id.clone()));
        m.insert("revision".into(), Value::Int(i64::from(self.revision)));
        m.insert(
            "chainId".into(),
            Value::Text(alloc::format!("eip155:{}", self.chain_id)),
        );
        m.insert("safe".into(), Value::Bytes(self.safe.to_vec()));
        m.insert("ownerIndex".into(), Value::Int(i64::from(self.owner_index)));
        m.insert("hybrid".into(), Value::Bool(self.hybrid));
        m.insert("safeTx".into(), self.tx.to_value());
        m.insert("expiresAt".into(), Value::Int(self.expires_at as i64));
        m.insert(
            "policyVersion".into(),
            Value::Text(self.policy_version.clone()),
        );
        Value::Map(m)
    }

    pub fn digest(&self) -> [u8; 32] {
        digest(PLAN_OBJECT_TYPE, PLAN_SCHEMA_VERSION, &self.to_value()).value
    }

    pub fn safe_tx_hash(&self) -> B256 {
        safe_tx_hash(self.chain_id, self.safe, &self.tx)
    }
}

impl SigningPlan for SafeOwnerPlan {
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
        SafeOwnerPlan::digest(self)
    }
}

/// 待组装：摘要、预期的 ECDSA 地址（混合期）、预期的 ML-DSA 公钥。
pub struct SafeOwnerUnsigned {
    pub hash: B256,
    pub ecdsa: Option<Address>,
    pub mldsa_pk: Vec<u8>,
}

/// 保险箱成员签名适配器：输出适配器签名（混合 2485 字节 / 纯 2420 字节）。
/// 只签名、不上链，`max_fee` 为 0；付 gas 的执行交易另走普通账户的 EVM 计划。
pub struct SafeOwnerAdapter;

impl SigningAdapter for SafeOwnerAdapter {
    type Plan = SafeOwnerPlan;
    type Unsigned = SafeOwnerUnsigned;

    fn prepare(
        &self,
        plan: &SafeOwnerPlan,
        keys: &dyn PublicKeys,
    ) -> Result<Prepared<SafeOwnerUnsigned>, ChainError> {
        if plan.tx.operation > 1 {
            return Err(ChainError::Malformed("operation".into()));
        }
        let hash = plan.safe_tx_hash();
        let owner = owner_public(keys, plan.owner_index)?;
        let mut requests = Vec::with_capacity(2);
        if plan.hybrid {
            requests.push(SignRequest {
                key: owner_ecdsa_key(plan.owner_index),
                suite: suite(suites::SECP256K1_ECDSA)?,
                mode: suites::MODE_PREHASH.into(),
                message: hash.to_vec(),
                context: alloc::vec::Vec::new(),
            });
        }
        requests.push(SignRequest {
            key: owner_pq_key(plan.owner_index),
            suite: suite(suites::ML_DSA_44)?,
            mode: suites::MODE_PURE.into(),
            message: hash.to_vec(),
            context: alloc::vec::Vec::new(),
        });
        Ok(Prepared {
            unsigned: SafeOwnerUnsigned {
                hash,
                ecdsa: plan.hybrid.then_some(owner.ecdsa),
                mldsa_pk: owner.mldsa_pk,
            },
            requests,
            max_fee: 0,
        })
    }

    fn assemble(
        &self,
        _plan: &SafeOwnerPlan,
        u: SafeOwnerUnsigned,
        parts: Vec<SignedPart>,
    ) -> Result<Vec<u8>, ChainError> {
        let mut it = parts.into_iter();
        let mut out = Vec::with_capacity(HYBRID_SIG_LEN);
        if let Some(expected) = u.ecdsa {
            let p = it.next().ok_or(ChainError::SelfCheck)?;
            let mut sig: [u8; 65] = p
                .signature
                .0
                .as_slice()
                .try_into()
                .map_err(|_| ChainError::SelfCheck)?;
            if sig[64] > 1 {
                return Err(ChainError::SelfCheck);
            }
            sig[64] += 27;
            if crate::recover_hash(&u.hash, &sig).map_err(|_| ChainError::SelfCheck)? != expected {
                return Err(ChainError::SelfCheck);
            }
            out.extend_from_slice(&sig);
        }
        let p = it.next().ok_or(ChainError::SelfCheck)?;
        if it.next().is_some()
            || p.public_key.0 != u.mldsa_pk
            || p.signature.0.len() != mldsa::SIGNATURE_LEN
        {
            return Err(ChainError::SelfCheck);
        }
        out.extend_from_slice(&p.signature.0);
        Ok(out)
    }
}

/// 一个所有者（适配器地址）的签名。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct OwnerSignature {
    pub owner: Address,
    pub signature: Vec<u8>,
}

/// Safe 合约签名编码：按所有者升序；静态区 `r = 所有者, s = 偏移, v = 0`，动态区 `长度 ‖ 签名`。
/// 重复的所有者被拒绝。
pub fn encode_signatures(sigs: &[OwnerSignature]) -> Result<Vec<u8>, ChainError> {
    let mut s: Vec<&OwnerSignature> = sigs.iter().collect();
    s.sort_by_key(|x| x.owner);
    if s.windows(2).any(|w| w[0].owner == w[1].owner) {
        return Err(ChainError::Malformed("duplicate owner".into()));
    }
    let n = s.len();
    let mut head = Vec::with_capacity(65 * n);
    let mut tail = Vec::new();
    for x in s {
        head.extend_from_slice(B256::left_padding_from(x.owner.as_slice()).as_slice());
        head.extend_from_slice(&U256::from(65 * n + tail.len()).to_be_bytes::<32>());
        head.push(0);
        tail.extend_from_slice(&U256::from(x.signature.len()).to_be_bytes::<32>());
        tail.extend_from_slice(&x.signature);
    }
    head.extend_from_slice(&tail);
    Ok(head)
}

/// `execTransaction` 调用数据。
pub fn exec_transaction_calldata(tx: &SafeTx, signatures: Vec<u8>) -> Vec<u8> {
    execTransactionCall {
        to: tx.to,
        value: tx.value,
        data: Bytes::from(tx.data.clone()),
        operation: tx.operation,
        safeTxGas: tx.safe_tx_gas,
        baseGas: tx.base_gas,
        gasPrice: tx.gas_price,
        gasToken: tx.gas_token,
        refundReceiver: tx.refund_receiver,
        signatures: Bytes::from(signatures),
    }
    .abi_encode()
}

/// 保险箱部署所需的固定合约地址（按链配置）。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Deployment {
    pub singleton: Address,
    pub proxy_factory: Address,
    pub owner_factory: Address,
}

/// 允许的成员数与门限组合（用户决定 2026-12-08）：2/3、2/4、3/4。
/// 3/3、4/4 任何一把钥匙丢失即永久锁死；1/n 单把钥匙就能动用，都不允许。
pub fn threshold_allowed(members: usize, threshold: u64) -> bool {
    matches!((members, threshold), (3, 2) | (4, 2) | (4, 3))
}

/// `Safe.setup` 初始化数据：给定门限，不启用任何模块、不设 fallback handler、不设守卫。
/// 用户决定（2026-12-08，越干净越安全）：动用资产只有成员门限签名（抗量子）一条路。
pub fn setup_initializer(owners: &[Address], threshold: u64) -> Result<Vec<u8>, ChainError> {
    if !threshold_allowed(owners.len(), threshold) {
        return Err(ChainError::Malformed("threshold".into()));
    }
    Ok(setupCall {
        owners: owners.to_vec(),
        threshold: U256::from(threshold),
        to: Address::ZERO,
        data: Bytes::new(),
        fallbackHandler: Address::ZERO,
        paymentToken: Address::ZERO,
        payment: U256::ZERO,
        paymentReceiver: Address::ZERO,
    }
    .abi_encode())
}

/// `SafeProxyFactory.createProxyWithNonce` 调用数据。
pub fn create_proxy_calldata(d: &Deployment, initializer: Vec<u8>, salt_nonce: U256) -> Vec<u8> {
    createProxyWithNonceCall {
        singleton: d.singleton,
        initializer: Bytes::from(initializer),
        saltNonce: salt_nonce,
    }
    .abi_encode()
}

/// `PqOwnerFactory.deploy(ecdsaSigner, blob)` 调用数据（`ecdsa` 为 `None` 即纯 ML-DSA 适配器）。
pub fn deploy_adapter_calldata(
    ecdsa: Option<Address>,
    mldsa_pk: &[u8],
) -> Result<Vec<u8>, ChainError> {
    let blob = mldsa::verifier_blob(mldsa_pk)
        .map_err(|_| ChainError::Malformed("ML-DSA public key".into()))?;
    Ok(deployCall {
        ecdsaSigner: ecdsa.unwrap_or(Address::ZERO),
        blob: Bytes::from(blob),
    }
    .abi_encode())
}

/// 发往钱包内置保险箱基础合约的部署调用（确认窗口解码用）。
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum VaultDeployCall {
    /// `PqOwnerFactory.deploy`：新建一个成员适配器合约。`ecdsa` 为 `None` 即纯 ML-DSA 适配器。
    Adapter {
        ecdsa: Option<Address>,
        blob_len: usize,
    },
    /// `SafeProxyFactory.createProxyWithNonce`：新建 Safe 保险箱。
    /// `clean` 表示初始化与钱包自己生成的一致：不启用模块、不设 fallback、不付费给任何人，且门限允许。
    Create {
        owners: Vec<Address>,
        threshold: U256,
        clean: bool,
    },
}

/// 识别发往本部署 `owner_factory` / `proxy_factory` 的调用。只接受规范编码（解码后重新编码必须逐字节一致），
/// 其他目标、其他函数、Safe 实现合约不是内置版本，一律返回 `None`（按无法解码处理）。
pub fn decode_vault_deploy_call(
    d: &Deployment,
    to: Address,
    data: &[u8],
) -> Option<VaultDeployCall> {
    if to == d.owner_factory {
        let c = deployCall::abi_decode(data).ok()?;
        if c.abi_encode() != data || c.blob.is_empty() {
            return None;
        }
        return Some(VaultDeployCall::Adapter {
            ecdsa: (c.ecdsaSigner != Address::ZERO).then_some(c.ecdsaSigner),
            blob_len: c.blob.len(),
        });
    }
    if to == d.proxy_factory {
        let c = createProxyWithNonceCall::abi_decode(data).ok()?;
        if c.abi_encode() != data || c.singleton != d.singleton {
            return None;
        }
        let init = setupCall::abi_decode(&c.initializer).ok()?;
        if init.abi_encode() != c.initializer.as_ref() {
            return None;
        }
        let clean = init.to == Address::ZERO
            && init.data.is_empty()
            && init.fallbackHandler == Address::ZERO
            && init.paymentToken == Address::ZERO
            && init.payment == U256::ZERO
            && init.paymentReceiver == Address::ZERO
            && u64::try_from(init.threshold).is_ok_and(|t| threshold_allowed(init.owners.len(), t));
        return Some(VaultDeployCall::Create {
            owners: init.owners,
            threshold: init.threshold,
            clean,
        });
    }
    None
}

/// 验活用的 `isValidSignature(bytes32,bytes)` 调用数据。
pub fn is_valid_signature_calldata(hash: B256, signature: Vec<u8>) -> Vec<u8> {
    isValidSignatureCall {
        hash,
        signature: Bytes::from(signature),
    }
    .abi_encode()
}

/// 保险箱调用的风险等级（确认窗口用）。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Risk {
    /// 普通转账或合约调用
    Normal,
    /// 改成员、门限、额度
    Sensitive,
    /// 改模块、守卫、fallback，或 delegatecall：可能让保险箱失去保护
    Critical,
}

impl Risk {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Normal => "normal",
            Self::Sensitive => "sensitive",
            Self::Critical => "critical",
        }
    }
}

/// 识别 Safe 交易的调用（自调用的管理函数、ERC-20 转账），返回（名称, 风险）。
pub fn classify(safe: Address, tx: &SafeTx) -> (&'static str, Risk) {
    if tx.operation != 0 {
        return ("delegatecall", Risk::Critical);
    }
    // 作废用的空交易：保险箱给自己转 0、无数据，只为占用序号（取代同序号的其他提案）
    if tx.to == safe && tx.data.is_empty() && tx.value.is_zero() {
        return ("rejection", Risk::Normal);
    }
    let sel: [u8; 4] = match tx.data.get(..4).and_then(|s| s.try_into().ok()) {
        Some(s) => s,
        None => {
            return if tx.data.is_empty() {
                ("transfer", Risk::Normal)
            } else {
                ("call", Risk::Normal)
            };
        }
    };
    if tx.to == safe {
        return match sel {
            addOwnerWithThresholdCall::SELECTOR => ("addOwnerWithThreshold", Risk::Sensitive),
            removeOwnerCall::SELECTOR => ("removeOwner", Risk::Sensitive),
            swapOwnerCall::SELECTOR => ("swapOwner", Risk::Sensitive),
            changeThresholdCall::SELECTOR => ("changeThreshold", Risk::Sensitive),
            enableModuleCall::SELECTOR => ("enableModule", Risk::Critical),
            disableModuleCall::SELECTOR => ("disableModule", Risk::Critical),
            setGuardCall::SELECTOR => ("setGuard", Risk::Critical),
            setModuleGuardCall::SELECTOR => ("setModuleGuard", Risk::Critical),
            setFallbackHandlerCall::SELECTOR => ("setFallbackHandler", Risk::Critical),
            _ => ("safeSelfCall", Risk::Critical),
        };
    }
    match sel {
        transferCall::SELECTOR => ("erc20Transfer", Risk::Normal),
        _ => ("call", Risk::Normal),
    }
}

/// 保险箱调用数据：`swapOwner`。
pub fn swap_owner_calldata(prev: Address, old: Address, new: Address) -> Vec<u8> {
    swapOwnerCall {
        prevOwner: prev,
        oldOwner: old,
        newOwner: new,
    }
    .abi_encode()
}

#[cfg(test)]
mod tests {
    use super::*;
    use alloy_primitives::address;

    #[test]
    fn threshold_policy() {
        let o = |n: usize| {
            (0..n)
                .map(|i| Address::with_last_byte(i as u8 + 1))
                .collect::<alloc::vec::Vec<_>>()
        };
        for (n, t) in [(3, 2), (4, 2), (4, 3)] {
            assert!(setup_initializer(&o(n), t).is_ok(), "{t}/{n}");
        }
        for (n, t) in [(3, 1), (3, 3), (4, 4), (4, 1), (2, 2), (5, 3)] {
            assert!(setup_initializer(&o(n), t).is_err(), "{t}/{n}");
        }
    }

    #[test]
    fn decode_vault_deploy_calls() {
        let d = Deployment {
            singleton: Address::with_last_byte(0x51),
            proxy_factory: Address::with_last_byte(0x9f),
            owner_factory: Address::with_last_byte(0x0f),
        };
        let owners: Vec<Address> = (1..=3).map(Address::with_last_byte).collect();
        // 钱包自己生成的创建调用：干净
        let create =
            create_proxy_calldata(&d, setup_initializer(&owners, 2).unwrap(), U256::from(7));
        assert_eq!(
            decode_vault_deploy_call(&d, d.proxy_factory, &create),
            Some(VaultDeployCall::Create {
                owners: owners.clone(),
                threshold: U256::from(2),
                clean: true
            })
        );
        // 发往别的地址、或换了 Safe 实现：不认
        assert_eq!(decode_vault_deploy_call(&d, d.owner_factory, &create), None);
        let other = Deployment {
            singleton: Address::with_last_byte(0x66),
            ..d.clone()
        };
        assert_eq!(
            decode_vault_deploy_call(
                &d,
                d.proxy_factory,
                &create_proxy_calldata(&other, setup_initializer(&owners, 2).unwrap(), U256::ZERO)
            ),
            None
        );
        // 初始化带 fallback 或付费：能解码但不干净
        let dirty = setupCall {
            owners: owners.clone(),
            threshold: U256::from(2),
            to: Address::ZERO,
            data: Bytes::new(),
            fallbackHandler: Address::with_last_byte(0xee),
            paymentToken: Address::ZERO,
            payment: U256::ZERO,
            paymentReceiver: Address::ZERO,
        }
        .abi_encode();
        assert!(matches!(
            decode_vault_deploy_call(
                &d,
                d.proxy_factory,
                &create_proxy_calldata(&d, dirty, U256::ZERO)
            ),
            Some(VaultDeployCall::Create { clean: false, .. })
        ));
        // 适配器部署：混合与纯
        let blob = alloc::vec![0xab; 100];
        let hyb = deployCall {
            ecdsaSigner: owners[0],
            blob: Bytes::from(blob.clone()),
        }
        .abi_encode();
        assert_eq!(
            decode_vault_deploy_call(&d, d.owner_factory, &hyb),
            Some(VaultDeployCall::Adapter {
                ecdsa: Some(owners[0]),
                blob_len: 100
            })
        );
        let pure = deployCall {
            ecdsaSigner: Address::ZERO,
            blob: Bytes::from(blob),
        }
        .abi_encode();
        assert!(matches!(
            decode_vault_deploy_call(&d, d.owner_factory, &pure),
            Some(VaultDeployCall::Adapter { ecdsa: None, .. })
        ));
        // 非规范编码（尾部多字节）不认
        let mut extra = hyb.clone();
        extra.push(0);
        assert_eq!(decode_vault_deploy_call(&d, d.owner_factory, &extra), None);
    }

    #[test]
    fn typehashes() {
        assert_eq!(
            DOMAIN_TYPEHASH,
            keccak256("EIP712Domain(uint256 chainId,address verifyingContract)")
        );
        assert_eq!(
            SAFE_TX_TYPEHASH,
            keccak256(
                "SafeTx(address to,uint256 value,bytes data,uint8 operation,uint256 safeTxGas,uint256 baseGas,uint256 gasPrice,address gasToken,address refundReceiver,uint256 nonce)"
            )
        );
    }

    #[test]
    fn signatures_sorted_with_offsets() {
        let a = address!("00000000000000000000000000000000000000aa");
        let b = address!("00000000000000000000000000000000000000bb");
        let enc = encode_signatures(&[
            OwnerSignature {
                owner: b,
                signature: alloc::vec![2u8; 3],
            },
            OwnerSignature {
                owner: a,
                signature: alloc::vec![1u8; 2],
            },
        ])
        .expect("encode");
        assert_eq!(&enc[12..32], a.as_slice());
        assert_eq!(enc[63], 130); // a 的偏移 = 65*2
        assert_eq!(enc[64], 0);
        assert_eq!(&enc[65 + 12..65 + 32], b.as_slice());
        assert_eq!(enc[65 + 63], 130 + 32 + 2);
        assert_eq!(enc[130 + 31], 2);
        assert_eq!(&enc[162..164], &[1, 1]);
        assert_eq!(enc[164 + 31], 3);
        assert_eq!(enc.len(), 130 + 34 + 35);
        assert!(
            encode_signatures(&[
                OwnerSignature {
                    owner: a,
                    signature: alloc::vec![]
                },
                OwnerSignature {
                    owner: a,
                    signature: alloc::vec![]
                },
            ])
            .is_err()
        );
    }

    #[test]
    fn classify_admin_calls() {
        let safe = address!("00000000000000000000000000000000000005af");
        let other = address!("0000000000000000000000000000000000000a11");
        let t = |to, data: Vec<u8>, op| SafeTx {
            operation: op,
            ..SafeTx::call(to, U256::ZERO, data, U256::ZERO)
        };
        let guard = setGuardCall {
            guard: Address::ZERO,
        }
        .abi_encode();
        assert_eq!(classify(safe, &t(safe, guard, 0)).1, Risk::Critical);
        assert_eq!(
            classify(safe, &t(safe, swap_owner_calldata(safe, safe, safe), 0)).0,
            "swapOwner"
        );
        assert_eq!(
            classify(safe, &t(other, alloc::vec![], 1)).1,
            Risk::Critical
        );
        assert_eq!(
            classify(safe, &t(other, alloc::vec![], 0)),
            ("transfer", Risk::Normal)
        );
        assert_eq!(
            classify(safe, &t(other, alloc::vec![1, 2, 3, 4], 0)),
            ("call", Risk::Normal)
        );
    }
}
