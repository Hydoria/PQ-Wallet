//! Bitcoin 链适配（架构 §7.4、ADR-009）：
//! - 地址：BIP-84 P2WPKH（默认，花费前不暴露公钥）与 BIP-86 P2TR（key-path，链上暴露公钥，界面需标注）；
//! - 交易：版本 2、可替换（RBF）、只花费本钱包的 P2WPKH / P2TR 输入；
//! - 签名哈希：BIP-143（SIGHASH_ALL）与 BIP-341 key-path（SIGHASH_DEFAULT）；
//! - 收款地址支持 P2PKH、P2SH、P2WPKH、P2WSH、P2TR，按网络校验。
//!
//! 确认窗口显示的内容由 [`describe`] 从待签结构计算（收款地址、找零、手续费），不取调用方描述（TM-26）。
#![no_std]
extern crate alloc;

use alloc::string::String;
use alloc::vec::Vec;
use bech32::{Fe32, Hrp, segwit};
use k256::elliptic_curve::PrimeField;
use k256::elliptic_curve::point::AffineCoordinates;
use k256::elliptic_curve::sec1::ToSec1Point;
use k256::{ProjectivePoint, Scalar};
use ripemd::Ripemd160;
use sha2::{Digest, Sha256};

pub mod plan;
pub mod psbt;

/// 单笔交易的输入与输出数量上限（防止资源耗尽；普通钱包转账远低于此）。
pub const MAX_INPUTS: usize = 200;
pub const MAX_OUTPUTS: usize = 20;
/// 总量上限 2100 万 BTC（聪）。
pub const MAX_MONEY: u64 = 21_000_000 * 100_000_000;
/// 低于此值的输出视为粉尘（P2WPKH 粉尘阈值 294 聪；统一采用保守的 546）。
pub const DUST: u64 = 546;
/// 可替换（BIP-125）且启用相对锁定之外的默认序号。
pub const SEQUENCE_RBF: u32 = 0xffff_fffd;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Network {
    Bitcoin,
    Testnet,
    Signet,
    Regtest,
}

impl Network {
    pub fn parse(s: &str) -> Result<Self, Error> {
        Ok(match s {
            "bitcoin" => Self::Bitcoin,
            "testnet" => Self::Testnet,
            "signet" => Self::Signet,
            "regtest" => Self::Regtest,
            _ => return Err(Error::Network),
        })
    }
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Bitcoin => "bitcoin",
            Self::Testnet => "testnet",
            Self::Signet => "signet",
            Self::Regtest => "regtest",
        }
    }
    /// BIP-44 coin type：主网 0，其余 1。
    pub fn coin_type(self) -> u32 {
        if self == Self::Bitcoin { 0 } else { 1 }
    }
    fn hrp(self) -> Hrp {
        match self {
            Self::Bitcoin => bech32::hrp::BC,
            Self::Testnet | Self::Signet => bech32::hrp::TB,
            Self::Regtest => bech32::hrp::BCRT,
        }
    }
    fn base58_versions(self) -> (u8, u8) {
        if self == Self::Bitcoin {
            (0x00, 0x05)
        } else {
            (0x6f, 0xc4)
        }
    }
}

/// 本钱包的输出类型。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ScriptKind {
    P2wpkh,
    P2tr,
}

impl ScriptKind {
    pub fn parse(s: &str) -> Result<Self, Error> {
        match s {
            "p2wpkh" => Ok(Self::P2wpkh),
            "p2tr" => Ok(Self::P2tr),
            _ => Err(Error::ScriptKind),
        }
    }
    pub fn as_str(self) -> &'static str {
        match self {
            Self::P2wpkh => "p2wpkh",
            Self::P2tr => "p2tr",
        }
    }
    /// BIP-84 / BIP-86 用途号。
    pub fn purpose(self) -> u32 {
        match self {
            Self::P2wpkh => 84,
            Self::P2tr => 86,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    Network,
    ScriptKind,
    Address,
    AddressNetwork,
    Key,
    Tweak,
    TooManyInputs,
    TooManyOutputs,
    NoInputs,
    NoOutputs,
    Amount,
    Dust,
    FeeNegative,
    InputIndex,
    Signing,
    SelfCheck,
    /// PSBT 格式错误
    Psbt,
    /// 不支持的 PSBT 版本（只支持 v0）
    PsbtVersion,
    /// 输入缺少 witness_utxo
    PsbtMissingUtxo,
    /// 交易版本、序列号或脚本类型不受支持
    PsbtUnsupported,
    /// 签名交易与 PSBT 不一致
    PsbtMismatch,
    /// 输入尚未终结
    PsbtNotFinal,
}

// ---------------------------------------------------------------------------
// 哈希
// ---------------------------------------------------------------------------

pub fn sha256(b: &[u8]) -> [u8; 32] {
    Sha256::digest(b).into()
}

pub fn sha256d(b: &[u8]) -> [u8; 32] {
    sha256(&sha256(b))
}

pub fn hash160(b: &[u8]) -> [u8; 20] {
    Ripemd160::digest(sha256(b)).into()
}

/// BIP-340 标签哈希。
pub fn tagged_hash(tag: &str, parts: &[&[u8]]) -> [u8; 32] {
    let t = sha256(tag.as_bytes());
    let mut h = Sha256::new();
    h.update(t);
    h.update(t);
    for p in parts {
        h.update(p);
    }
    h.finalize().into()
}

// ---------------------------------------------------------------------------
// 脚本与地址
// ---------------------------------------------------------------------------

/// 压缩公钥（33 字节）。
pub fn compressed_pubkey(key: &k256::SecretKey) -> [u8; 33] {
    let mut out = [0u8; 33];
    out.copy_from_slice(key.public_key().to_sec1_point(true).as_bytes());
    out
}

pub fn p2wpkh_script(pubkey33: &[u8; 33]) -> Vec<u8> {
    let mut s = Vec::with_capacity(22);
    s.extend_from_slice(&[0x00, 0x14]);
    s.extend_from_slice(&hash160(pubkey33));
    s
}

pub fn p2tr_script(output_key: &[u8; 32]) -> Vec<u8> {
    let mut s = Vec::with_capacity(34);
    s.extend_from_slice(&[0x51, 0x20]);
    s.extend_from_slice(output_key);
    s
}

/// BIP-86：无脚本路径的 Taproot 输出公钥 Q = P + H_TapTweak(P)·G（x-only）。返回 (Q.x, Q.y 是否为奇数)。
pub fn taproot_tweak(internal_xonly: &[u8; 32]) -> Result<([u8; 32], bool, Scalar), Error> {
    let p =
        k256::schnorr::VerifyingKey::from_bytes(internal_xonly.into()).map_err(|_| Error::Key)?;
    let t = tagged_hash("TapTweak", &[internal_xonly]);
    let t = Option::<Scalar>::from(Scalar::from_repr(t.into())).ok_or(Error::Tweak)?;
    let q = (ProjectivePoint::from(*p.as_affine()) + ProjectivePoint::GENERATOR * t).to_affine();
    let x: [u8; 32] = q.x().into();
    Ok((x, bool::from(q.y_is_odd()), t))
}

/// 由 33 字节压缩公钥得到本钱包某类型的输出脚本（P2TR 以其 x 坐标为 BIP-86 内部公钥）。
pub fn script_for_pubkey(kind: ScriptKind, pk: &[u8; 33]) -> Result<Vec<u8>, Error> {
    match kind {
        ScriptKind::P2wpkh => Ok(p2wpkh_script(pk)),
        ScriptKind::P2tr => {
            let mut x = [0u8; 32];
            x.copy_from_slice(&pk[1..]);
            let (q, _, _) = taproot_tweak(&x)?;
            Ok(p2tr_script(&q))
        }
    }
}

/// 由 secp256k1 私钥得到本钱包某类型的输出脚本。
pub fn script_for_key(kind: ScriptKind, key: &k256::SecretKey) -> Result<Vec<u8>, Error> {
    match kind {
        ScriptKind::P2wpkh => {
            let pk: [u8; 33] = key
                .public_key()
                .to_sec1_point(true)
                .as_bytes()
                .try_into()
                .map_err(|_| Error::Key)?;
            Ok(p2wpkh_script(&pk))
        }
        ScriptKind::P2tr => {
            let sk =
                k256::schnorr::SigningKey::from_bytes(&key.to_bytes()).map_err(|_| Error::Key)?;
            let x: [u8; 32] = sk.verifying_key().to_bytes().into();
            let (q, _, _) = taproot_tweak(&x)?;
            Ok(p2tr_script(&q))
        }
    }
}

/// 输出脚本 → 地址（只支持本模块能生成的标准类型）。
pub fn address_from_script(script: &[u8], network: Network) -> Result<String, Error> {
    let hrp = network.hrp();
    match script {
        [0x00, 0x14, h @ ..] if h.len() == 20 => {
            segwit::encode_v0(hrp, h).map_err(|_| Error::Address)
        }
        [0x00, 0x20, h @ ..] if h.len() == 32 => {
            segwit::encode_v0(hrp, h).map_err(|_| Error::Address)
        }
        [0x51, 0x20, k @ ..] if k.len() == 32 => {
            segwit::encode_v1(hrp, k).map_err(|_| Error::Address)
        }
        [0x76, 0xa9, 0x14, h @ .., 0x88, 0xac] if h.len() == 20 => {
            Ok(base58check(network.base58_versions().0, h))
        }
        [0xa9, 0x14, h @ .., 0x87] if h.len() == 20 => {
            Ok(base58check(network.base58_versions().1, h))
        }
        _ => Err(Error::Address),
    }
}

/// 地址 → 输出脚本，并校验网络。拒绝未定义的见证版本与长度（避免发送到无法花费的输出）。
pub fn script_from_address(addr: &str, network: Network) -> Result<Vec<u8>, Error> {
    if addr.len() > 90 || addr.trim() != addr {
        return Err(Error::Address);
    }
    let lower = addr.to_ascii_lowercase();
    if lower.starts_with("bc1") || lower.starts_with("tb1") || lower.starts_with("bcrt1") {
        let (hrp, ver, prog) = segwit::decode(addr).map_err(|_| Error::Address)?;
        if hrp != network.hrp() {
            return Err(Error::AddressNetwork);
        }
        let mut s = Vec::with_capacity(prog.len() + 2);
        if ver == Fe32::Q && (prog.len() == 20 || prog.len() == 32) {
            s.push(0x00);
        } else if ver == Fe32::P && prog.len() == 32 {
            s.push(0x51);
        } else {
            return Err(Error::Address);
        }
        s.push(prog.len() as u8);
        s.extend_from_slice(&prog);
        return Ok(s);
    }
    let raw = base58_decode(addr).ok_or(Error::Address)?;
    if raw.len() != 25 {
        return Err(Error::Address);
    }
    let (body, check) = raw.split_at(21);
    if sha256d(body)[..4] != *check {
        return Err(Error::Address);
    }
    let (p2pkh, p2sh) = network.base58_versions();
    let h = &body[1..];
    let mut s = Vec::with_capacity(25);
    if body[0] == p2pkh {
        s.extend_from_slice(&[0x76, 0xa9, 0x14]);
        s.extend_from_slice(h);
        s.extend_from_slice(&[0x88, 0xac]);
    } else if body[0] == p2sh {
        s.extend_from_slice(&[0xa9, 0x14]);
        s.extend_from_slice(h);
        s.push(0x87);
    } else if [0x00, 0x05, 0x6f, 0xc4].contains(&body[0]) {
        return Err(Error::AddressNetwork);
    } else {
        return Err(Error::Address);
    }
    Ok(s)
}

const B58: &[u8; 58] = b"123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

fn base58check(version: u8, payload: &[u8]) -> String {
    let mut data = Vec::with_capacity(25);
    data.push(version);
    data.extend_from_slice(payload);
    let c = sha256d(&data);
    data.extend_from_slice(&c[..4]);
    let zeros = data.iter().take_while(|&&b| b == 0).count();
    let mut digits: Vec<u8> = Vec::new();
    for &b in &data {
        let mut carry = b as u32;
        for d in digits.iter_mut() {
            carry += (*d as u32) << 8;
            *d = (carry % 58) as u8;
            carry /= 58;
        }
        while carry > 0 {
            digits.push((carry % 58) as u8);
            carry /= 58;
        }
    }
    let mut s = String::new();
    for _ in 0..zeros {
        s.push('1');
    }
    for d in digits.iter().rev() {
        s.push(B58[*d as usize] as char);
    }
    s
}

fn base58_decode(s: &str) -> Option<Vec<u8>> {
    if s.is_empty() || s.len() > 60 {
        return None;
    }
    let mut bytes: Vec<u8> = Vec::new();
    for c in s.bytes() {
        let mut carry = B58.iter().position(|&x| x == c)? as u32;
        for b in bytes.iter_mut() {
            carry += (*b as u32) * 58;
            *b = (carry & 0xff) as u8;
            carry >>= 8;
        }
        while carry > 0 {
            bytes.push((carry & 0xff) as u8);
            carry >>= 8;
        }
    }
    let zeros = s.bytes().take_while(|&c| c == b'1').count();
    let mut out = alloc::vec![0u8; zeros];
    out.extend(bytes.iter().rev());
    Some(out)
}

// ---------------------------------------------------------------------------
// 交易
// ---------------------------------------------------------------------------

/// 本钱包的一个输入（UTXO）。`txid` 为显示顺序（区块浏览器中的十六进制顺序）。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Input {
    pub txid: [u8; 32],
    pub vout: u32,
    pub value: u64,
    pub kind: ScriptKind,
    pub change: u32,
    pub index: u32,
    /// 由本钱包密钥派生的输出脚本（签名时重新派生核对）。
    pub script_pubkey: Vec<u8>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Output {
    pub value: u64,
    pub script_pubkey: Vec<u8>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct UnsignedTx {
    pub inputs: Vec<Input>,
    pub outputs: Vec<Output>,
    pub lock_time: u32,
}

pub(crate) const VERSION: u32 = 2;

pub(crate) fn varint(out: &mut Vec<u8>, n: u64) {
    match n {
        0..=0xfc => out.push(n as u8),
        0xfd..=0xffff => {
            out.push(0xfd);
            out.extend_from_slice(&(n as u16).to_le_bytes());
        }
        0x1_0000..=0xffff_ffff => {
            out.push(0xfe);
            out.extend_from_slice(&(n as u32).to_le_bytes());
        }
        _ => {
            out.push(0xff);
            out.extend_from_slice(&n.to_le_bytes());
        }
    }
}

fn outpoint(out: &mut Vec<u8>, i: &Input) {
    let mut t = i.txid;
    t.reverse(); // 显示顺序 → 内部顺序
    out.extend_from_slice(&t);
    out.extend_from_slice(&i.vout.to_le_bytes());
}

pub(crate) fn ser_output(out: &mut Vec<u8>, o: &Output) {
    out.extend_from_slice(&o.value.to_le_bytes());
    varint(out, o.script_pubkey.len() as u64);
    out.extend_from_slice(&o.script_pubkey);
}

impl UnsignedTx {
    /// 结构检查：数量、金额范围、粉尘、手续费非负。返回手续费（聪）。
    pub fn check(&self) -> Result<u64, Error> {
        if self.inputs.is_empty() {
            return Err(Error::NoInputs);
        }
        if self.outputs.is_empty() {
            return Err(Error::NoOutputs);
        }
        if self.inputs.len() > MAX_INPUTS {
            return Err(Error::TooManyInputs);
        }
        if self.outputs.len() > MAX_OUTPUTS {
            return Err(Error::TooManyOutputs);
        }
        let mut sum_in: u64 = 0;
        for i in &self.inputs {
            if i.value == 0 || i.value > MAX_MONEY {
                return Err(Error::Amount);
            }
            sum_in = sum_in.checked_add(i.value).ok_or(Error::Amount)?;
        }
        let mut sum_out: u64 = 0;
        for o in &self.outputs {
            if o.value > MAX_MONEY {
                return Err(Error::Amount);
            }
            if o.value < DUST {
                return Err(Error::Dust);
            }
            sum_out = sum_out.checked_add(o.value).ok_or(Error::Amount)?;
        }
        if sum_in > MAX_MONEY || sum_out > MAX_MONEY {
            return Err(Error::Amount);
        }
        sum_in.checked_sub(sum_out).ok_or(Error::FeeNegative)
    }

    /// 无见证序列化（用于 txid）。
    pub fn serialize_legacy(&self) -> Vec<u8> {
        self.serialize(None)
    }

    pub fn serialize(&self, witness: Option<&[Vec<Vec<u8>>]>) -> Vec<u8> {
        let mut out = Vec::new();
        out.extend_from_slice(&VERSION.to_le_bytes());
        if witness.is_some() {
            out.extend_from_slice(&[0x00, 0x01]);
        }
        varint(&mut out, self.inputs.len() as u64);
        for i in &self.inputs {
            outpoint(&mut out, i);
            out.push(0); // 空 scriptSig
            out.extend_from_slice(&SEQUENCE_RBF.to_le_bytes());
        }
        varint(&mut out, self.outputs.len() as u64);
        for o in &self.outputs {
            ser_output(&mut out, o);
        }
        if let Some(w) = witness {
            for stack in w {
                varint(&mut out, stack.len() as u64);
                for item in stack {
                    varint(&mut out, item.len() as u64);
                    out.extend_from_slice(item);
                }
            }
        }
        out.extend_from_slice(&self.lock_time.to_le_bytes());
        out
    }

    /// 交易 ID（显示顺序）。
    pub fn txid(&self) -> [u8; 32] {
        let mut h = sha256d(&self.serialize_legacy());
        h.reverse();
        h
    }

    fn hash_prevouts(&self) -> [u8; 32] {
        let mut b = Vec::new();
        for i in &self.inputs {
            outpoint(&mut b, i);
        }
        sha256(&b)
    }
    fn hash_sequences(&self) -> [u8; 32] {
        let mut b = Vec::new();
        for _ in &self.inputs {
            b.extend_from_slice(&SEQUENCE_RBF.to_le_bytes());
        }
        sha256(&b)
    }
    fn hash_outputs(&self) -> [u8; 32] {
        let mut b = Vec::new();
        for o in &self.outputs {
            ser_output(&mut b, o);
        }
        sha256(&b)
    }

    /// BIP-143 签名哈希（P2WPKH，SIGHASH_ALL）。
    pub fn sighash_p2wpkh(&self, index: usize, pubkey_hash: &[u8; 20]) -> Result<[u8; 32], Error> {
        let i = self.inputs.get(index).ok_or(Error::InputIndex)?;
        let mut b = Vec::with_capacity(200);
        b.extend_from_slice(&VERSION.to_le_bytes());
        b.extend_from_slice(&sha256(&self.hash_prevouts()));
        b.extend_from_slice(&sha256(&self.hash_sequences()));
        outpoint(&mut b, i);
        // scriptCode：OP_DUP OP_HASH160 <20> OP_EQUALVERIFY OP_CHECKSIG
        b.extend_from_slice(&[0x19, 0x76, 0xa9, 0x14]);
        b.extend_from_slice(pubkey_hash);
        b.extend_from_slice(&[0x88, 0xac]);
        b.extend_from_slice(&i.value.to_le_bytes());
        b.extend_from_slice(&SEQUENCE_RBF.to_le_bytes());
        b.extend_from_slice(&sha256(&self.hash_outputs()));
        b.extend_from_slice(&self.lock_time.to_le_bytes());
        b.extend_from_slice(&1u32.to_le_bytes()); // SIGHASH_ALL
        Ok(sha256d(&b))
    }

    /// BIP-341 key-path 签名哈希（SIGHASH_DEFAULT，无 annex）。
    pub fn sighash_taproot(&self, index: usize) -> Result<[u8; 32], Error> {
        if index >= self.inputs.len() {
            return Err(Error::InputIndex);
        }
        let mut amounts = Vec::new();
        let mut scripts = Vec::new();
        for i in &self.inputs {
            amounts.extend_from_slice(&i.value.to_le_bytes());
            varint(&mut scripts, i.script_pubkey.len() as u64);
            scripts.extend_from_slice(&i.script_pubkey);
        }
        let mut m = Vec::with_capacity(200);
        m.push(0x00); // epoch
        m.push(0x00); // hash_type = SIGHASH_DEFAULT
        m.extend_from_slice(&VERSION.to_le_bytes());
        m.extend_from_slice(&self.lock_time.to_le_bytes());
        m.extend_from_slice(&self.hash_prevouts());
        m.extend_from_slice(&sha256(&amounts));
        m.extend_from_slice(&sha256(&scripts));
        m.extend_from_slice(&self.hash_sequences());
        m.extend_from_slice(&self.hash_outputs());
        m.push(0x00); // spend_type：key path，无 annex
        m.extend_from_slice(&(index as u32).to_le_bytes());
        Ok(tagged_hash("TapSighash", &[&m]))
    }

    /// 签名并返回带见证的原始交易。`key_for` 按 (类型, change, index) 返回私钥；
    /// 每个输入的脚本都由私钥重新派生并与输入记录比较，不一致即拒绝。
    pub fn sign(
        &self,
        key_for: &dyn Fn(ScriptKind, u32, u32) -> Result<k256::SecretKey, Error>,
        aux_rand: &[u8; 32],
    ) -> Result<Vec<u8>, Error> {
        self.check()?;
        let mut witness = Vec::with_capacity(self.inputs.len());
        for (n, i) in self.inputs.iter().enumerate() {
            let key = key_for(i.kind, i.change, i.index)?;
            if script_for_key(i.kind, &key)? != i.script_pubkey {
                return Err(Error::SelfCheck);
            }
            match i.kind {
                ScriptKind::P2wpkh => {
                    let pk: [u8; 33] = key
                        .public_key()
                        .to_sec1_point(true)
                        .as_bytes()
                        .try_into()
                        .map_err(|_| Error::Key)?;
                    let h = self.sighash_p2wpkh(n, &hash160(&pk))?;
                    let sk = k256::ecdsa::SigningKey::from(&key);
                    let sig: k256::ecdsa::Signature =
                        sk.sign_prehash(&h).map_err(|_| Error::Signing)?;
                    let sig = sig.normalize_s();
                    let vk = k256::ecdsa::VerifyingKey::from(&sk);
                    vk.verify_prehash(&h, &sig).map_err(|_| Error::SelfCheck)?;
                    let mut der = sig.to_der().as_bytes().to_vec();
                    der.push(0x01);
                    witness.push(alloc::vec![der, pk.to_vec()]);
                }
                ScriptKind::P2tr => {
                    let sk = k256::schnorr::SigningKey::from_bytes(&key.to_bytes())
                        .map_err(|_| Error::Key)?;
                    let x: [u8; 32] = sk.verifying_key().to_bytes().into();
                    let (q, _, t) = taproot_tweak(&x)?;
                    // from_bytes 已把私钥调整为偶数 y 对应的形式
                    let d = *sk.as_nonzero_scalar().as_ref() + t;
                    let tweaked = k256::schnorr::SigningKey::from_bytes(&d.to_repr())
                        .map_err(|_| Error::Tweak)?;
                    let out_key: [u8; 32] = tweaked.verifying_key().to_bytes().into();
                    if out_key != q {
                        return Err(Error::SelfCheck);
                    }
                    let h = self.sighash_taproot(n)?;
                    let sig = tweaked.sign_raw(&h, aux_rand).map_err(|_| Error::Signing)?;
                    tweaked
                        .verifying_key()
                        .verify_raw(&h, &sig)
                        .map_err(|_| Error::SelfCheck)?;
                    witness.push(alloc::vec![sig.to_bytes().to_vec()]);
                }
            }
        }
        Ok(self.serialize(Some(&witness)))
    }
}

use k256::ecdsa::signature::hazmat::{PrehashSigner, PrehashVerifier};

/// 估算虚拟大小（vbyte），用于手续费计算；与签名后的实际大小误差不超过每个 ECDSA 输入 1 vbyte。
pub fn estimate_vsize(input_kinds: &[ScriptKind], output_script_lens: &[usize]) -> u64 {
    // 权重单位：基础字节 ×4，见证字节 ×1
    let mut base = 4 + 4; // version + locktime
    base += varint_len(input_kinds.len()) + varint_len(output_script_lens.len());
    let mut wit = 2; // marker + flag
    for k in input_kinds {
        base += 32 + 4 + 1 + 4;
        wit += match k {
            ScriptKind::P2wpkh => 1 + 1 + 72 + 1 + 33,
            ScriptKind::P2tr => 1 + 1 + 64,
        };
    }
    for l in output_script_lens {
        base += 8 + varint_len(*l) + l;
    }
    let weight = (base * 4 + wit) as u64;
    weight.div_ceil(4)
}

fn varint_len(n: usize) -> usize {
    match n {
        0..=0xfc => 1,
        0xfd..=0xffff => 3,
        _ => 5,
    }
}

/// 交易的显示信息：每个输出的地址、是否找零、手续费。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Described {
    pub outputs: Vec<(String, u64)>,
    pub fee: u64,
    pub vsize: u64,
    pub txid: [u8; 32],
}

pub fn describe(tx: &UnsignedTx, network: Network) -> Result<Described, Error> {
    let fee = tx.check()?;
    let mut outputs = Vec::new();
    for o in &tx.outputs {
        outputs.push((address_from_script(&o.script_pubkey, network)?, o.value));
    }
    let kinds: Vec<ScriptKind> = tx.inputs.iter().map(|i| i.kind).collect();
    let lens: Vec<usize> = tx.outputs.iter().map(|o| o.script_pubkey.len()).collect();
    Ok(Described {
        outputs,
        fee,
        vsize: estimate_vsize(&kinds, &lens),
        txid: tx.txid(),
    })
}
