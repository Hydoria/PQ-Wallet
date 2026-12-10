//! 性质测试：随机值往返；随机字节串要么被拒绝，要么能原样往返（不得 panic）。
#![allow(clippy::unwrap_used)]
use std::collections::BTreeMap;
use wallet_encoding::*;

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn below(&mut self, n: u64) -> u64 {
        self.next() % n
    }
}

fn gen_value(r: &mut Rng, depth: usize) -> Value {
    let k = if depth > 4 { r.below(4) } else { r.below(6) };
    match k {
        0 => {
            let edges = [
                0i64,
                23,
                24,
                255,
                256,
                65535,
                65536,
                u32::MAX as i64,
                u32::MAX as i64 + 1,
                i64::MAX,
                -1,
                -24,
                -25,
                -256,
                -257,
                i64::MIN,
            ];
            if r.below(2) == 0 {
                Value::Int(edges[r.below(edges.len() as u64) as usize])
            } else {
                Value::Int(r.next() as i64)
            }
        }
        1 => Value::Bytes((0..r.below(40)).map(|_| r.next() as u8).collect()),
        2 => Value::Text(
            (0..r.below(30))
                .map(|_| ['a', 'Z', '0', '测', '😀', '-'][r.below(6) as usize])
                .collect(),
        ),
        3 => Value::Bool(r.below(2) == 1),
        4 => Value::Array((0..r.below(5)).map(|_| gen_value(r, depth + 1)).collect()),
        _ => {
            let mut m = BTreeMap::new();
            for _ in 0..r.below(6) {
                let key: String = (0..1 + r.below(12))
                    .map(|_| (b'a' + r.below(26) as u8) as char)
                    .collect();
                m.insert(key, gen_value(r, depth + 1));
            }
            Value::Map(m)
        }
    }
}

#[test]
fn roundtrip_random_values() {
    let mut r = Rng(0x2545_f491_4f6c_dd1d);
    for _ in 0..20_000 {
        let v = gen_value(&mut r, 0);
        let e = encode(&v);
        assert_eq!(decode(&e).expect("规范编码必须可解码"), v);
    }
}

#[test]
fn random_bytes_never_panic_and_accepted_are_canonical() {
    let mut r = Rng(0x9e37_79b9_7f4a_7c15);
    let mut accepted = 0;
    for _ in 0..200_000 {
        let len = r.below(24) as usize;
        let bytes: Vec<u8> = (0..len).map(|_| r.next() as u8).collect();
        if let Ok(v) = decode(&bytes) {
            accepted += 1;
            assert_eq!(encode(&v), bytes);
        }
    }
    assert!(accepted > 0);
}

#[test]
fn limits() {
    // 深度超限
    let mut v = Value::Int(0);
    for _ in 0..40 {
        v = Value::Array(vec![v]);
    }
    assert_eq!(decode(&encode(&v)), Err(DecodeError::TooDeep));
    // 长度超限
    let big = encode(&Value::Bytes(vec![0; 100]));
    assert_eq!(decode_with_limit(&big, 50), Err(DecodeError::TooLarge));
    // 声明长度远超剩余输入
    assert_eq!(
        decode(&[0x5b, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]),
        Err(DecodeError::UnexpectedEnd)
    );
    // 超出 i64 范围
    assert_eq!(
        decode(&[0x1b, 0x80, 0, 0, 0, 0, 0, 0, 0]),
        Err(DecodeError::IntOutOfRange)
    );
}

#[test]
fn digest_field_removed() {
    let mut m = BTreeMap::new();
    m.insert("a".to_string(), Value::Int(1));
    let base = Value::Map(m.clone());
    m.insert("planDigest".to_string(), Value::Bytes(vec![9; 32]));
    let with = Value::Map(m);
    assert_eq!(
        digest_without_field("PreparedPlan", "0.1.0", &with, "planDigest"),
        digest("PreparedPlan", "0.1.0", &base)
    );
    // 对象类型、Schema 版本进入摘要（域分离）
    assert_ne!(
        digest("PreparedPlan", "0.1.0", &base),
        digest("SigningPlan", "0.1.0", &base)
    );
    assert_ne!(
        digest("PreparedPlan", "0.1.0", &base),
        digest("PreparedPlan", "0.2.0", &base)
    );
}
