//! FN-DSA（Falcon，FIPS 206 尚未发布）：`fn-dsa`（Thomas Pornin，NCC Group）。
//!
//! **标准未定稿**：上游声明正式标准发布后，密钥编码、预哈希与域分离都可能变化，本实现生成的密钥
//! 可能与最终标准不互通。因此套件标识的规范来源写作 `pre-fips206`；标准发布后新增
//! `sig/fn-dsa-*/fips206/...` 套件，本套件转为只验证（ADR-001 生命周期）。
//!
//! - 只有一个实现，没有备用实现交叉核对（Rust 生态暂无第二个成熟的 FN-DSA 实现）。
//! - 密钥：以 [`crate::expand_seed`]（标签 `fn-keygen`）派生的 SHAKE256 流作为密钥生成随机源。
//!   密钥生成依赖库内部如何消费随机数，所以**升级 `fn-dsa` 前必须先跑派生固定向量测试**
//!   （`tests/derivation_kat.rs`），否则同一助记词可能恢复出不同的公钥。
//! - 签名：Falcon 签名需要随机数（盐与高斯采样）。随机源为
//!   `SHAKE256(种子 ‖ 宿主随机数 ‖ 上下文 ‖ 消息)`：宿主随机数正常时等同随机签名；宿主随机数失效
//!   （全零）时退化为“按消息确定”的签名，不会出现“同一随机数签不同消息”。
//! - 浮点：x86_64 与 aarch64 用硬件浮点；wasm32 用库内的软件浮点模拟（上游称尽力常数时间）。
use alloc::{boxed::Box, vec, vec::Vec};
use crypto_api::*;
use fn_dsa::{
    DomainContext, FN_DSA_LOGN_512, FN_DSA_LOGN_1024, HASH_ID_RAW, KeyPairGenerator,
    KeyPairGeneratorStandard, SigningKey, SigningKeyStandard, VerifyingKey, VerifyingKey512,
    VerifyingKey1024, sign_key_size, signature_size, vrfy_key_size,
};
use zeroize::Zeroizing;

// fn-dsa 的随机数接口是 rand_core 0.6，与 crate::ShakeRng 实现的是同一个 trait
use crate::{PLATFORM, ShakeRng as Xof, check_sig_input, expand_seed};

pub const SUITE_FN_DSA_512: &str = "sig/fn-dsa-512/pre-fips206/pure-hedged/v1";
pub const SUITE_FN_DSA_1024: &str = "sig/fn-dsa-1024/pre-fips206/pure-hedged/v1";

const SUITES: &[SuiteSupport] = &[
    SuiteSupport {
        suite_id: SUITE_FN_DSA_512,
        can_generate: true,
        can_sign: true,
        can_verify: true,
    },
    SuiteSupport {
        suite_id: SUITE_FN_DSA_1024,
        can_generate: true,
        can_sign: true,
        can_verify: true,
    },
];

fn logn_of(suite: &SuiteId) -> Result<u32, CryptoError> {
    match suite.as_str() {
        SUITE_FN_DSA_512 => Ok(FN_DSA_LOGN_512),
        SUITE_FN_DSA_1024 => Ok(FN_DSA_LOGN_1024),
        _ => Err(CryptoError::UnsupportedSuite),
    }
}

/// 从种子生成（私钥编码，公钥编码）。私钥编码离开作用域即清零。
fn keypair(suite: &SuiteId, seed: &[u8; 32]) -> Result<(Zeroizing<Vec<u8>>, Vec<u8>), CryptoError> {
    let logn = logn_of(suite)?;
    let mut rs = Zeroizing::new([0u8; 48]);
    expand_seed(suite.as_str(), b"fn-keygen", seed, &mut rs[..]);
    let mut rng = Xof::new(&[&rs[..]]);
    let mut sk = Zeroizing::new(vec![0u8; sign_key_size(logn)]);
    let mut vk = vec![0u8; vrfy_key_size(logn)];
    // 生成器内部有数十 KB 临时缓冲，放在堆上（wasm 栈较小）
    let mut kg: Box<KeyPairGeneratorStandard> = Box::default();
    kg.keygen(logn, &mut rng, &mut sk, &mut vk);
    Ok((sk, vk))
}

pub struct PorninFnDsa {
    desc: ProviderDescriptor,
}

impl Default for PorninFnDsa {
    fn default() -> Self {
        Self {
            desc: ProviderDescriptor {
                provider_id: "pornin-fn-dsa",
                implementation_version: "0.4.0",
                platform: PLATFORM,
                suites: SUITES,
            },
        }
    }
}

impl SignatureProvider for PorninFnDsa {
    fn descriptor(&self) -> &ProviderDescriptor {
        &self.desc
    }

    fn keygen_from_seed(
        &self,
        suite: &SuiteId,
        seed: SecretSeed,
    ) -> Result<(KeyHandle, PublicKey), CryptoError> {
        let (_sk, vk) = keypair(suite, seed.expose())?;
        Ok((KeyHandle::new(suite.clone(), seed), PublicKey(vk)))
    }

    fn sign(
        &self,
        key: &KeyHandle,
        input: &SignatureInput,
        rnd: &SigningRandomness,
    ) -> Result<Signature, CryptoError> {
        check_sig_input(key.suite(), input)?;
        let logn = logn_of(key.suite())?;
        let (skb, _vk) = keypair(key.suite(), key.seed().expose())?;
        let mut sk: Box<SigningKeyStandard> =
            Box::new(SigningKeyStandard::decode(&skb).ok_or(CryptoError::Internal)?);
        if sk.get_logn() != logn {
            return Err(CryptoError::Internal);
        }
        let mut rng = Xof::new(&[
            b"pqw/fn-dsa/sign/v1",
            key.seed().expose(),
            rnd.expose(),
            &input.context,
            &input.message,
        ]);
        let mut sig = vec![0u8; signature_size(logn)];
        sk.sign(
            &mut rng,
            &DomainContext(&input.context),
            &HASH_ID_RAW,
            &input.message,
            &mut sig,
        )
        .ok_or(CryptoError::InvalidInput)?;
        Ok(Signature(sig))
    }

    fn verify(
        &self,
        suite: &SuiteId,
        pk: &PublicKey,
        input: &SignatureInput,
        sig: &Signature,
    ) -> Result<VerifyOutcome, CryptoError> {
        check_sig_input(suite, input)?;
        let logn = logn_of(suite)?;
        if pk.0.len() != vrfy_key_size(logn) || sig.0.len() != signature_size(logn) {
            return Err(CryptoError::MalformedEncoding);
        }
        let ctx = DomainContext(&input.context);
        let ok = if logn == FN_DSA_LOGN_512 {
            VerifyingKey512::decode(&pk.0)
                .ok_or(CryptoError::MalformedEncoding)?
                .verify(&sig.0, &ctx, &HASH_ID_RAW, &input.message)
        } else {
            VerifyingKey1024::decode(&pk.0)
                .ok_or(CryptoError::MalformedEncoding)?
                .verify(&sig.0, &ctx, &HASH_ID_RAW, &input.message)
        };
        Ok(if ok {
            VerifyOutcome::Valid
        } else {
            VerifyOutcome::Invalid
        })
    }
}
