#![allow(clippy::unwrap_used)]
//! EVM 适配测试：地址向量、待签字节与签名哈希（Python 独立实现复算）、签名与恢复、严格解码。
use chain_evm::alloy_primitives::{Address, Bytes, U256, address};
use chain_evm::*;
use key_vault::{Mnemonic, UnlockedVault};

const TEST_PHRASE: &str = "test test test test test test test test test test test junk";

fn vault() -> UnlockedVault {
    UnlockedVault::from_mnemonic(Mnemonic::parse(TEST_PHRASE).unwrap())
}

fn sample() -> TxRequest {
    TxRequest {
        chain_id: 11155111,
        nonce: 7,
        to: Some(address!("70997970C51812dc3A010C7d01b50e0d17dc79C8")),
        value: U256::from(1_000_000_000_000_000u64),
        input: Bytes::new(),
        gas_limit: 21_000,
        max_fee_per_gas: 30_000_000_000,
        max_priority_fee_per_gas: 1_000_000_000,
    }
}

#[test]
fn addresses_match_well_known_accounts() {
    let v = vault();
    assert_eq!(
        address_of(v.evm_signing_key(0).unwrap().verifying_key()),
        address!("f39Fd6e51aad88F6F4ce6aB8827279cffFb92266")
    );
    assert_eq!(
        address_of(v.evm_signing_key(1).unwrap().verifying_key()),
        address!("70997970C51812dc3A010C7d01b50e0d17dc79C8")
    );
}

#[test]
fn unsigned_bytes_and_hash_match_independent_implementation() {
    // 期望值由 Python（rlp + pycryptodome keccak）独立计算
    let tx = build_eip1559(&sample()).unwrap();
    assert_eq!(
        hex::encode(encode_unsigned(&tx)),
        "02f283aa36a707843b9aca008506fc23ac008252089470997970c51812dc3a010c7d01b50e0d17dc79c887038d7ea4c6800080c0"
    );
    assert_eq!(
        hex::encode(signing_hash(&tx)),
        "d0c9ec1811b070a0a25898a3795c12eda6dd8229e0f9d811090499fe6b549e27"
    );
    assert_eq!(max_fee_wei(&tx), U256::from(21_000u64 * 30_000_000_000u64));
}

#[test]
fn sign_and_recover() {
    let v = vault();
    let key = v.evm_signing_key(0).unwrap();
    let tx = build_eip1559(&sample()).unwrap();
    let raw = sign(tx.clone(), &key).unwrap();
    // 已用 Python ecdsa 独立验证：签名有效、低 s、与 RFC 6979 确定性签名一致
    assert_eq!(
        hex::encode(&raw),
        "02f87583aa36a707843b9aca008506fc23ac008252089470997970c51812dc3a010c7d01b50e0d17dc79c887038d7ea4c6800080c080a06f4fe892d7667116d52b97742ef401a9bdafe62bedaf1c6d4b0eb70bd78adacca0123c29260811bffecd901d6d3f0fbbf1606eb3dcb1a4f4f28f233521546f6a6e"
    );
    let d = decode_signed(&raw).unwrap();
    assert_eq!(d.from, address!("f39Fd6e51aad88F6F4ce6aB8827279cffFb92266"));
    assert_eq!(d.tx, tx);
    assert_eq!(d.tx_hash, chain_evm::alloy_primitives::keccak256(&raw));
    // RFC 6979 确定性签名：同一交易两次签名字节相同
    assert_eq!(sign(tx.clone(), &key).unwrap(), raw);

    // 篡改：改动金额后恢复出的发送方不再是本账户（或直接被拒）
    let mut t = raw.clone();
    let pos = t.iter().position(|b| *b == 0x87).unwrap() + 1; // value 字段（7 字节）开头
    t[pos] ^= 1;
    if let Ok(d2) = decode_signed(&t) {
        assert_ne!(d2.from, d.from);
    }
    // 尾随字节
    let mut extra = raw.clone();
    extra.push(0);
    assert_eq!(decode_signed(&extra).err(), Some(EvmError::Malformed));
}

#[test]
fn strict_unsigned_decoding() {
    let tx = build_eip1559(&sample()).unwrap();
    let bytes = encode_unsigned(&tx);
    assert_eq!(decode_unsigned(&bytes).unwrap(), tx);
    let mut extra = bytes.clone();
    extra.push(0);
    assert_eq!(decode_unsigned(&extra).err(), Some(EvmError::Malformed));
    let mut other_type = bytes.clone();
    other_type[0] = 0x01;
    assert_eq!(
        decode_unsigned(&other_type).err(),
        Some(EvmError::UnsupportedType)
    );
    assert_eq!(decode_unsigned(&[]).err(), Some(EvmError::Malformed));
    assert_eq!(
        decode_unsigned(&[0x02, 0xc0]).err(),
        Some(EvmError::Malformed)
    );
    // 随机字节不得 panic
    let mut x: u64 = 0x1234_5678;
    for _ in 0..20_000 {
        let n = (x % 64) as usize;
        let mut b = vec![0x02u8];
        for _ in 0..n {
            x ^= x << 13;
            x ^= x >> 7;
            x ^= x << 17;
            b.push(x as u8);
        }
        let _ = decode_unsigned(&b);
        let _ = decode_signed(&b);
    }
}

#[test]
fn request_validation() {
    let mut r = sample();
    r.chain_id = 0;
    assert_eq!(build_eip1559(&r).err(), Some(EvmError::InvalidChainId));
    let mut r = sample();
    r.gas_limit = 20_999;
    assert_eq!(build_eip1559(&r).err(), Some(EvmError::GasLimitOutOfRange));
    r.gas_limit = MAX_GAS_LIMIT + 1;
    assert_eq!(build_eip1559(&r).err(), Some(EvmError::GasLimitOutOfRange));
    let mut r = sample();
    r.max_priority_fee_per_gas = r.max_fee_per_gas + 1;
    assert_eq!(build_eip1559(&r).err(), Some(EvmError::FeeInconsistent));
    let mut r = sample();
    r.to = None;
    let _: Address = Address::ZERO;
    assert!(
        build_eip1559(&r).is_ok(),
        "合约创建允许构建，但由策略层决定是否放行"
    );
}
