#![allow(clippy::unwrap_used, clippy::expect_used)]
//! PSBT（BIP-174 / BIP-371）与 rust-bitcoin 双向交叉验证，以及格式拒绝用例。
use bitcoin::bip32::{DerivationPath, Fingerprint};
use bitcoin::consensus::encode::{deserialize, serialize};
use bitcoin::hashes::Hash;
use chain_bitcoin::psbt::{KeyOrigin, OwnKey, Psbt};
use chain_bitcoin::*;
use k256::elliptic_curve::sec1::ToSec1Point;
use key_vault::{Mnemonic, UnlockedVault};

const ABANDON: &str =
    "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
const H: u32 = 0x8000_0000;

fn vault() -> UnlockedVault {
    UnlockedVault::from_mnemonic(Mnemonic::parse(ABANDON).unwrap())
}

fn fingerprint(v: &UnlockedVault) -> [u8; 4] {
    hash160(&v.btc_master_pubkey().unwrap())[..4]
        .try_into()
        .unwrap()
}

fn own(v: &UnlockedVault, kind: ScriptKind, change: u32, index: u32) -> (OwnKey, Vec<u8>) {
    let k = v
        .btc_secret_key(kind.purpose(), 0, 0, change, index)
        .unwrap();
    let pk: [u8; 33] = k
        .public_key()
        .to_sec1_point(true)
        .as_bytes()
        .try_into()
        .unwrap();
    let origin = KeyOrigin {
        fingerprint: fingerprint(v),
        path: vec![kind.purpose() | H, H, H, change, index],
    };
    (
        OwnKey {
            kind,
            pubkey: pk,
            origin,
        },
        script_for_key(kind, &k).unwrap(),
    )
}

fn rand_bytes<const N: usize>(seed: &mut u64) -> [u8; N] {
    let mut out = [0u8; N];
    for b in out.iter_mut() {
        *seed ^= *seed << 13;
        *seed ^= *seed >> 7;
        *seed ^= *seed << 17;
        *b = *seed as u8;
    }
    out
}

struct Case {
    tx: UnsignedTx,
    keys: Vec<OwnKey>,
    change: Vec<Option<OwnKey>>,
}

fn random_case(v: &UnlockedVault, seed: &mut u64) -> Case {
    let n_in = 1 + (rand_bytes::<1>(seed)[0] % 4) as usize;
    let mut inputs = Vec::new();
    let mut keys = Vec::new();
    for n in 0..n_in {
        let kind = if rand_bytes::<1>(seed)[0].is_multiple_of(2) {
            ScriptKind::P2wpkh
        } else {
            ScriptKind::P2tr
        };
        let (k, script) = own(v, kind, (n % 2) as u32, n as u32);
        inputs.push(Input {
            txid: rand_bytes::<32>(seed),
            vout: (rand_bytes::<1>(seed)[0] % 4) as u32,
            value: 100_000 + u32::from_le_bytes(rand_bytes::<4>(seed)) as u64 % 1_000_000,
            kind,
            change: (n % 2) as u32,
            index: n as u32,
            script_pubkey: script,
        });
        keys.push(k);
    }
    let total: u64 = inputs.iter().map(|i| i.value).sum();
    let (ck, cscript) = own(v, ScriptKind::P2wpkh, 1, 7);
    let pay = script_from_address(
        "bc1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3qccfmv3",
        Network::Bitcoin,
    )
    .unwrap();
    let outputs = vec![
        Output {
            value: total / 2,
            script_pubkey: pay,
        },
        Output {
            value: total / 2 - 2_000,
            script_pubkey: cscript,
        },
    ];
    Case {
        tx: UnsignedTx {
            inputs,
            outputs,
            lock_time: 0,
        },
        keys,
        change: vec![None, Some(ck)],
    }
}

fn their_path(o: &KeyOrigin) -> (Fingerprint, DerivationPath) {
    let p: Vec<bitcoin::bip32::ChildNumber> = o
        .path
        .iter()
        .map(|&x| bitcoin::bip32::ChildNumber::from(x))
        .collect();
    (Fingerprint::from(o.fingerprint), DerivationPath::from(p))
}

#[test]
fn master_fingerprint_vector() {
    // “abandon … about” 的主密钥指纹（BIP-84/86 测试向量所用）
    assert_eq!(hex::encode(fingerprint(&vault())), "73c5da0a");
}

#[test]
fn export_parses_in_rust_bitcoin_and_round_trips() {
    let v = vault();
    let mut seed = 0x1234_5678_9abc_def0u64;
    for _ in 0..30 {
        let c = random_case(&v, &mut seed);
        let ours = Psbt::from_unsigned(&c.tx, &c.keys, &c.change).unwrap();
        let bytes = ours.serialize();
        let theirs = bitcoin::Psbt::deserialize(&bytes).expect("rust-bitcoin 能解析");
        assert_eq!(
            theirs
                .unsigned_tx
                .compute_txid()
                .to_byte_array()
                .iter()
                .rev()
                .copied()
                .collect::<Vec<_>>(),
            c.tx.txid().to_vec()
        );
        for (n, (i, k)) in c.tx.inputs.iter().zip(&c.keys).enumerate() {
            let pin = &theirs.inputs[n];
            let wu = pin.witness_utxo.as_ref().unwrap();
            assert_eq!(wu.value.to_sat(), i.value);
            assert_eq!(wu.script_pubkey.as_bytes(), &i.script_pubkey[..]);
            match k.kind {
                ScriptKind::P2wpkh => {
                    let pk = bitcoin::secp256k1::PublicKey::from_slice(&k.pubkey).unwrap();
                    assert_eq!(pin.bip32_derivation.get(&pk), Some(&their_path(&k.origin)));
                    assert!(pin.tap_internal_key.is_none());
                }
                ScriptKind::P2tr => {
                    let x = bitcoin::secp256k1::XOnlyPublicKey::from_slice(&k.pubkey[1..]).unwrap();
                    assert_eq!(pin.tap_internal_key, Some(x));
                    let (leaves, origin) = pin.tap_key_origins.get(&x).unwrap();
                    assert!(leaves.is_empty());
                    assert_eq!(origin, &their_path(&k.origin));
                }
            }
        }
        assert!(theirs.outputs[0].bip32_derivation.is_empty());
        assert_eq!(theirs.outputs[1].bip32_derivation.len(), 1);
        // rust-bitcoin 重新序列化后我们能解析，且结构相同
        let back = Psbt::parse(&theirs.serialize()).unwrap();
        assert_eq!(back.tx, ours.tx);
        assert_eq!(Psbt::parse(&bytes).unwrap(), ours);
    }
}

#[test]
fn sign_finalize_and_extract_match_rust_bitcoin() {
    let v = vault();
    let mut seed = 0x0bad_cafe_f00d_1234u64;
    for _ in 0..20 {
        let c = random_case(&v, &mut seed);
        let mut p = Psbt::from_unsigned(&c.tx, &c.keys, &c.change).unwrap();
        // 导入方向：由 PSBT 还原待签交易
        let own_refs: Vec<_> =
            c.tx.inputs
                .iter()
                .map(|i| (i.kind, i.change, i.index))
                .collect();
        assert_eq!(p.to_unsigned(&own_refs).unwrap(), c.tx);
        let aux = rand_bytes::<32>(&mut seed);
        let raw =
            c.tx.sign(
                &|k, ch, i| {
                    v.btc_secret_key(k.purpose(), 0, 0, ch, i)
                        .map_err(|_| Error::Key)
                },
                &aux,
            )
            .unwrap();
        p.finalize_with(&raw).unwrap();
        assert_eq!(p.extract().unwrap(), raw);
        let theirs = bitcoin::Psbt::deserialize(&p.serialize()).unwrap();
        for i in &theirs.inputs {
            assert!(i.final_script_witness.is_some());
            assert!(
                i.bip32_derivation.is_empty() && i.tap_key_origins.is_empty(),
                "终结后清除派生信息"
            );
        }
        let tx = theirs.extract_tx_unchecked_fee_rate();
        assert_eq!(serialize(&tx), raw);
        // 用 rust-bitcoin 的脚本解释器无关检查：签名对应的前序输出与见证数量
        for (n, i) in tx.input.iter().enumerate() {
            let want = if c.tx.inputs[n].kind == ScriptKind::P2wpkh {
                2
            } else {
                1
            };
            assert_eq!(i.witness.len(), want);
        }
    }
}

#[test]
fn import_rust_bitcoin_psbt() {
    // rust-bitcoin 构建的 PSBT（含 non_witness_utxo）由我们解析
    let v = vault();
    let (k, script) = own(&v, ScriptKind::P2wpkh, 0, 3);
    let prev = bitcoin::Transaction {
        version: bitcoin::transaction::Version::TWO,
        lock_time: bitcoin::absolute::LockTime::ZERO,
        input: vec![bitcoin::TxIn::default()],
        output: vec![
            bitcoin::TxOut {
                value: bitcoin::Amount::from_sat(1_000),
                script_pubkey: bitcoin::ScriptBuf::new_op_return([1u8; 4]),
            },
            bitcoin::TxOut {
                value: bitcoin::Amount::from_sat(250_000),
                script_pubkey: bitcoin::ScriptBuf::from_bytes(script.clone()),
            },
        ],
    };
    let utx = bitcoin::Transaction {
        version: bitcoin::transaction::Version::TWO,
        lock_time: bitcoin::absolute::LockTime::ZERO,
        input: vec![bitcoin::TxIn {
            previous_output: bitcoin::OutPoint {
                txid: prev.compute_txid(),
                vout: 1,
            },
            sequence: bitcoin::Sequence(SEQUENCE_RBF),
            ..Default::default()
        }],
        output: vec![bitcoin::TxOut {
            value: bitcoin::Amount::from_sat(240_000),
            script_pubkey: bitcoin::ScriptBuf::from_bytes(script.clone()),
        }],
    };
    let mut theirs = bitcoin::Psbt::from_unsigned_tx(utx).unwrap();
    theirs.inputs[0].witness_utxo = Some(prev.output[1].clone());
    theirs.inputs[0].non_witness_utxo = Some(prev.clone());
    theirs.inputs[0].bip32_derivation.insert(
        bitcoin::secp256k1::PublicKey::from_slice(&k.pubkey).unwrap(),
        their_path(&k.origin),
    );
    let ours = Psbt::parse(&theirs.serialize()).unwrap();
    assert_eq!(ours.witness_utxo(0).unwrap().value, 250_000);
    let o = ours.input_origins(0);
    assert_eq!(o.len(), 1);
    assert_eq!(o[0].0, k.pubkey.to_vec());
    assert_eq!(o[0].1, k.origin);
    assert!(!ours.input_has_signature_data(0) && !ours.input_has_unsupported(0));
    let tx = ours.to_unsigned(&[(ScriptKind::P2wpkh, 0, 3)]).unwrap();
    assert_eq!(tx.check().unwrap(), 10_000);

    // non_witness_utxo 与 witness_utxo 金额不一致（隔离见证 v0 金额欺骗）被拒绝
    let mut bad = theirs.clone();
    bad.inputs[0].witness_utxo.as_mut().unwrap().value = bitcoin::Amount::from_sat(25_000);
    assert_eq!(Psbt::parse(&bad.serialize()), Err(Error::Psbt));
    // 引用的前序交易不对
    let mut bad = theirs.clone();
    let mut other = prev.clone();
    other.lock_time = bitcoin::absolute::LockTime::from_consensus(1);
    bad.inputs[0].non_witness_utxo = Some(other);
    assert_eq!(Psbt::parse(&bad.serialize()), Err(Error::Psbt));
    // 版本 1 或非 RBF 序列号不受支持
    let mut t = theirs.clone();
    t.unsigned_tx.input[0].sequence = bitcoin::Sequence::MAX;
    assert_eq!(
        Psbt::parse(&t.serialize())
            .unwrap()
            .to_unsigned(&[(ScriptKind::P2wpkh, 0, 3)]),
        Err(Error::PsbtUnsupported)
    );
    // 已有部分签名的输入可识别
    let mut t = theirs.clone();
    let sig = bitcoin::ecdsa::Signature::from_slice(&hex::decode("3044022047ac8e878352d3ebbde1c94ce3a10d057c24175747116f8288e5d794d12d482f0220217f36a485cae903c713331d877c1f64677e3622ad4010726870540656fe9dcb01").unwrap()).unwrap();
    t.inputs[0]
        .partial_sigs
        .insert(bitcoin::PublicKey::from_slice(&k.pubkey).unwrap(), sig);
    assert!(
        Psbt::parse(&t.serialize())
            .unwrap()
            .input_has_signature_data(0)
    );
}

#[test]
fn rejects_malformed() {
    let v = vault();
    let mut seed = 42u64;
    let c = random_case(&v, &mut seed);
    let p = Psbt::from_unsigned(&c.tx, &c.keys, &c.change).unwrap();
    let good = p.serialize();
    assert!(Psbt::parse(&good).is_ok());
    // 魔数错误
    let mut b = good.clone();
    b[0] = b'x';
    assert_eq!(Psbt::parse(&b), Err(Error::Psbt));
    // 尾随字节
    let mut b = good.clone();
    b.push(0);
    assert_eq!(Psbt::parse(&b), Err(Error::Psbt));
    // 截断
    assert_eq!(Psbt::parse(&good[..good.len() - 1]), Err(Error::Psbt));
    // 全局重复键：在全局映射末尾追加一个已有的未知键两次
    let mut q = p.clone();
    q.global.push(chain_bitcoin::psbt::Kv {
        key: vec![0xfc, 1],
        value: vec![1],
    });
    q.global.push(chain_bitcoin::psbt::Kv {
        key: vec![0xfc, 1],
        value: vec![2],
    });
    assert_eq!(Psbt::parse(&q.serialize()), Err(Error::Psbt));
    // PSBT v2
    let mut q = p.clone();
    q.global.push(chain_bitcoin::psbt::Kv {
        key: vec![0xfb],
        value: 2u32.to_le_bytes().to_vec(),
    });
    assert_eq!(Psbt::parse(&q.serialize()), Err(Error::PsbtVersion));
    // 未知字段保留并原样往返
    let mut q = p.clone();
    q.inputs[0].push(chain_bitcoin::psbt::Kv {
        key: vec![0xfc, 9, 9],
        value: vec![7, 7],
    });
    assert_eq!(Psbt::parse(&q.serialize()).unwrap(), q);
    // 终结时交易不一致
    let mut q = p.clone();
    let mut other = c.tx.clone();
    other.lock_time = 5;
    let raw = other
        .sign(
            &|k, ch, i| {
                v.btc_secret_key(k.purpose(), 0, 0, ch, i)
                    .map_err(|_| Error::Key)
            },
            &[0; 32],
        )
        .unwrap();
    assert_eq!(q.finalize_with(&raw), Err(Error::PsbtMismatch));
    assert_eq!(q.extract(), Err(Error::PsbtNotFinal));
    // 非 key-path 的 taproot 派生（叶哈希非空）不视为本钱包密钥
    let mut q = p.clone();
    let mut val = vec![1u8];
    val.extend_from_slice(&[0xab; 32]);
    val.extend_from_slice(&[0x73, 0xc5, 0xda, 0x0a]);
    q.inputs[0].retain(|kv| kv.key[0] != 0x06 && kv.key[0] != 0x16);
    q.inputs[0].push(chain_bitcoin::psbt::Kv {
        key: [&[0x16u8][..], &[0x11; 32]].concat(),
        value: val,
    });
    let q = Psbt::parse(&q.serialize()).unwrap();
    assert!(q.input_origins(0).is_empty());
    // 未签交易与 rust-bitcoin 的共识编码一致
    let theirs = deserialize::<bitcoin::Transaction>(&c.tx.serialize_legacy()).unwrap();
    assert_eq!(theirs.input.len(), c.tx.inputs.len());
}
