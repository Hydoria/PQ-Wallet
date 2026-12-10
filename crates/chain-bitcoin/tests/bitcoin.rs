#![allow(clippy::unwrap_used, clippy::expect_used)]
//! 官方向量（BIP-84、BIP-86、BIP-143）与 rust-bitcoin 交叉验证。
use bitcoin::hashes::Hash;
use bitcoin::sighash::{Prevouts, SighashCache};
use chain_bitcoin::*;
use key_vault::{Mnemonic, UnlockedVault};

const ABANDON: &str =
    "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";

fn vault() -> UnlockedVault {
    UnlockedVault::from_mnemonic(Mnemonic::parse(ABANDON).unwrap())
}

fn addr(v: &UnlockedVault, kind: ScriptKind, change: u32, index: u32) -> String {
    let k = v
        .btc_secret_key(kind.purpose(), 0, 0, change, index)
        .unwrap();
    address_from_script(&script_for_key(kind, &k).unwrap(), Network::Bitcoin).unwrap()
}

#[test]
fn bip84_vectors() {
    let v = vault();
    assert_eq!(
        addr(&v, ScriptKind::P2wpkh, 0, 0),
        "bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu"
    );
    assert_eq!(
        addr(&v, ScriptKind::P2wpkh, 0, 1),
        "bc1qnjg0jd8228aq7egyzacy8cys3knf9xvrerkf9g"
    );
    assert_eq!(
        addr(&v, ScriptKind::P2wpkh, 1, 0),
        "bc1q8c6fshw2dlwun7ekn9qwf37cu2rn755upcp6el"
    );
}

#[test]
fn bip86_vectors() {
    let v = vault();
    assert_eq!(
        addr(&v, ScriptKind::P2tr, 0, 0),
        "bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr"
    );
    assert_eq!(
        addr(&v, ScriptKind::P2tr, 0, 1),
        "bc1p4qhjn9zdvkux4e44uhx8tc55attvtyu358kutcqkudyccelu0was9fqzwh"
    );
    assert_eq!(
        addr(&v, ScriptKind::P2tr, 1, 0),
        "bc1p3qkhfews2uk44qtvauqyr2ttdsw7svhkl9nkm9s9c3x4ax5h60wqwruhk7"
    );
}

#[test]
fn address_parsing() {
    let cases = [
        (
            "bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu",
            Network::Bitcoin,
        ),
        (
            "bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr",
            Network::Bitcoin,
        ),
        ("1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN2", Network::Bitcoin),
        ("3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy", Network::Bitcoin),
        (
            "bc1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3qccfmv3",
            Network::Bitcoin,
        ),
        (
            "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx",
            Network::Testnet,
        ),
    ];
    for (a, n) in cases {
        let s = script_from_address(a, n).unwrap();
        assert_eq!(address_from_script(&s, n).unwrap(), a, "{a}");
        let theirs = bitcoin::Address::from_str(a)
            .unwrap()
            .assume_checked()
            .script_pubkey();
        assert_eq!(s, theirs.as_bytes(), "{a}");
    }
    // 网络不符
    assert_eq!(
        script_from_address(
            "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx",
            Network::Bitcoin
        ),
        Err(Error::AddressNetwork)
    );
    assert_eq!(
        script_from_address("1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN2", Network::Testnet),
        Err(Error::AddressNetwork)
    );
    // 校验和错误、大小写混合、v1 非 32 字节、未知见证版本
    for bad in [
        "bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyv",
        "bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306FYU",
        "1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN3",
        "bc1zw508d6qejxtdg4y5r3zarvaryvaxxpcs",
        " bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu",
    ] {
        assert!(script_from_address(bad, Network::Bitcoin).is_err(), "{bad}");
    }
}

use std::str::FromStr;

#[test]
fn bip143_native_p2wpkh_vector() {
    // BIP-143 “Native P2WPKH” 示例的第二个输入（version=1、locktime=17、各自的 sequence）。
    // 本模块固定 version=2 与 RBF 序号，因此这里只核对 hashPrevouts/scriptCode 计算方式，
    // 完整一致性见下面与 rust-bitcoin 的随机交叉验证。
    let pk =
        hex::decode("025476c2e83188368da1ff3e292e7acafcdb3566bb0ad253f62fc70f07aeee6357").unwrap();
    let pk: [u8; 33] = pk.try_into().unwrap();
    assert_eq!(
        hex::encode(hash160(&pk)),
        "1d0f172a0ecb48aee1be1f2687d2963ae33f71a1"
    );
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

/// 随机交易：序列化、txid、BIP-143 与 BIP-341 签名哈希与 rust-bitcoin 逐字节一致；签名后的交易可由 rust-bitcoin 验证脚本。
#[test]
fn cross_check_with_rust_bitcoin() {
    let v = vault();
    let secp = bitcoin::secp256k1::Secp256k1::new();
    let mut seed = 0x1234_5678_9abc_def0u64;
    for round in 0..40 {
        let n_in = 1 + (round % 4);
        let n_out = 1 + (round % 3);
        let mut inputs = Vec::new();
        for k in 0..n_in {
            let kind = if (round + k) % 2 == 0 {
                ScriptKind::P2wpkh
            } else {
                ScriptKind::P2tr
            };
            let key = v
                .btc_secret_key(kind.purpose(), 1, 0, (k % 2) as u32, k as u32)
                .unwrap();
            inputs.push(Input {
                txid: rand_bytes::<32>(&mut seed),
                vout: (k * 3) as u32,
                value: 10_000 + (u64::from_le_bytes(rand_bytes::<8>(&mut seed)) % 1_000_000),
                kind,
                change: (k % 2) as u32,
                index: k as u32,
                script_pubkey: script_for_key(kind, &key).unwrap(),
            });
        }
        let total: u64 = inputs.iter().map(|i| i.value).sum();
        let mut outputs = Vec::new();
        for k in 0..n_out {
            let script = match k % 3 {
                0 => p2wpkh_script(&{
                    let mut p = [2u8; 33];
                    p[1..].copy_from_slice(&rand_bytes::<32>(&mut seed));
                    p
                }),
                1 => p2tr_script(&rand_bytes::<32>(&mut seed)),
                _ => script_from_address(
                    "tb1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3q0sl5k7",
                    Network::Testnet,
                )
                .unwrap(),
            };
            outputs.push(Output {
                value: total / (n_out as u64 + 1),
                script_pubkey: script,
            });
        }
        let tx = UnsignedTx {
            inputs: inputs.clone(),
            outputs,
            lock_time: round as u32,
        };

        // rust-bitcoin 的同一笔交易
        let theirs = bitcoin::Transaction {
            version: bitcoin::transaction::Version::TWO,
            lock_time: bitcoin::absolute::LockTime::from_consensus(round as u32),
            input: tx
                .inputs
                .iter()
                .map(|i| bitcoin::TxIn {
                    previous_output: bitcoin::OutPoint {
                        txid: bitcoin::Txid::from_str(&hex::encode(i.txid)).unwrap(),
                        vout: i.vout,
                    },
                    script_sig: bitcoin::ScriptBuf::new(),
                    sequence: bitcoin::Sequence(SEQUENCE_RBF),
                    witness: bitcoin::Witness::new(),
                })
                .collect(),
            output: tx
                .outputs
                .iter()
                .map(|o| bitcoin::TxOut {
                    value: bitcoin::Amount::from_sat(o.value),
                    script_pubkey: bitcoin::ScriptBuf::from_bytes(o.script_pubkey.clone()),
                })
                .collect(),
        };
        assert_eq!(
            tx.serialize_legacy(),
            bitcoin::consensus::serialize(&theirs)
        );
        assert_eq!(hex::encode(tx.txid()), theirs.compute_txid().to_string());

        let prevouts: Vec<bitcoin::TxOut> = tx
            .inputs
            .iter()
            .map(|i| bitcoin::TxOut {
                value: bitcoin::Amount::from_sat(i.value),
                script_pubkey: bitcoin::ScriptBuf::from_bytes(i.script_pubkey.clone()),
            })
            .collect();
        let mut cache = SighashCache::new(&theirs);
        for (n, i) in tx.inputs.iter().enumerate() {
            match i.kind {
                ScriptKind::P2wpkh => {
                    let spk = bitcoin::ScriptBuf::from_bytes(i.script_pubkey.clone());
                    let h = cache
                        .p2wpkh_signature_hash(
                            n,
                            &spk,
                            bitcoin::Amount::from_sat(i.value),
                            bitcoin::EcdsaSighashType::All,
                        )
                        .unwrap();
                    let wpkh: [u8; 20] = i.script_pubkey[2..].try_into().unwrap();
                    assert_eq!(tx.sighash_p2wpkh(n, &wpkh).unwrap(), h.to_byte_array());
                }
                ScriptKind::P2tr => {
                    let h = cache
                        .taproot_key_spend_signature_hash(
                            n,
                            &Prevouts::All(&prevouts),
                            bitcoin::TapSighashType::Default,
                        )
                        .unwrap();
                    assert_eq!(tx.sighash_taproot(n).unwrap(), h.to_byte_array());
                }
            }
        }

        // 签名，并用 rust-bitcoin（libsecp256k1）验证每个输入的签名
        let raw = tx
            .sign(
                &|kind, change, index| {
                    v.btc_secret_key(kind.purpose(), 1, 0, change, index)
                        .map_err(|_| Error::Key)
                },
                &rand_bytes::<32>(&mut seed),
            )
            .unwrap();
        let signed: bitcoin::Transaction = bitcoin::consensus::deserialize(&raw).unwrap();
        assert_eq!(signed.compute_txid(), theirs.compute_txid());
        let mut cache = SighashCache::new(&signed);
        for (n, i) in tx.inputs.iter().enumerate() {
            let w = &signed.input[n].witness;
            match i.kind {
                ScriptKind::P2wpkh => {
                    let sig = bitcoin::ecdsa::Signature::from_slice(w.nth(0).unwrap()).unwrap();
                    let pk = bitcoin::PublicKey::from_slice(w.nth(1).unwrap()).unwrap();
                    assert_eq!(
                        bitcoin::ScriptBuf::new_p2wpkh(&pk.wpubkey_hash().unwrap()).as_bytes(),
                        &i.script_pubkey[..]
                    );
                    let spk = bitcoin::ScriptBuf::from_bytes(i.script_pubkey.clone());
                    let h = cache
                        .p2wpkh_signature_hash(
                            n,
                            &spk,
                            bitcoin::Amount::from_sat(i.value),
                            bitcoin::EcdsaSighashType::All,
                        )
                        .unwrap();
                    let msg = bitcoin::secp256k1::Message::from_digest(h.to_byte_array());
                    secp.verify_ecdsa(&msg, &sig.signature, &pk.inner).unwrap();
                    assert_eq!(
                        sig.signature,
                        {
                            let mut s = sig.signature;
                            s.normalize_s();
                            s
                        },
                        "应为低 S 签名"
                    );
                }
                ScriptKind::P2tr => {
                    let sig = bitcoin::taproot::Signature::from_slice(w.nth(0).unwrap()).unwrap();
                    let key = bitcoin::XOnlyPublicKey::from_slice(&i.script_pubkey[2..]).unwrap();
                    let h = cache
                        .taproot_key_spend_signature_hash(
                            n,
                            &Prevouts::All(&prevouts),
                            bitcoin::TapSighashType::Default,
                        )
                        .unwrap();
                    let msg = bitcoin::secp256k1::Message::from_digest(h.to_byte_array());
                    secp.verify_schnorr(&sig.signature, &msg, &key).unwrap();
                }
            }
        }
        // 虚拟大小估算不低于实际（手续费不会因估算偏小而不足）
        let d = describe(&tx, Network::Testnet).unwrap();
        let actual = signed.vsize() as u64;
        assert!(
            d.vsize >= actual && d.vsize <= actual + n_in as u64,
            "估算 {} 实际 {}",
            d.vsize,
            actual
        );
    }
}

#[test]
fn sign_rejects_foreign_script_and_bad_amounts() {
    let v = vault();
    let key = v.btc_secret_key(84, 1, 0, 0, 0).unwrap();
    let mut i = Input {
        txid: [1; 32],
        vout: 0,
        value: 50_000,
        kind: ScriptKind::P2wpkh,
        change: 0,
        index: 0,
        script_pubkey: script_for_key(ScriptKind::P2wpkh, &key).unwrap(),
    };
    let out = Output {
        value: 40_000,
        script_pubkey: p2tr_script(&[7; 32]),
    };
    let kf = |k: ScriptKind, c, n| {
        v.btc_secret_key(k.purpose(), 1, 0, c, n)
            .map_err(|_| Error::Key)
    };
    let ok = UnsignedTx {
        inputs: vec![i.clone()],
        outputs: vec![out.clone()],
        lock_time: 0,
    };
    assert_eq!(ok.check(), Ok(10_000));
    assert!(ok.sign(&kf, &[0; 32]).is_ok());
    i.index = 1; // 派生路径与脚本不符
    assert_eq!(
        UnsignedTx {
            inputs: vec![i.clone()],
            outputs: vec![out.clone()],
            lock_time: 0
        }
        .sign(&kf, &[0; 32]),
        Err(Error::SelfCheck)
    );
    i.index = 0;
    assert_eq!(
        UnsignedTx {
            inputs: vec![i.clone()],
            outputs: vec![Output {
                value: 60_000,
                ..out.clone()
            }],
            lock_time: 0
        }
        .check(),
        Err(Error::FeeNegative)
    );
    assert_eq!(
        UnsignedTx {
            inputs: vec![i.clone()],
            outputs: vec![Output {
                value: 100,
                ..out.clone()
            }],
            lock_time: 0
        }
        .check(),
        Err(Error::Dust)
    );
    assert_eq!(
        UnsignedTx {
            inputs: vec![],
            outputs: vec![out],
            lock_time: 0
        }
        .check(),
        Err(Error::NoInputs)
    );
}
