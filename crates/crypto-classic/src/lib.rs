//! 经典签名 Provider（ADR-001 §3，与 ML-DSA 同一接口、同一注册表）。
//!
//! 套件（协议语义不同即不同套件，ADR-001 §5）：
//! - `sig/secp256k1/ecdsa-prehash/rsv-lows/v1`：对 32 字节预哈希做 RFC 6979 确定性 ECDSA，s 取低值，
//!   签名编码 `r ‖ s ‖ recid`（65 字节，recid ∈ {0,1}），公钥为 33 字节压缩点。EVM 交易与消息、
//!   Bitcoin P2WPKH（BIP-143）共用；链适配器负责把签名转成各自的线上格式。
//! - `sig/secp256k1/schnorr-bip340/raw/v1`：BIP-340 Schnorr，消息为 32 字节，`rnd` 为辅助随机数；
//!   公钥为 32 字节 x 坐标。
//! - `sig/secp256k1/schnorr-bip341-keypath/raw/v1`：先按 BIP-341 以空脚本树调整私钥
//!   （`t = H_TapTweak(P)`），再做 BIP-340 签名；公钥为调整后的输出密钥（32 字节）。Taproot key-path 花费使用。
//!
//! 种子即 32 字节私钥标量（由密钥库按 BIP-32 路径派生）。输入模式必须为 `prehash`，上下文必须为空。
#![no_std]
extern crate alloc;

use alloc::vec::Vec;
use crypto_api::*;
use k256::ecdsa::signature::hazmat::PrehashVerifier;
use k256::elliptic_curve::PrimeField;
use k256::elliptic_curve::sec1::ToSec1Point;
use sha2::{Digest, Sha256};

pub const SUITE_ECDSA: &str = "sig/secp256k1/ecdsa-prehash/rsv-lows/v1";
pub const SUITE_BIP340: &str = "sig/secp256k1/schnorr-bip340/raw/v1";
pub const SUITE_BIP341_KEYPATH: &str = "sig/secp256k1/schnorr-bip341-keypath/raw/v1";
pub const MODE_PREHASH: &str = "prehash";

const PLATFORM: Platform = if cfg!(target_arch = "wasm32") {
    Platform::Wasm
} else {
    Platform::Native
};

const SUITES: &[SuiteSupport] = &[
    SuiteSupport {
        suite_id: SUITE_ECDSA,
        can_generate: true,
        can_sign: true,
        can_verify: true,
    },
    SuiteSupport {
        suite_id: SUITE_BIP340,
        can_generate: true,
        can_sign: true,
        can_verify: true,
    },
    SuiteSupport {
        suite_id: SUITE_BIP341_KEYPATH,
        can_generate: true,
        can_sign: true,
        can_verify: true,
    },
];

#[derive(Clone, Copy, PartialEq, Eq)]
enum Kind {
    Ecdsa,
    Bip340,
    Keypath,
}

fn kind_of(suite: &SuiteId) -> Result<Kind, CryptoError> {
    match suite.as_str() {
        SUITE_ECDSA => Ok(Kind::Ecdsa),
        SUITE_BIP340 => Ok(Kind::Bip340),
        SUITE_BIP341_KEYPATH => Ok(Kind::Keypath),
        _ => Err(CryptoError::UnsupportedSuite),
    }
}

fn prehash(suite: &SuiteId, input: &SignatureInput) -> Result<[u8; 32], CryptoError> {
    if &input.suite_id != suite || input.mode != MODE_PREHASH || !input.context.is_empty() {
        return Err(CryptoError::InvalidInput);
    }
    input
        .message
        .as_slice()
        .try_into()
        .map_err(|_| CryptoError::InvalidInput)
}

/// BIP-340 标签哈希。
pub fn tagged_hash(tag: &str, parts: &[&[u8]]) -> [u8; 32] {
    let t = Sha256::digest(tag.as_bytes());
    let mut h = Sha256::new();
    h.update(t);
    h.update(t);
    for p in parts {
        h.update(p);
    }
    h.finalize().into()
}

fn secret(seed: &SecretSeed) -> Result<k256::SecretKey, CryptoError> {
    k256::SecretKey::from_bytes(seed.expose().into()).map_err(|_| CryptoError::InvalidInput)
}

/// BIP-341 key-path 调整（空脚本树）：返回调整后的 Schnorr 私钥。
fn keypath_key(sk: &k256::SecretKey) -> Result<k256::schnorr::SigningKey, CryptoError> {
    let internal = k256::schnorr::SigningKey::from_bytes(&sk.to_bytes())
        .map_err(|_| CryptoError::InvalidInput)?;
    let x: [u8; 32] = internal.verifying_key().to_bytes().into();
    let t = Option::<k256::Scalar>::from(k256::Scalar::from_repr(
        tagged_hash("TapTweak", &[&x]).into(),
    ))
    .ok_or(CryptoError::Internal)?;
    // from_bytes 已把私钥调整为偶数 y 对应的形式
    let d = *internal.as_nonzero_scalar().as_ref() + t;
    k256::schnorr::SigningKey::from_bytes(&d.to_repr()).map_err(|_| CryptoError::Internal)
}

/// RustCrypto `k256` 实现的 secp256k1 Provider。
pub struct K256Provider {
    desc: ProviderDescriptor,
}

impl Default for K256Provider {
    fn default() -> Self {
        Self {
            desc: ProviderDescriptor {
                provider_id: "rustcrypto-k256",
                implementation_version: "0.14.0",
                platform: PLATFORM,
                suites: SUITES,
            },
        }
    }
}

impl SignatureProvider for K256Provider {
    fn descriptor(&self) -> &ProviderDescriptor {
        &self.desc
    }

    fn keygen_from_seed(
        &self,
        suite: &SuiteId,
        seed: SecretSeed,
    ) -> Result<(KeyHandle, PublicKey), CryptoError> {
        let kind = kind_of(suite)?;
        let sk = secret(&seed)?;
        let pk = match kind {
            Kind::Ecdsa => sk.public_key().to_sec1_point(true).as_bytes().to_vec(),
            Kind::Bip340 => {
                let s = k256::schnorr::SigningKey::from_bytes(&sk.to_bytes())
                    .map_err(|_| CryptoError::InvalidInput)?;
                s.verifying_key().to_bytes().to_vec()
            }
            Kind::Keypath => keypath_key(&sk)?.verifying_key().to_bytes().to_vec(),
        };
        Ok((KeyHandle::new(suite.clone(), seed), PublicKey(pk)))
    }

    fn sign(
        &self,
        key: &KeyHandle,
        input: &SignatureInput,
        rnd: &SigningRandomness,
    ) -> Result<Signature, CryptoError> {
        let kind = kind_of(key.suite())?;
        let h = prehash(key.suite(), input)?;
        let sk = secret(key.seed())?;
        match kind {
            Kind::Ecdsa => {
                let s = k256::ecdsa::SigningKey::from(&sk);
                let (sig, recid) = s.sign_prehash_recoverable(&h);
                // k256 已输出低 s；若仍为高 s（不应发生），翻转并调整 recid
                let low = sig.normalize_s();
                let recid = if low != sig {
                    k256::ecdsa::RecoveryId::new(!recid.is_y_odd(), recid.is_x_reduced())
                } else {
                    recid
                };
                let sig = low;
                let mut out = Vec::with_capacity(65);
                out.extend_from_slice(&sig.to_bytes());
                out.push(recid.to_byte() & 1);
                // 自检：签名可由公钥验证
                k256::ecdsa::VerifyingKey::from(&s)
                    .verify_prehash(&h, &sig)
                    .map_err(|_| CryptoError::Internal)?;
                Ok(Signature(out))
            }
            Kind::Bip340 | Kind::Keypath => {
                let s = if kind == Kind::Keypath {
                    keypath_key(&sk)?
                } else {
                    k256::schnorr::SigningKey::from_bytes(&sk.to_bytes())
                        .map_err(|_| CryptoError::InvalidInput)?
                };
                let sig = s
                    .sign_raw(&h, rnd.expose())
                    .map_err(|_| CryptoError::Internal)?;
                s.verifying_key()
                    .verify_raw(&h, &sig)
                    .map_err(|_| CryptoError::Internal)?;
                Ok(Signature(sig.to_bytes().to_vec()))
            }
        }
    }

    fn verify(
        &self,
        suite: &SuiteId,
        pk: &PublicKey,
        input: &SignatureInput,
        sig: &Signature,
    ) -> Result<VerifyOutcome, CryptoError> {
        let kind = kind_of(suite)?;
        let h = prehash(suite, input)?;
        let ok = match kind {
            Kind::Ecdsa => {
                if sig.0.len() != 65 || sig.0[64] > 1 {
                    return Err(CryptoError::MalformedEncoding);
                }
                let vk = k256::ecdsa::VerifyingKey::from_sec1_bytes(&pk.0)
                    .map_err(|_| CryptoError::MalformedEncoding)?;
                let s = k256::ecdsa::Signature::from_slice(&sig.0[..64])
                    .map_err(|_| CryptoError::MalformedEncoding)?;
                // 高 s 签名视为无效（可延展）
                s.normalize_s() == s && vk.verify_prehash(&h, &s).is_ok()
            }
            Kind::Bip340 | Kind::Keypath => {
                let vk = k256::schnorr::VerifyingKey::from_bytes(
                    pk.0.as_slice()
                        .try_into()
                        .map_err(|_| CryptoError::MalformedEncoding)?,
                )
                .map_err(|_| CryptoError::MalformedEncoding)?;
                let s = k256::schnorr::Signature::try_from(sig.0.as_slice())
                    .map_err(|_| CryptoError::MalformedEncoding)?;
                vk.verify_raw(&h, &s).is_ok()
            }
        };
        Ok(if ok {
            VerifyOutcome::Valid
        } else {
            VerifyOutcome::Invalid
        })
    }
}
