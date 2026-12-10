//! 权威向量：tests/vectors/canonical-encoding/v1.json（5 正 10 反）。
#![allow(clippy::unwrap_used)]
use wallet_encoding::*;

fn vectors() -> serde_json::Value {
    let path = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/vectors/canonical-encoding/v1.json"
    );
    serde_json::from_str(&std::fs::read_to_string(path).expect("缺少向量文件"))
        .expect("向量文件格式错误")
}

#[test]
fn positive_vectors() {
    let v = vectors();
    assert_eq!(v["encodingVersion"], 1);
    for t in v["positive"].as_array().unwrap() {
        let name = t["name"].as_str().unwrap();
        let payload = hex::decode(t["payload_cbor"].as_str().unwrap()).unwrap();
        let value = decode(&payload).unwrap_or_else(|e| panic!("{name}: 解码失败 {e:?}"));
        assert_eq!(encode(&value), payload, "{name}: 往返不一致");
        let ot = t["objectType"].as_str().unwrap();
        let sv = t["schemaVersion"].as_str().unwrap();
        assert_eq!(
            hex::encode(digest_input(ot, sv, &value)),
            t["digest_input_cbor"].as_str().unwrap(),
            "{name}: 摘要输入"
        );
        let d = digest(ot, sv, &value);
        assert_eq!(
            hex::encode(d.value),
            t["sha3_256"].as_str().unwrap(),
            "{name}: 摘要"
        );
        assert_eq!(
            fingerprint(&d),
            t["fingerprint"].as_str().unwrap(),
            "{name}: 指纹"
        );
    }
}

#[test]
fn negative_vectors() {
    for t in vectors()["negative"].as_array().unwrap() {
        let name = t["name"].as_str().unwrap();
        let bytes = hex::decode(t["cbor"].as_str().unwrap()).unwrap();
        assert!(decode(&bytes).is_err(), "{name}: 应被拒绝");
    }
}
