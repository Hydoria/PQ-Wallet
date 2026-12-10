//! PSBT v0（BIP-174）与 Taproot 字段（BIP-371）：解析、构建、签名后终结与提取。
//!
//! 用途：与外部钱包（硬件钱包协调器、Sparrow、Bitcoin Core 等）交换待签交易。
//! 本模块只做格式层：字段是否属于本钱包、金额是否可信由调用方核对（签名器按派生路径
//! 重新派生脚本；扩展按 Esplora 核对输入金额）。未知字段原样保留。

use alloc::vec::Vec;

use crate::{Error, Input, Output, SEQUENCE_RBF, ScriptKind, UnsignedTx, sha256d, varint};

const MAGIC: &[u8; 5] = b"psbt\xff";
/// 解析上限（防止资源耗尽）。
const MAX_PSBT_BYTES: usize = 1 << 20;
const MAX_MAP_ENTRIES: usize = 1000;

// 全局字段
const G_UNSIGNED_TX: u8 = 0x00;
const G_VERSION: u8 = 0xfb;
// 输入字段
const I_NON_WITNESS_UTXO: u8 = 0x00;
const I_WITNESS_UTXO: u8 = 0x01;
const I_PARTIAL_SIG: u8 = 0x02;
const I_SIGHASH: u8 = 0x03;
const I_REDEEM_SCRIPT: u8 = 0x04;
const I_WITNESS_SCRIPT: u8 = 0x05;
const I_BIP32: u8 = 0x06;
const I_FINAL_SCRIPTSIG: u8 = 0x07;
const I_FINAL_WITNESS: u8 = 0x08;
const I_TAP_KEY_SIG: u8 = 0x13;
const I_TAP_SCRIPT_SIG: u8 = 0x14;
const I_TAP_LEAF_SCRIPT: u8 = 0x15;
const I_TAP_BIP32: u8 = 0x16;
const I_TAP_INTERNAL_KEY: u8 = 0x17;
const I_TAP_MERKLE_ROOT: u8 = 0x18;
// 输出字段
const O_BIP32: u8 = 0x02;
const O_TAP_INTERNAL_KEY: u8 = 0x05;
const O_TAP_BIP32: u8 = 0x07;

/// 键值对：`key` 含类型字节。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Kv {
    pub key: Vec<u8>,
    pub value: Vec<u8>,
}

/// PSBT 中的未签交易（BIP-174 要求 scriptSig 与见证为空）。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TxIn {
    /// 显示顺序
    pub txid: [u8; 32],
    pub vout: u32,
    pub sequence: u32,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PsbtTx {
    pub version: u32,
    pub inputs: Vec<TxIn>,
    pub outputs: Vec<Output>,
    pub lock_time: u32,
}

impl PsbtTx {
    fn serialize(&self) -> Vec<u8> {
        let mut out = Vec::new();
        out.extend_from_slice(&self.version.to_le_bytes());
        varint(&mut out, self.inputs.len() as u64);
        for i in &self.inputs {
            let mut t = i.txid;
            t.reverse();
            out.extend_from_slice(&t);
            out.extend_from_slice(&i.vout.to_le_bytes());
            out.push(0);
            out.extend_from_slice(&i.sequence.to_le_bytes());
        }
        varint(&mut out, self.outputs.len() as u64);
        for o in &self.outputs {
            crate::ser_output(&mut out, o);
        }
        out.extend_from_slice(&self.lock_time.to_le_bytes());
        out
    }

    /// 交易 ID（显示顺序）。
    pub fn txid(&self) -> [u8; 32] {
        let mut h = sha256d(&self.serialize());
        h.reverse();
        h
    }
}

/// 密钥来源：主密钥指纹与派生路径（硬化位用 0x8000_0000 表示）。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct KeyOrigin {
    pub fingerprint: [u8; 4],
    pub path: Vec<u32>,
}

/// 本钱包输入或找零输出的密钥信息（用于构建 PSBT）。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct OwnKey {
    pub kind: ScriptKind,
    /// 压缩公钥；P2TR 使用其 x 坐标作为内部密钥
    pub pubkey: [u8; 33],
    pub origin: KeyOrigin,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Psbt {
    pub tx: PsbtTx,
    /// 全局字段（不含未签交易，序列化时放在最前）
    pub global: Vec<Kv>,
    pub inputs: Vec<Vec<Kv>>,
    pub outputs: Vec<Vec<Kv>>,
}

// ---------------------------------------------------------------------------
// 读取
// ---------------------------------------------------------------------------

struct Reader<'a> {
    b: &'a [u8],
    p: usize,
}

impl<'a> Reader<'a> {
    fn take(&mut self, n: usize) -> Result<&'a [u8], Error> {
        let end = self.p.checked_add(n).ok_or(Error::Psbt)?;
        if end > self.b.len() {
            return Err(Error::Psbt);
        }
        let s = &self.b[self.p..end];
        self.p = end;
        Ok(s)
    }
    fn u8(&mut self) -> Result<u8, Error> {
        Ok(self.take(1)?[0])
    }
    fn u32(&mut self) -> Result<u32, Error> {
        Ok(u32::from_le_bytes(
            self.take(4)?.try_into().map_err(|_| Error::Psbt)?,
        ))
    }
    fn u64(&mut self) -> Result<u64, Error> {
        Ok(u64::from_le_bytes(
            self.take(8)?.try_into().map_err(|_| Error::Psbt)?,
        ))
    }
    /// 最短编码的 CompactSize。
    fn varint(&mut self) -> Result<u64, Error> {
        let n = match self.u8()? {
            0xfd => {
                let v =
                    u16::from_le_bytes(self.take(2)?.try_into().map_err(|_| Error::Psbt)?) as u64;
                if v < 0xfd {
                    return Err(Error::Psbt);
                }
                v
            }
            0xfe => {
                let v = self.u32()? as u64;
                if v <= 0xffff {
                    return Err(Error::Psbt);
                }
                v
            }
            0xff => {
                let v = self.u64()?;
                if v <= 0xffff_ffff {
                    return Err(Error::Psbt);
                }
                v
            }
            x => x as u64,
        };
        Ok(n)
    }
    fn bytes(&mut self) -> Result<&'a [u8], Error> {
        let n = self.varint()?;
        if n > MAX_PSBT_BYTES as u64 {
            return Err(Error::Psbt);
        }
        self.take(n as usize)
    }
    fn done(&self) -> bool {
        self.p == self.b.len()
    }
}

fn read_map(r: &mut Reader) -> Result<Vec<Kv>, Error> {
    let mut map: Vec<Kv> = Vec::new();
    loop {
        let key = r.bytes()?;
        if key.is_empty() {
            return Ok(map);
        }
        let value = r.bytes()?;
        if map.iter().any(|kv| kv.key == key) {
            return Err(Error::Psbt); // 重复键
        }
        if map.len() >= MAX_MAP_ENTRIES {
            return Err(Error::Psbt);
        }
        map.push(Kv {
            key: key.to_vec(),
            value: value.to_vec(),
        });
    }
}

fn parse_unsigned(b: &[u8]) -> Result<PsbtTx, Error> {
    let mut r = Reader { b, p: 0 };
    let version = r.u32()?;
    let n_in = r.varint()?;
    if n_in == 0 {
        return Err(Error::Psbt); // 也排除了见证标记
    }
    if n_in > crate::MAX_INPUTS as u64 {
        return Err(Error::TooManyInputs);
    }
    let mut inputs = Vec::with_capacity(n_in as usize);
    for _ in 0..n_in {
        let mut txid: [u8; 32] = r.take(32)?.try_into().map_err(|_| Error::Psbt)?;
        txid.reverse();
        let vout = r.u32()?;
        if !r.bytes()?.is_empty() {
            return Err(Error::Psbt); // 未签交易的 scriptSig 必须为空
        }
        let sequence = r.u32()?;
        inputs.push(TxIn {
            txid,
            vout,
            sequence,
        });
    }
    let n_out = r.varint()?;
    if n_out == 0 {
        return Err(Error::NoOutputs);
    }
    if n_out > crate::MAX_OUTPUTS as u64 {
        return Err(Error::TooManyOutputs);
    }
    let mut outputs = Vec::with_capacity(n_out as usize);
    for _ in 0..n_out {
        let value = r.u64()?;
        let script_pubkey = r.bytes()?.to_vec();
        outputs.push(Output {
            value,
            script_pubkey,
        });
    }
    let lock_time = r.u32()?;
    if !r.done() {
        return Err(Error::Psbt);
    }
    Ok(PsbtTx {
        version,
        inputs,
        outputs,
        lock_time,
    })
}

fn parse_path(v: &[u8]) -> Result<KeyOrigin, Error> {
    if v.len() < 4 || !(v.len() - 4).is_multiple_of(4) || v.len() > 4 + 4 * 16 {
        return Err(Error::Psbt);
    }
    let fingerprint = v[..4].try_into().map_err(|_| Error::Psbt)?;
    let path = v[4..]
        .chunks(4)
        .map(|c| u32::from_le_bytes([c[0], c[1], c[2], c[3]]))
        .collect();
    Ok(KeyOrigin { fingerprint, path })
}

fn ser_path(o: &KeyOrigin) -> Vec<u8> {
    let mut v = o.fingerprint.to_vec();
    for p in &o.path {
        v.extend_from_slice(&p.to_le_bytes());
    }
    v
}

fn ser_varbytes(out: &mut Vec<u8>, b: &[u8]) {
    varint(out, b.len() as u64);
    out.extend_from_slice(b);
}

fn kv(t: u8, keydata: &[u8], value: Vec<u8>) -> Kv {
    let mut key = alloc::vec![t];
    key.extend_from_slice(keydata);
    Kv { key, value }
}

fn witness_utxo_value(o: &Output) -> Vec<u8> {
    let mut v = Vec::new();
    crate::ser_output(&mut v, o);
    v
}

/// 解析交易（带或不带见证），返回未签部分与每个输入的见证栈。
/// 每个输入的见证栈。
type Witnesses = Vec<Vec<Vec<u8>>>;

fn parse_tx(b: &[u8], max_io: u64, segwit_only: bool) -> Result<(PsbtTx, Witnesses), Error> {
    let mut r = Reader { b, p: 0 };
    let version = r.u32()?;
    let mut segwit = false;
    let mut n_in = r.varint()?;
    if n_in == 0 {
        if r.u8()? != 1 {
            return Err(Error::Psbt);
        }
        segwit = true;
        n_in = r.varint()?;
    }
    if n_in == 0 || n_in > max_io {
        return Err(Error::Psbt);
    }
    let mut inputs = Vec::new();
    for _ in 0..n_in {
        let mut txid: [u8; 32] = r.take(32)?.try_into().map_err(|_| Error::Psbt)?;
        txid.reverse();
        let vout = r.u32()?;
        if !r.bytes()?.is_empty() && segwit_only {
            return Err(Error::Psbt); // 只处理原生隔离见证输入
        }
        let sequence = r.u32()?;
        inputs.push(TxIn {
            txid,
            vout,
            sequence,
        });
    }
    let n_out = r.varint()?;
    if n_out == 0 || n_out > max_io {
        return Err(Error::Psbt);
    }
    let mut outputs = Vec::new();
    for _ in 0..n_out {
        let value = r.u64()?;
        outputs.push(Output {
            value,
            script_pubkey: r.bytes()?.to_vec(),
        });
    }
    let mut witness = Vec::new();
    if segwit {
        for _ in 0..n_in {
            let n = r.varint()?;
            if n > 10_000 {
                return Err(Error::Psbt);
            }
            let mut stack = Vec::new();
            for _ in 0..n {
                stack.push(r.bytes()?.to_vec());
            }
            witness.push(stack);
        }
    }
    let lock_time = r.u32()?;
    if !r.done() {
        return Err(Error::Psbt);
    }
    Ok((
        PsbtTx {
            version,
            inputs,
            outputs,
            lock_time,
        },
        witness,
    ))
}

impl Psbt {
    /// 解析二进制 PSBT（v0）。拒绝 v2、重复键、未签交易非空 scriptSig、映射数量不符与尾随字节。
    pub fn parse(b: &[u8]) -> Result<Self, Error> {
        if b.len() > MAX_PSBT_BYTES || b.len() < 5 || &b[..5] != MAGIC {
            return Err(Error::Psbt);
        }
        let mut r = Reader { b, p: 5 };
        let mut global = read_map(&mut r)?;
        let pos = global
            .iter()
            .position(|kv| kv.key == [G_UNSIGNED_TX])
            .ok_or(Error::Psbt)?;
        let utx = global.remove(pos);
        if let Some(v) = global.iter().find(|kv| kv.key == [G_VERSION])
            && v.value != [0, 0, 0, 0]
        {
            return Err(Error::PsbtVersion);
        }
        let tx = parse_unsigned(&utx.value)?;
        let mut inputs = Vec::with_capacity(tx.inputs.len());
        for _ in 0..tx.inputs.len() {
            inputs.push(read_map(&mut r)?);
        }
        let mut outputs = Vec::with_capacity(tx.outputs.len());
        for _ in 0..tx.outputs.len() {
            outputs.push(read_map(&mut r)?);
        }
        if !r.done() {
            return Err(Error::Psbt);
        }
        let p = Self {
            tx,
            global,
            inputs,
            outputs,
        };
        p.validate_known_fields()?;
        Ok(p)
    }

    /// 已知字段的键长与值格式检查。
    fn validate_known_fields(&self) -> Result<(), Error> {
        for (n, m) in self.inputs.iter().enumerate() {
            for kv in m {
                let (t, kd) = (kv.key[0], &kv.key[1..]);
                let ok = match t {
                    I_WITNESS_UTXO => kd.is_empty() && self.witness_utxo(n).is_ok(),
                    I_NON_WITNESS_UTXO => {
                        kd.is_empty() && self.check_non_witness_utxo(n, &kv.value).is_ok()
                    }
                    I_BIP32 => kd.len() == 33 && parse_path(&kv.value).is_ok(),
                    I_TAP_INTERNAL_KEY => kd.is_empty() && kv.value.len() == 32,
                    I_TAP_KEY_SIG => {
                        kd.is_empty() && (kv.value.len() == 64 || kv.value.len() == 65)
                    }
                    I_TAP_BIP32 => kd.len() == 32 && tap_origin(&kv.value).is_ok(),
                    I_SIGHASH => kd.is_empty() && kv.value.len() == 4,
                    I_PARTIAL_SIG => kd.len() == 33 || kd.len() == 65,
                    _ => true,
                };
                if !ok {
                    return Err(Error::Psbt);
                }
            }
        }
        for m in &self.outputs {
            for kv in m {
                let (t, kd) = (kv.key[0], &kv.key[1..]);
                let ok = match t {
                    O_BIP32 => kd.len() == 33 && parse_path(&kv.value).is_ok(),
                    O_TAP_INTERNAL_KEY => kd.is_empty() && kv.value.len() == 32,
                    O_TAP_BIP32 => kd.len() == 32 && tap_origin(&kv.value).is_ok(),
                    _ => true,
                };
                if !ok {
                    return Err(Error::Psbt);
                }
            }
        }
        Ok(())
    }

    pub fn serialize(&self) -> Vec<u8> {
        let mut out = MAGIC.to_vec();
        let write_kv = |out: &mut Vec<u8>, kv: &Kv| {
            ser_varbytes(out, &kv.key);
            ser_varbytes(out, &kv.value);
        };
        write_kv(
            &mut out,
            &Kv {
                key: alloc::vec![G_UNSIGNED_TX],
                value: self.tx.serialize(),
            },
        );
        for kv in &self.global {
            write_kv(&mut out, kv);
        }
        out.push(0);
        for m in self.inputs.iter().chain(self.outputs.iter()) {
            for kv in m {
                write_kv(&mut out, kv);
            }
            out.push(0);
        }
        out
    }

    fn get(m: &[Kv], t: u8) -> Option<&Kv> {
        m.iter().find(|kv| kv.key == [t])
    }

    /// 输入的 witness_utxo（金额、输出脚本）。
    pub fn witness_utxo(&self, n: usize) -> Result<Output, Error> {
        let kv = Self::get(self.inputs.get(n).ok_or(Error::InputIndex)?, I_WITNESS_UTXO)
            .ok_or(Error::PsbtMissingUtxo)?;
        let mut r = Reader { b: &kv.value, p: 0 };
        let value = r.u64()?;
        let script_pubkey = r.bytes()?.to_vec();
        if !r.done() {
            return Err(Error::Psbt);
        }
        Ok(Output {
            value,
            script_pubkey,
        })
    }

    /// non_witness_utxo 必须是该输入引用的前序交易，且对应输出与 witness_utxo 一致
    /// （防止隔离见证 v0 的金额欺骗）。
    fn check_non_witness_utxo(&self, n: usize, prev: &[u8]) -> Result<(), Error> {
        let (ptx, _) = parse_tx(prev, 100_000, false)?;
        let mut h = sha256d(&strip_witness(prev)?);
        h.reverse();
        let i = &self.tx.inputs[n];
        if h != i.txid {
            return Err(Error::PsbtMismatch);
        }
        let o = ptx
            .outputs
            .get(i.vout as usize)
            .ok_or(Error::PsbtMismatch)?;
        if let Ok(w) = self.witness_utxo(n)
            && &w != o
        {
            return Err(Error::PsbtMismatch);
        }
        Ok(())
    }

    /// 输入或输出的密钥来源：(公钥字节, 来源)。P2WPKH 为 33 字节公钥，P2TR 为 32 字节内部密钥。
    pub fn input_origins(&self, n: usize) -> Vec<(Vec<u8>, KeyOrigin)> {
        origins(&self.inputs[n], I_BIP32, I_TAP_BIP32)
    }
    pub fn output_origins(&self, n: usize) -> Vec<(Vec<u8>, KeyOrigin)> {
        origins(&self.outputs[n], O_BIP32, O_TAP_BIP32)
    }

    /// 输入是否已有签名或终结数据（导入时拒绝：本钱包只处理全新的待签交易）。
    pub fn input_has_signature_data(&self, n: usize) -> bool {
        self.inputs[n].iter().any(|kv| {
            matches!(
                kv.key[0],
                I_PARTIAL_SIG
                    | I_FINAL_SCRIPTSIG
                    | I_FINAL_WITNESS
                    | I_TAP_KEY_SIG
                    | I_TAP_SCRIPT_SIG
            )
        })
    }

    /// 输入是否带脚本路径或非默认签名类型等本钱包不支持的字段。
    pub fn input_has_unsupported(&self, n: usize) -> bool {
        self.inputs[n].iter().any(|kv| match kv.key[0] {
            I_REDEEM_SCRIPT | I_WITNESS_SCRIPT | I_TAP_LEAF_SCRIPT | I_TAP_MERKLE_ROOT => true,
            I_SIGHASH => {
                let t = u32::from_le_bytes([kv.value[0], kv.value[1], kv.value[2], kv.value[3]]);
                // P2WPKH 只签 SIGHASH_ALL(1)；P2TR 只签 SIGHASH_DEFAULT(0)
                t > 1
            }
            _ => false,
        })
    }

    /// 由本钱包待签交易构建 PSBT：每个输入带 witness_utxo 与派生信息，找零输出带派生信息。
    pub fn from_unsigned(
        tx: &UnsignedTx,
        inputs: &[OwnKey],
        change: &[Option<OwnKey>],
    ) -> Result<Self, Error> {
        tx.check()?;
        if inputs.len() != tx.inputs.len() || change.len() != tx.outputs.len() {
            return Err(Error::InputIndex);
        }
        let ptx = PsbtTx {
            version: crate::VERSION,
            inputs: tx
                .inputs
                .iter()
                .map(|i| TxIn {
                    txid: i.txid,
                    vout: i.vout,
                    sequence: SEQUENCE_RBF,
                })
                .collect(),
            outputs: tx.outputs.clone(),
            lock_time: tx.lock_time,
        };
        let mut pin = Vec::with_capacity(tx.inputs.len());
        for (i, k) in tx.inputs.iter().zip(inputs) {
            let mut m = alloc::vec![Kv {
                key: alloc::vec![I_WITNESS_UTXO],
                value: witness_utxo_value(&Output {
                    value: i.value,
                    script_pubkey: i.script_pubkey.clone()
                })
            }];
            m.extend(key_fields(k, I_BIP32, I_TAP_BIP32, I_TAP_INTERNAL_KEY));
            pin.push(m);
        }
        let pout = change
            .iter()
            .map(|c| {
                c.as_ref()
                    .map(|k| key_fields(k, O_BIP32, O_TAP_BIP32, O_TAP_INTERNAL_KEY))
                    .unwrap_or_default()
            })
            .collect();
        Ok(Self {
            tx: ptx,
            global: Vec::new(),
            inputs: pin,
            outputs: pout,
        })
    }

    /// 转为本钱包的待签交易结构（版本 2、序列号 0xfffffffd；其他取值拒绝）。
    /// `own` 为每个输入的 (类型, change, index)，由调用方按派生路径解析。
    pub fn to_unsigned(&self, own: &[(ScriptKind, u32, u32)]) -> Result<UnsignedTx, Error> {
        if self.tx.version != crate::VERSION
            || self.tx.inputs.iter().any(|i| i.sequence != SEQUENCE_RBF)
        {
            return Err(Error::PsbtUnsupported);
        }
        if own.len() != self.tx.inputs.len() {
            return Err(Error::InputIndex);
        }
        let mut inputs = Vec::with_capacity(own.len());
        for (n, (i, &(kind, change, index))) in self.tx.inputs.iter().zip(own).enumerate() {
            let u = self.witness_utxo(n)?;
            inputs.push(Input {
                txid: i.txid,
                vout: i.vout,
                value: u.value,
                kind,
                change,
                index,
                script_pubkey: u.script_pubkey,
            });
        }
        let tx = UnsignedTx {
            inputs,
            outputs: self.tx.outputs.clone(),
            lock_time: self.tx.lock_time,
        };
        tx.check()?;
        Ok(tx)
    }

    /// 用签好的完整交易终结 PSBT：核对未签部分一致后写入 final_scriptwitness，
    /// 并按 BIP-174 清除终结后不再需要的字段（保留 UTXO 与未知字段）。
    pub fn finalize_with(&mut self, signed_raw: &[u8]) -> Result<(), Error> {
        let (tx, witness) = parse_tx(
            signed_raw,
            crate::MAX_OUTPUTS.max(crate::MAX_INPUTS) as u64,
            true,
        )?;
        if tx != self.tx || witness.len() != self.inputs.len() {
            return Err(Error::PsbtMismatch);
        }
        for (m, stack) in self.inputs.iter_mut().zip(witness) {
            if stack.is_empty() {
                return Err(Error::PsbtMismatch);
            }
            m.retain(|kv| {
                !matches!(
                    kv.key[0],
                    I_PARTIAL_SIG
                        | I_SIGHASH
                        | I_REDEEM_SCRIPT
                        | I_WITNESS_SCRIPT
                        | I_BIP32
                        | I_FINAL_SCRIPTSIG
                        | I_FINAL_WITNESS
                        | I_TAP_KEY_SIG
                        | I_TAP_SCRIPT_SIG
                        | I_TAP_LEAF_SCRIPT
                        | I_TAP_BIP32
                        | I_TAP_INTERNAL_KEY
                        | I_TAP_MERKLE_ROOT
                )
            });
            let mut w = Vec::new();
            varint(&mut w, stack.len() as u64);
            for item in &stack {
                ser_varbytes(&mut w, item);
            }
            m.push(Kv {
                key: alloc::vec![I_FINAL_WITNESS],
                value: w,
            });
        }
        Ok(())
    }

    /// 从已终结的 PSBT 提取可广播的交易。
    pub fn extract(&self) -> Result<Vec<u8>, Error> {
        let mut out = Vec::new();
        out.extend_from_slice(&self.tx.version.to_le_bytes());
        out.extend_from_slice(&[0x00, 0x01]);
        let unsigned = self.tx.serialize();
        // 输入与输出部分直接取自未签交易序列化（去掉版本与锁定时间）
        out.extend_from_slice(&unsigned[4..unsigned.len() - 4]);
        for m in &self.inputs {
            let w = Self::get(m, I_FINAL_WITNESS).ok_or(Error::PsbtNotFinal)?;
            out.extend_from_slice(&w.value);
        }
        out.extend_from_slice(&self.tx.lock_time.to_le_bytes());
        Ok(out)
    }
}

/// 去掉见证，得到计算 txid 用的序列化（前序交易可能带见证）。
fn strip_witness(b: &[u8]) -> Result<Vec<u8>, Error> {
    if b.len() > 6 && b[4] == 0 && b[5] == 1 {
        let (tx, wit) = parse_tx(b, 100_000, false)?;
        let _ = wit;
        // 重新序列化无见证形式：需要保留原 scriptSig，因此按原字节切片重建
        let mut r = Reader { b, p: 6 };
        let mut out = b[..4].to_vec();
        let start = r.p;
        let n_in = r.varint()?;
        for _ in 0..n_in {
            r.take(36)?;
            r.bytes()?;
            r.take(4)?;
        }
        let n_out = r.varint()?;
        for _ in 0..n_out {
            r.take(8)?;
            r.bytes()?;
        }
        out.extend_from_slice(&b[start..r.p]);
        out.extend_from_slice(&tx.lock_time.to_le_bytes());
        Ok(out)
    } else {
        Ok(b.to_vec())
    }
}

fn tap_origin(v: &[u8]) -> Result<(usize, KeyOrigin), Error> {
    let mut r = Reader { b: v, p: 0 };
    let n = r.varint()?;
    if n > 1000 {
        return Err(Error::Psbt);
    }
    r.take(32 * n as usize)?;
    Ok((n as usize, parse_path(&v[r.p..])?))
}

fn origins(m: &[Kv], t_ecdsa: u8, t_tap: u8) -> Vec<(Vec<u8>, KeyOrigin)> {
    let mut out = Vec::new();
    for kv in m {
        if kv.key[0] == t_ecdsa {
            if let Ok(o) = parse_path(&kv.value) {
                out.push((kv.key[1..].to_vec(), o));
            }
        } else if kv.key[0] == t_tap {
            // 只接受 key-path（叶哈希列表为空）
            if let Ok((0, o)) = tap_origin(&kv.value) {
                out.push((kv.key[1..].to_vec(), o));
            }
        }
    }
    out
}

fn key_fields(k: &OwnKey, t_ecdsa: u8, t_tap: u8, t_internal: u8) -> Vec<Kv> {
    match k.kind {
        ScriptKind::P2wpkh => alloc::vec![kv(t_ecdsa, &k.pubkey, ser_path(&k.origin))],
        ScriptKind::P2tr => {
            let x = &k.pubkey[1..];
            let mut v = alloc::vec![0u8]; // 叶哈希数量 0（key-path）
            v.extend_from_slice(&ser_path(&k.origin));
            alloc::vec![
                kv(t_tap, x, v),
                Kv {
                    key: alloc::vec![t_internal],
                    value: x.to_vec()
                }
            ]
        }
    }
}
