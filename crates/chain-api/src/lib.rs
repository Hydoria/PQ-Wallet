//! 链适配接口（架构 §7.4 ChainAdapter、§7.5 AccountAdapter 的签名部分）。
//!
//! 目标：签名器对任何链执行同一套核验（摘要、计划与批准一致、有效期、链代码、费用上限、
//! 用户验证、防重放），链相关的工作全部由适配器完成。新增一条链只需实现本接口，
//! 不修改签名器，也不修改密码套件层（架构约束第 1 条）。
//!
//! 流程：
//! 1. [`SigningAdapter::prepare`]：从计划构建待签结构，给出每个签名请求（密钥路径、套件、待签哈希）
//!    与最高费用；需要公钥时（核对输入、找零是否属于本钱包）通过 [`PublicKeys`] 向签名器查询。
//! 2. 签名器核验批准、按套件从注册表取 Provider 签名，并验证每个签名。
//! 3. [`SigningAdapter::assemble`]：把签名组装成可广播的字节，并自检（例如恢复出的发送方）。
#![no_std]
extern crate alloc;

use alloc::string::String;
use alloc::vec::Vec;
use crypto_api::{PublicKey, Signature, SuiteId};

/// 密钥引用。私钥只在签名器内部派生。
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum KeyRef {
    /// BIP-32 派生路径（硬化位 0x8000_0000），经典套件使用
    Bip32(Vec<u32>),
    /// 后量子套件的账户序号（ADR-008：`pq_seed(套件, 账户)`）
    Pq { account: u32 },
}

pub const HARDENED: u32 = 0x8000_0000;

/// 链适配器引用的签名套件 ID（与 `crypto-classic` 注册的 ID 相同；签名器测试核对一致）。
pub mod suites {
    /// secp256k1 ECDSA，32 字节预哈希输入，输出 r‖s‖recid（65 字节，低 s），公钥为 33 字节压缩格式
    pub const SECP256K1_ECDSA: &str = "sig/secp256k1/ecdsa-prehash/rsv-lows/v1";
    /// BIP-340 Schnorr，公钥为 32 字节 x-only
    pub const SECP256K1_BIP340: &str = "sig/secp256k1/schnorr-bip340/raw/v1";
    /// BIP-341 key-path（空脚本树 TapTweak），公钥为 32 字节输出公钥
    pub const SECP256K1_BIP341_KEYPATH: &str = "sig/secp256k1/schnorr-bip341-keypath/raw/v1";
    /// ML-DSA-44（FIPS 204，pure，hedged）
    pub const ML_DSA_44: &str = "sig/ml-dsa-44/fips204/pure-hedged/v1";
    /// 经典套件的输入模式
    pub const MODE_PREHASH: &str = "prehash";
    /// ML-DSA 的输入模式（pure，上下文为空）
    pub const MODE_PURE: &str = "pure";
}

/// 由常量构造套件 ID（常量均为合法 ID）。
pub fn suite(id: &str) -> Result<SuiteId, ChainError> {
    SuiteId::parse(id).map_err(|_| ChainError::Malformed(String::from("suite id")))
}

impl KeyRef {
    /// BIP-44 形式路径：`m/purpose'/coin'/account'/change/index`。
    pub fn bip44(purpose: u32, coin: u32, account: u32, change: u32, index: u32) -> Self {
        Self::Bip32(alloc::vec![
            purpose | HARDENED,
            coin | HARDENED,
            account | HARDENED,
            change,
            index
        ])
    }

    /// BIP-32 路径（后量子账户无路径）。
    pub fn path(&self) -> Option<&[u32]> {
        match self {
            Self::Bip32(p) => Some(p),
            Self::Pq { .. } => None,
        }
    }
}

/// 一个签名请求。`message` 为套件规定的待签输入（经典套件为 32 字节预哈希）。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SignRequest {
    pub key: KeyRef,
    pub suite: SuiteId,
    /// 输入模式：经典套件为 [`suites::MODE_PREHASH`]，抗量子套件为 [`suites::MODE_PURE`]
    pub mode: String,
    pub message: Vec<u8>,
    /// FIPS 204/205/206 的上下文字符串（≤255 字节），由链适配器按该链规范给出（ADR-010 §6）。
    /// 经典套件与 Safe 保险箱（链上验签合约用空上下文）为空。
    pub context: Vec<u8>,
}

/// 签名结果：与请求一一对应。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SignedPart {
    pub public_key: PublicKey,
    pub signature: Signature,
}

/// 链适配错误。
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ChainError {
    /// 待签数据无法解析或不合规
    Malformed(String),
    /// 计划中的链与待签数据中的链不一致
    ChainMismatch,
    /// 计划声称属于本钱包的密钥、地址或找零与派生结果不符
    Ownership,
    /// 组装后的自检失败
    SelfCheck,
    /// 公钥查询失败
    Key,
}

/// 签名器提供的公钥查询（私钥不出签名器）。
pub trait PublicKeys {
    fn public_key(&self, key: &KeyRef, suite: &SuiteId) -> Result<PublicKey, ChainError>;
}

/// 待签计划的通用部分（签名器据此核验批准）。
pub trait SigningPlan {
    fn plan_id(&self) -> &str;
    fn revision(&self) -> u32;
    /// 链代码（EVM 为链 ID；其他链为不与 EVM 重叠的编号），必须与批准一致
    fn chain_code(&self) -> u64;
    /// Unix 秒
    fn expires_at(&self) -> u64;
    /// 计划摘要（规范编码，ADR-003）；用户验证的挑战值
    fn digest(&self) -> [u8; 32];
}

/// 准备结果。
pub struct Prepared<U> {
    pub unsigned: U,
    pub requests: Vec<SignRequest>,
    /// 最多可能支付的费用（链的最小单位），不得超过批准上限
    pub max_fee: u128,
}

/// 签名适配器。实现者为链适配 crate（chain-evm、chain-bitcoin…）。
pub trait SigningAdapter {
    type Plan: SigningPlan;
    type Unsigned;

    fn prepare(
        &self,
        plan: &Self::Plan,
        keys: &dyn PublicKeys,
    ) -> Result<Prepared<Self::Unsigned>, ChainError>;

    /// 组装并自检，返回可广播（或交给 DApp）的字节。
    fn assemble(
        &self,
        plan: &Self::Plan,
        unsigned: Self::Unsigned,
        parts: Vec<SignedPart>,
    ) -> Result<Vec<u8>, ChainError>;
}
