//! ML-DSA-44 公钥展开：把 FIPS 204 的 1312 字节公钥转成 ZKNOX 验签合约读取的“公钥块”（ADR-006 §3）。
//!
//! 公钥块 = `abi.encode(bytes abi.encode(uint256[][][] Â), bytes tr, bytes abi.encode(uint256[][] t̂1))`：
//! - `Â = ExpandA(ρ)`（FIPS 204 算法 32，已在 NTT 域）；
//! - `tr = SHAKE256(pk, 64)`；
//! - `t̂1 = NTT(t1 · 2^13)`（算法 41，系数取 `[0, q)`）；
//! - 每个多项式的 256 个系数按 32 位一格压进 32 个 `uint256`：系数 `i` 在第 `i/8` 个字的 `(i%8)·32` 位。
//!
//! 链上不会重新核对展开是否正确，部署后必须用真实签名验活。

use alloc::vec::Vec;
use alloy_primitives::{Bytes, U256};
use alloy_sol_types::SolValue;
use sha3::digest::{ExtendableOutput, Update, XofReader};

/// ML-DSA-44 公钥长度
pub const PUBLIC_KEY_LEN: usize = 1312;
/// ML-DSA-44 签名长度
pub const SIGNATURE_LEN: usize = 2420;

const Q: u32 = 8_380_417;
const N: usize = 256;
const K: usize = 4;
const L: usize = 4;
const ZETA: u64 = 1753;

/// 公钥格式错误
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct BadPublicKey;

/// 由 1312 字节公钥生成验签合约的公钥块。
///
/// 拒绝 `t1` 全为 0 的退化公钥：这种公钥下 `w' = A·z − c·t1·2^d = A·z`，取 `z = 0`、提示全 0、
/// `c̃ = H(μ ‖ w1Encode(0))` 就是一个有效签名，任何人都能替该成员签任意消息（审计 PQ-05）。
/// 诚实生成的公钥 `t1` 全 0 的概率可以忽略。
pub fn verifier_blob(pk: &[u8]) -> Result<Vec<u8>, BadPublicKey> {
    if pk.len() != PUBLIC_KEY_LEN || is_degenerate(pk) {
        return Err(BadPublicKey);
    }
    verifier_blob_unchecked(pk)
}

/// `t1` 全为 0（任何人可伪造签名）的公钥。
pub fn is_degenerate(pk: &[u8]) -> bool {
    pk.len() == PUBLIC_KEY_LEN && pk[32..].iter().all(|b| *b == 0)
}

/// 不做退化检查的展开，只给测试复现攻击用（链上工厂本来就接受任意公钥块）。
#[doc(hidden)]
pub fn verifier_blob_unchecked(pk: &[u8]) -> Result<Vec<u8>, BadPublicKey> {
    if pk.len() != PUBLIC_KEY_LEN {
        return Err(BadPublicKey);
    }
    let rho = &pk[..32];
    let mut a_hat: Vec<Vec<Vec<U256>>> = Vec::with_capacity(K);
    for r in 0..K {
        let mut row = Vec::with_capacity(L);
        for s in 0..L {
            row.push(compact(&rej_ntt_poly(rho, s as u8, r as u8)));
        }
        a_hat.push(row);
    }
    let zetas = zetas();
    let mut t1_hat: Vec<Vec<U256>> = Vec::with_capacity(K);
    for i in 0..K {
        let bytes = &pk[32 + i * 320..32 + (i + 1) * 320];
        let mut w = [0u32; N];
        for (j, c) in w.iter_mut().enumerate() {
            let bit = j * 10;
            let v = u32::from(bytes[bit / 8]) | (u32::from(bytes[bit / 8 + 1]) << 8);
            *c = ((v >> (bit % 8)) & 0x3ff) << 13;
        }
        ntt(&mut w, &zetas);
        t1_hat.push(compact(&w));
    }
    let mut tr = [0u8; 64];
    let mut h = sha3::Shake256::default();
    h.update(pk);
    h.finalize_xof().read(&mut tr);

    let parts = (
        Bytes::from(a_hat.abi_encode()),
        Bytes::copy_from_slice(&tr),
        Bytes::from(t1_hat.abi_encode()),
    );
    Ok(parts.abi_encode_params())
}

/// FIPS 204 算法 30（RejNTTPoly），种子为 `ρ ‖ s ‖ r`。
fn rej_ntt_poly(rho: &[u8], s: u8, r: u8) -> [u32; N] {
    let mut h = sha3::Shake128::default();
    h.update(rho);
    h.update(&[s, r]);
    let mut xof = h.finalize_xof();
    let mut out = [0u32; N];
    let mut j = 0;
    let mut buf = [0u8; 3];
    while j < N {
        xof.read(&mut buf);
        let t =
            (u32::from(buf[0]) | (u32::from(buf[1]) << 8) | (u32::from(buf[2]) << 16)) & 0x7f_ffff;
        if t < Q {
            out[j] = t;
            j += 1;
        }
    }
    out
}

fn zetas() -> [u32; N] {
    let mut z = [0u32; N];
    for (m, slot) in z.iter_mut().enumerate() {
        let e = (m as u8).reverse_bits();
        *slot = pow_mod(ZETA, u64::from(e));
    }
    z
}

fn pow_mod(mut b: u64, mut e: u64) -> u32 {
    let q = u64::from(Q);
    let mut r = 1u64;
    b %= q;
    while e > 0 {
        if e & 1 == 1 {
            r = r * b % q;
        }
        b = b * b % q;
        e >>= 1;
    }
    r as u32
}

/// FIPS 204 算法 41（NTT），输出系数在 `[0, q)`。
fn ntt(w: &mut [u32; N], zetas: &[u32; N]) {
    let q = u64::from(Q);
    let mut m = 0;
    let mut len = 128;
    while len >= 1 {
        let mut start = 0;
        while start < N {
            m += 1;
            let z = u64::from(zetas[m]);
            for j in start..start + len {
                let t = z * u64::from(w[j + len]) % q;
                let a = u64::from(w[j]);
                w[j + len] = ((a + q - t) % q) as u32;
                w[j] = ((a + t) % q) as u32;
            }
            start += 2 * len;
        }
        len /= 2;
    }
}

fn compact(p: &[u32; N]) -> Vec<U256> {
    let mut words = alloc::vec![U256::ZERO; 32];
    for (i, &c) in p.iter().enumerate() {
        words[i / 8] |= U256::from(c) << ((i % 8) * 32);
    }
    words
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ntt_of_constant_one() {
        // NTT(1) = 全 1（每个求值点上的值都是 1）
        let mut w = [0u32; N];
        w[0] = 1;
        ntt(&mut w, &zetas());
        assert!(w.iter().all(|&c| c == 1));
    }

    #[test]
    fn rejects_wrong_length() {
        assert_eq!(verifier_blob(&[0u8; 10]), Err(BadPublicKey));
    }

    #[test]
    fn rejects_degenerate_zero_t1() {
        // ρ 任意、t1 全 0：任何人都能伪造签名（审计 PQ-05）
        let mut pk = [0u8; PUBLIC_KEY_LEN];
        pk[..32].copy_from_slice(&[9u8; 32]);
        assert!(is_degenerate(&pk));
        assert_eq!(verifier_blob(&pk), Err(BadPublicKey));
        assert!(verifier_blob_unchecked(&pk).is_ok());
        pk[PUBLIC_KEY_LEN - 1] = 1;
        assert!(!is_degenerate(&pk));
        assert!(verifier_blob(&pk).is_ok());
    }

    #[test]
    fn blob_fits_in_one_contract() {
        let blob = verifier_blob(&[7u8; PUBLIC_KEY_LEN]).expect("blob");
        // SSTORE2 多一个 0x00 前缀，EIP-170 上限 24576
        assert!(blob.len() < 24_576, "{}", blob.len());
    }
}
