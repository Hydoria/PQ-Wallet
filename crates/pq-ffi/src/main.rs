//! Foundry `vm.ffi` 用的命令行工具。输出均为 `0x` 开头的 ABI 编码。
//!
//! - `keys <seed32>`：`abi.encode(bytes pk, bytes blob)`
//! - `sign <seed32> <msg32>`：`abi.encode(bytes sig)`（pure 模式，空上下文，随机化签名）
//! - `blob <pkhex>`：`abi.encode(bytes blob)`
//! - `verify <pkhex> <msg32> <sighex>`：`abi.encode(bool)`，RustCrypto 参考实现的判定（差分测试用）
//! - `forge-zero-t1 <rho32> <msg32>`：审计复现（PQ-05）。`t1` 全 0 的退化公钥，任何人都能造出有效签名：
//!   `abi.encode(bytes pk, bytes blob, bytes sig)`，签名不需要任何私钥。

use alloy_primitives::Bytes;
use alloy_sol_types::SolValue;
use crypto_api::{Operation, SecretSeed, SignatureInput, SigningRandomness, SuiteId};
use crypto_registry::Registry;

const SUITE: &str = "sig/ml-dsa-44/fips204/pure-hedged/v1";

fn arg32(s: &str) -> [u8; 32] {
    let v = hex::decode(s.trim_start_matches("0x")).expect("hex");
    v.try_into().expect("32 bytes")
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let suite = SuiteId::parse(SUITE).expect("suite");
    let reg = Registry::release();
    let out = match args.get(1).map(String::as_str) {
        Some("keys") => {
            let p = reg.resolve(&suite, Operation::Generate).expect("provider");
            let (_, pk) = p
                .keygen_from_seed(&suite, SecretSeed::from_bytes(arg32(&args[2])))
                .expect("keygen");
            let blob = chain_evm::mldsa::verifier_blob(&pk.0).expect("blob");
            (Bytes::from(pk.0), Bytes::from(blob)).abi_encode_params()
        }
        Some("sign") => {
            let p = reg.resolve(&suite, Operation::Sign).expect("provider");
            let (h, _) = p
                .keygen_from_seed(&suite, SecretSeed::from_bytes(arg32(&args[2])))
                .expect("keygen");
            let input = SignatureInput {
                suite_id: suite.clone(),
                mode: "pure".into(),
                message: arg32(&args[3]).to_vec(),
                context: Vec::new(),
            };
            let mut rnd = [0u8; 32];
            // 测试工具：用消息与时间混出 rnd，保持“hedged”而非确定性
            let t = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0);
            rnd[..16].copy_from_slice(&t.to_le_bytes());
            let sig = p
                .sign(&h, &input, &SigningRandomness::from_bytes(rnd))
                .expect("sign");
            Bytes::from(sig.0).abi_encode()
        }
        Some("blob") => {
            let pk = hex::decode(args[2].trim_start_matches("0x")).expect("hex");
            Bytes::from(chain_evm::mldsa::verifier_blob(&pk).expect("blob")).abi_encode()
        }
        Some("verify") => {
            let p = reg.resolve(&suite, Operation::Verify).expect("provider");
            let pk = hex::decode(args[2].trim_start_matches("0x")).expect("hex");
            let sig = hex::decode(args[4].trim_start_matches("0x")).expect("hex");
            let input = SignatureInput {
                suite_id: suite.clone(),
                mode: "pure".into(),
                message: arg32(&args[3]).to_vec(),
                context: Vec::new(),
            };
            let ok = matches!(
                p.verify(
                    &suite,
                    &crypto_api::PublicKey(pk),
                    &input,
                    &crypto_api::Signature(sig)
                ),
                Ok(crypto_api::VerifyOutcome::Valid)
            );
            ok.abi_encode()
        }
        Some("forge-zero-t1") => {
            let mut pk = vec![0u8; chain_evm::mldsa::PUBLIC_KEY_LEN];
            pk[..32].copy_from_slice(&arg32(&args[2]));
            let blob = chain_evm::mldsa::verifier_blob_unchecked(&pk).expect("blob");
            let sig = forge_zero_t1(&pk, &arg32(&args[3]));
            (Bytes::from(pk), Bytes::from(blob), Bytes::from(sig)).abi_encode_params()
        }
        _ => {
            eprintln!(
                "usage: pq-ffi keys <seed> | sign <seed> <msg32> | blob <pk> | forge-zero-t1 <rho> <msg32>"
            );
            std::process::exit(2);
        }
    };
    print!("0x{}", hex::encode(out));
}

/// t1 = 0 时：z = 0、提示全 0，w1 = HighBits(A·0 − c·0) = 0，只需 c̃ = H(μ ‖ w1Encode(0))。
fn forge_zero_t1(pk: &[u8], msg: &[u8; 32]) -> Vec<u8> {
    use sha3::digest::{ExtendableOutput, Update, XofReader};
    let shake = |parts: &[&[u8]], n: usize| {
        let mut h = sha3::Shake256::default();
        for p in parts {
            h.update(p);
        }
        let mut out = vec![0u8; n];
        h.finalize_xof().read(&mut out);
        out
    };
    let tr = shake(&[pk], 64);
    let mu = shake(&[&tr, &[0u8, 0u8], msg], 64); // pure 模式、空上下文：M' = 0 ‖ 0 ‖ M
    let w1 = vec![0u8; 4 * 256 * 6 / 8]; // ML-DSA-44：w1 每个系数 6 位
    let c_tilde = shake(&[&mu, &w1], 32);
    // z = 0：BitPack(γ1 − z, 18 位)，每个系数都是 2^17
    let mut z = vec![0u8; 4 * 256 * 18 / 8];
    for i in 0..4 * 256 {
        let bit = i * 18 + 17;
        z[bit / 8] |= 1 << (bit % 8);
    }
    let hint = vec![0u8; 80 + 4];
    [c_tilde, z, hint].concat()
}
