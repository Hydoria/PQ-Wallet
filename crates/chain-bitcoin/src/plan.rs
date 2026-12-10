//! Bitcoin 待签计划、PSBT 导入导出与签名适配器（[`chain_api::SigningAdapter`]）。
//!
//! 适配器按公钥（由签名器经注册表派生）核对输入与找零确属本钱包，给出每个输入的签名请求：
//! P2WPKH 用 `sig/secp256k1/ecdsa-prehash/rsv-lows/v1`（BIP-143 签名哈希），
//! P2TR 用 `sig/secp256k1/schnorr-bip341-keypath/raw/v1`（BIP-341 签名哈希，SIGHASH_DEFAULT）。
use crate::psbt::{KeyOrigin, OwnKey, Psbt};
use crate::{Error, Input, Network, Output, ScriptKind, UnsignedTx};
use alloc::{collections::BTreeMap, string::String, vec::Vec};
use chain_api::{
    ChainError, HARDENED, KeyRef, Prepared, PublicKeys, SignRequest, SignedPart, SigningAdapter,
    SigningPlan, suite, suites,
};
use wallet_encoding::{Value, digest};

pub const BTC_PLAN_OBJECT_TYPE: &str = "BtcPlan";
pub const BTC_PLAN_SCHEMA_VERSION: &str = "0.1.0";

/// Bitcoin 网络在批准记录中的链代码（与 EVM 链 ID 不重叠；批准仍以计划摘要为准）。
pub fn btc_chain_code(n: Network) -> u64 {
    match n {
        Network::Bitcoin => 8_000_000_001,
        Network::Testnet => 8_000_000_002,
        Network::Signet => 8_000_000_003,
        Network::Regtest => 8_000_000_004,
    }
}

/// 本钱包密钥路径：`m/{purpose}'/{coin}'/{account}'/{change}/{index}`。
pub fn key_ref(
    network: Network,
    kind: ScriptKind,
    account: u32,
    change: u32,
    index: u32,
) -> KeyRef {
    KeyRef::bip44(kind.purpose(), network.coin_type(), account, change, index)
}

/// 查询压缩公钥（33 字节）。
pub fn pubkey33(keys: &dyn PublicKeys, key: &KeyRef) -> Result<[u8; 33], ChainError> {
    let pk = keys.public_key(key, &suite(suites::SECP256K1_ECDSA)?)?;
    pk.0.as_slice().try_into().map_err(|_| ChainError::Key)
}

/// Bitcoin 计划中的一个输入（本钱包 UTXO）。`value` 来自索引服务，被 BIP-143/341 签名哈希承诺：
/// 金额不实会导致签名无效，而不会多付手续费。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct BtcInputRef {
    pub txid: [u8; 32],
    pub vout: u32,
    pub value: u64,
    pub kind: ScriptKind,
    pub change: u32,
    pub index: u32,
}

/// Bitcoin 计划中的一个输出。`change` 为找零地址的派生位置（类型、索引），适配器核对地址确属本钱包。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct BtcOutputPlan {
    pub address: String,
    pub value: u64,
    pub change: Option<(ScriptKind, u32)>,
}

/// 待签计划（Bitcoin）。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct BtcPlan {
    pub plan_id: String,
    pub revision: u32,
    pub network: Network,
    pub account_index: u32,
    pub inputs: Vec<BtcInputRef>,
    pub outputs: Vec<BtcOutputPlan>,
    pub lock_time: u32,
    pub expires_at: u64,
    pub policy_version: String,
}

impl BtcPlan {
    fn to_value(&self) -> Value {
        let mut m = BTreeMap::new();
        m.insert("planId".into(), Value::Text(self.plan_id.clone()));
        m.insert("revision".into(), Value::Int(self.revision as i64));
        m.insert(
            "chainId".into(),
            Value::Text(alloc::format!("bip122:{}", self.network.as_str())),
        );
        m.insert("accountIndex".into(), Value::Int(self.account_index as i64));
        let inputs = self
            .inputs
            .iter()
            .map(|i| {
                let mut x = BTreeMap::new();
                x.insert("txid".into(), Value::Bytes(i.txid.to_vec()));
                x.insert("vout".into(), Value::Int(i.vout as i64));
                x.insert("value".into(), Value::Int(i.value as i64));
                x.insert("kind".into(), Value::Text(i.kind.as_str().into()));
                x.insert("change".into(), Value::Int(i.change as i64));
                x.insert("index".into(), Value::Int(i.index as i64));
                Value::Map(x)
            })
            .collect();
        m.insert("inputs".into(), Value::Array(inputs));
        let outputs = self
            .outputs
            .iter()
            .map(|o| {
                let mut x = BTreeMap::new();
                x.insert("address".into(), Value::Text(o.address.clone()));
                x.insert("value".into(), Value::Int(o.value as i64));
                if let Some((k, idx)) = o.change {
                    x.insert("changeKind".into(), Value::Text(k.as_str().into()));
                    x.insert("changeIndex".into(), Value::Int(idx as i64));
                }
                Value::Map(x)
            })
            .collect();
        m.insert("outputs".into(), Value::Array(outputs));
        m.insert("lockTime".into(), Value::Int(self.lock_time as i64));
        m.insert("expiresAt".into(), Value::Int(self.expires_at as i64));
        m.insert(
            "policyVersion".into(),
            Value::Text(self.policy_version.clone()),
        );
        Value::Map(m)
    }

    pub fn digest(&self) -> [u8; 32] {
        digest(
            BTC_PLAN_OBJECT_TYPE,
            BTC_PLAN_SCHEMA_VERSION,
            &self.to_value(),
        )
        .value
    }

    /// 由计划构建待签交易：输入脚本由公钥派生；找零地址必须由本钱包 `change=1` 路径派生。
    pub fn build(&self, keys: &dyn PublicKeys) -> Result<UnsignedTx, ChainError> {
        let mut inputs = Vec::with_capacity(self.inputs.len());
        for i in &self.inputs {
            let pk = pubkey33(
                keys,
                &key_ref(self.network, i.kind, self.account_index, i.change, i.index),
            )?;
            inputs.push(Input {
                txid: i.txid,
                vout: i.vout,
                value: i.value,
                kind: i.kind,
                change: i.change,
                index: i.index,
                script_pubkey: crate::script_for_pubkey(i.kind, &pk)
                    .map_err(|_| ChainError::Key)?,
            });
        }
        let mut outputs = Vec::with_capacity(self.outputs.len());
        for o in &self.outputs {
            let script = crate::script_from_address(&o.address, self.network)
                .map_err(|_| ChainError::Malformed("output address".into()))?;
            if let Some((kind, idx)) = o.change {
                let pk = pubkey33(
                    keys,
                    &key_ref(self.network, kind, self.account_index, 1, idx),
                )?;
                if crate::script_for_pubkey(kind, &pk).map_err(|_| ChainError::Key)? != script {
                    return Err(ChainError::Ownership);
                }
            }
            outputs.push(Output {
                value: o.value,
                script_pubkey: script,
            });
        }
        let tx = UnsignedTx {
            inputs,
            outputs,
            lock_time: self.lock_time,
        };
        tx.check()
            .map_err(|e| ChainError::Malformed(alloc::format!("{e:?}")))?;
        Ok(tx)
    }

    /// 导出未签 PSBT（含 witness_utxo、BIP-32 / BIP-371 派生信息与找零派生信息），供外部钱包查看或协作。
    /// `fingerprint` 为主密钥指纹（HASH160(主公钥) 前 4 字节）。
    pub fn to_psbt(&self, keys: &dyn PublicKeys, fingerprint: [u8; 4]) -> Result<Psbt, ChainError> {
        let tx = self.build(keys)?;
        let own = |kind, change, index| {
            own_key(
                keys,
                fingerprint,
                self.network,
                self.account_index,
                kind,
                change,
                index,
            )
            .map(|(k, _)| k)
        };
        let inputs = self
            .inputs
            .iter()
            .map(|i| own(i.kind, i.change, i.index))
            .collect::<Result<Vec<_>, _>>()?;
        let change = self
            .outputs
            .iter()
            .map(|o| o.change.map(|(kind, idx)| own(kind, 1, idx)).transpose())
            .collect::<Result<Vec<_>, _>>()?;
        Psbt::from_unsigned(&tx, &inputs, &change)
            .map_err(|e| ChainError::Malformed(alloc::format!("{e:?}")))
    }
}

impl SigningPlan for BtcPlan {
    fn plan_id(&self) -> &str {
        &self.plan_id
    }
    fn revision(&self) -> u32 {
        self.revision
    }
    fn chain_code(&self) -> u64 {
        btc_chain_code(self.network)
    }
    fn expires_at(&self) -> u64 {
        self.expires_at
    }
    fn digest(&self) -> [u8; 32] {
        BtcPlan::digest(self)
    }
}

fn own_key(
    keys: &dyn PublicKeys,
    fingerprint: [u8; 4],
    network: Network,
    account: u32,
    kind: ScriptKind,
    change: u32,
    index: u32,
) -> Result<(OwnKey, Vec<u8>), ChainError> {
    let key = key_ref(network, kind, account, change, index);
    let pubkey = pubkey33(keys, &key)?;
    let script = crate::script_for_pubkey(kind, &pubkey).map_err(|_| ChainError::Key)?;
    let origin = KeyOrigin {
        fingerprint,
        path: key.path().map(<[u32]>::to_vec).ok_or(ChainError::Key)?,
    };
    Ok((
        OwnKey {
            kind,
            pubkey,
            origin,
        },
        script,
    ))
}

/// 按派生信息识别本钱包密钥：指纹一致、路径为 BIP-84/86 的五段路径、重新派生的脚本与 `script` 相同。
/// 返回 (类型, 账户, change, index)。
fn match_origin(
    keys: &dyn PublicKeys,
    network: Network,
    fp: [u8; 4],
    origins: &[(Vec<u8>, KeyOrigin)],
    script: &[u8],
) -> Option<(ScriptKind, u32, u32, u32)> {
    let coin = network.coin_type();
    for (pk, o) in origins {
        let p = &o.path;
        if o.fingerprint != fp
            || p.len() != 5
            || p[1] != coin | HARDENED
            || p[2] < HARDENED
            || p[3] > 1
            || p[4] >= HARDENED
        {
            continue;
        }
        let kind = match (p[0], pk.len()) {
            (x, 33) if x == 84 | HARDENED => ScriptKind::P2wpkh,
            (x, 32) if x == 86 | HARDENED => ScriptKind::P2tr,
            _ => continue,
        };
        let account = p[2] & !HARDENED;
        if let Ok((k, s)) = own_key(keys, fp, network, account, kind, p[3], p[4]) {
            let pk_ok = match kind {
                ScriptKind::P2wpkh => pk[..] == k.pubkey[..],
                ScriptKind::P2tr => pk[..] == k.pubkey[1..],
            };
            if pk_ok && s == script {
                return Some((kind, account, p[3], p[4]));
            }
        }
    }
    None
}

/// PSBT 导入错误。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PsbtImportError {
    Format(Error),
    /// 输入不属于本钱包（多签或协作交易的部分签名暂不支持）
    ForeignInput(usize),
    /// 输入已带签名或终结数据
    AlreadySigned(usize),
    /// 脚本路径、非默认签名类型等不支持的字段
    Unsupported(usize),
    /// 输入来自多个账户
    AccountMismatch,
    /// 输出脚本无法表示为地址
    OutputScript(usize),
    Key,
}

/// 由 PSBT 还原的计划内容（planId、有效期等由宿主填写，再走正常的确认与批准流程）。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct BtcPsbtImport {
    pub account_index: u32,
    pub inputs: Vec<BtcInputRef>,
    pub outputs: Vec<BtcOutputPlan>,
    pub lock_time: u32,
}

/// 导入 PSBT：所有输入都必须是本钱包同一账户的 P2WPKH / P2TR key-path 输入；
/// 找零输出按派生信息识别，签名前构建交易时再次核对。
pub fn import_psbt(
    keys: &dyn PublicKeys,
    fingerprint: [u8; 4],
    network: Network,
    bytes: &[u8],
) -> Result<(Psbt, BtcPsbtImport), PsbtImportError> {
    let psbt = Psbt::parse(bytes).map_err(PsbtImportError::Format)?;
    let fp = fingerprint;
    let mut account = None;
    let mut refs = Vec::with_capacity(psbt.tx.inputs.len());
    let mut inputs = Vec::with_capacity(psbt.tx.inputs.len());
    for n in 0..psbt.tx.inputs.len() {
        if psbt.input_has_signature_data(n) {
            return Err(PsbtImportError::AlreadySigned(n));
        }
        if psbt.input_has_unsupported(n) {
            return Err(PsbtImportError::Unsupported(n));
        }
        let utxo = psbt.witness_utxo(n).map_err(PsbtImportError::Format)?;
        let (kind, acct, change, index) = match_origin(
            keys,
            network,
            fp,
            &psbt.input_origins(n),
            &utxo.script_pubkey,
        )
        .ok_or(PsbtImportError::ForeignInput(n))?;
        // P2TR 只签 SIGHASH_DEFAULT：显式要求 SIGHASH_ALL 的输入不处理
        if kind == ScriptKind::P2tr
            && psbt.inputs[n]
                .iter()
                .any(|kv| kv.key == [0x03] && kv.value != [0, 0, 0, 0])
        {
            return Err(PsbtImportError::Unsupported(n));
        }
        if *account.get_or_insert(acct) != acct {
            return Err(PsbtImportError::AccountMismatch);
        }
        refs.push((kind, change, index));
        let i = &psbt.tx.inputs[n];
        inputs.push(BtcInputRef {
            txid: i.txid,
            vout: i.vout,
            value: utxo.value,
            kind,
            change,
            index,
        });
    }
    psbt.to_unsigned(&refs).map_err(PsbtImportError::Format)?;
    let account = account.ok_or(PsbtImportError::Format(Error::NoInputs))?;
    let mut outputs = Vec::with_capacity(psbt.tx.outputs.len());
    for (n, o) in psbt.tx.outputs.iter().enumerate() {
        let address = crate::address_from_script(&o.script_pubkey, network)
            .map_err(|_| PsbtImportError::OutputScript(n))?;
        let change =
            match match_origin(keys, network, fp, &psbt.output_origins(n), &o.script_pubkey) {
                Some((kind, a, 1, index)) if a == account => Some((kind, index)),
                _ => None,
            };
        outputs.push(BtcOutputPlan {
            address,
            value: o.value,
            change,
        });
    }
    let lock_time = psbt.tx.lock_time;
    Ok((
        psbt,
        BtcPsbtImport {
            account_index: account,
            inputs,
            outputs,
            lock_time,
        },
    ))
}

/// 每个输入的预期公钥：P2WPKH 为 33 字节压缩公钥，P2TR 为 32 字节输出公钥。
pub struct BtcUnsigned {
    pub tx: UnsignedTx,
    expected: Vec<Vec<u8>>,
}

/// Bitcoin 签名适配器（P2WPKH、P2TR key-path）。
pub struct BtcAdapter;

impl SigningAdapter for BtcAdapter {
    type Plan = BtcPlan;
    type Unsigned = BtcUnsigned;

    fn prepare(
        &self,
        plan: &BtcPlan,
        keys: &dyn PublicKeys,
    ) -> Result<Prepared<BtcUnsigned>, ChainError> {
        let tx = plan.build(keys)?;
        let fee = tx
            .check()
            .map_err(|e| ChainError::Malformed(alloc::format!("{e:?}")))?;
        let mut requests = Vec::with_capacity(tx.inputs.len());
        let mut expected = Vec::with_capacity(tx.inputs.len());
        for (n, i) in tx.inputs.iter().enumerate() {
            let key = key_ref(plan.network, i.kind, plan.account_index, i.change, i.index);
            let (suite_id, message, pk) = match i.kind {
                ScriptKind::P2wpkh => {
                    let pk = pubkey33(keys, &key)?;
                    let h = tx
                        .sighash_p2wpkh(n, &crate::hash160(&pk))
                        .map_err(|_| ChainError::SelfCheck)?;
                    (suites::SECP256K1_ECDSA, h, pk.to_vec())
                }
                ScriptKind::P2tr => {
                    let h = tx.sighash_taproot(n).map_err(|_| ChainError::SelfCheck)?;
                    // 输出公钥即脚本中的 32 字节（脚本已由公钥派生核对）
                    (
                        suites::SECP256K1_BIP341_KEYPATH,
                        h,
                        i.script_pubkey[2..].to_vec(),
                    )
                }
            };
            requests.push(SignRequest {
                key,
                suite: suite(suite_id)?,
                message: message.to_vec(),
                context: alloc::vec::Vec::new(),
                mode: suites::MODE_PREHASH.into(),
            });
            expected.push(pk);
        }
        Ok(Prepared {
            unsigned: BtcUnsigned { tx, expected },
            requests,
            max_fee: fee as u128,
        })
    }

    fn assemble(
        &self,
        _plan: &BtcPlan,
        u: BtcUnsigned,
        parts: Vec<SignedPart>,
    ) -> Result<Vec<u8>, ChainError> {
        if parts.len() != u.tx.inputs.len() {
            return Err(ChainError::SelfCheck);
        }
        let mut witness = Vec::with_capacity(parts.len());
        for ((i, part), pk) in u.tx.inputs.iter().zip(parts).zip(&u.expected) {
            if part.public_key.0 != *pk {
                return Err(ChainError::SelfCheck);
            }
            match i.kind {
                ScriptKind::P2wpkh => {
                    let s = &part.signature.0;
                    if s.len() != 65 {
                        return Err(ChainError::SelfCheck);
                    }
                    let sig = k256::ecdsa::Signature::from_slice(&s[..64])
                        .map_err(|_| ChainError::SelfCheck)?;
                    if sig.normalize_s() != sig {
                        return Err(ChainError::SelfCheck);
                    }
                    let mut der = sig.to_der().as_bytes().to_vec();
                    der.push(0x01); // SIGHASH_ALL
                    witness.push(alloc::vec![der, pk.clone()]);
                }
                ScriptKind::P2tr => {
                    if part.signature.0.len() != 64 {
                        return Err(ChainError::SelfCheck);
                    }
                    witness.push(alloc::vec![part.signature.0]); // SIGHASH_DEFAULT
                }
            }
        }
        Ok(u.tx.serialize(Some(&witness)))
    }
}
