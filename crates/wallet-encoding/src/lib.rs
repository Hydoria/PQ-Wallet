//! 规范编码 v1（`docs/protocols/规范编码-v1.md`，ADR-003）。
//!
//! - 只允许：整数（64 位有符号范围）、字节串、UTF-8 文本、定长数组、文本键映射、布尔。
//! - 编码：最短头部；映射键按“键的规范编码字节”升序。
//! - 解码：拒绝一切非规范输入；实现上先严格解析，再重新编码与原字节比对。
//! - 摘要：SHA3-256(规范编码(["pqw-digest", 1, objectType, schemaVersion, payload]))。
#![no_std]
extern crate alloc;

use alloc::{collections::BTreeMap, string::String, vec::Vec};
use sha3::{Digest as _, Sha3_256};

/// 当前编码版本。
pub const ENCODING_VERSION: u64 = 1;
/// 最大嵌套深度。
pub const MAX_DEPTH: usize = 32;
/// 未在 Schema 中规定上限时的默认最大编码长度（64 KiB）。
pub const DEFAULT_MAX_ENCODED_BYTES: usize = 64 * 1024;

/// 规范编码 v1 的值模型。映射键为文本；排序在编码时按规范规则完成。
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Value {
    /// 整数，范围为 i64。
    Int(i64),
    Bytes(Vec<u8>),
    Text(String),
    Array(Vec<Value>),
    Map(BTreeMap<String, Value>),
    Bool(bool),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DecodeError {
    /// 输入在值结束前耗尽。
    UnexpectedEnd,
    /// 值之后仍有剩余字节。
    TrailingBytes,
    /// 头部或长度未使用最短编码。
    NonShortest,
    /// 不定长编码（附加信息 31）。
    Indefinite,
    /// 使用了标签（主类型 6）。
    TagNotAllowed,
    /// 浮点、null、undefined 或其他简单值。
    SimpleNotAllowed,
    /// 整数超出 i64 范围。
    IntOutOfRange,
    /// 文本不是有效 UTF-8。
    InvalidUtf8,
    /// 映射键不是文本。
    NonTextKey,
    /// 映射键重复。
    DuplicateKey,
    /// 映射键未按规范顺序排列。
    UnsortedKeys,
    /// 嵌套超过 MAX_DEPTH。
    TooDeep,
    /// 超过允许的最大编码长度。
    TooLarge,
    /// 附加信息 28–30 为保留值。
    Reserved,
}

/// 摘要：`value` 为 32 字节，算法由 `encoding_version` 决定（v1 = SHA3-256）。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Digest {
    pub encoding_version: u64,
    pub value: [u8; 32],
}

fn head(out: &mut Vec<u8>, major: u8, n: u64) {
    let m = major << 5;
    if n < 24 {
        out.push(m | n as u8);
    } else if n <= 0xff {
        out.push(m | 24);
        out.push(n as u8);
    } else if n <= 0xffff {
        out.push(m | 25);
        out.extend_from_slice(&(n as u16).to_be_bytes());
    } else if n <= 0xffff_ffff {
        out.push(m | 26);
        out.extend_from_slice(&(n as u32).to_be_bytes());
    } else {
        out.push(m | 27);
        out.extend_from_slice(&n.to_be_bytes());
    }
}

fn encode_into(v: &Value, out: &mut Vec<u8>) {
    match v {
        Value::Int(i) if *i >= 0 => head(out, 0, *i as u64),
        Value::Int(i) => head(out, 1, (-1 - *i) as u64),
        Value::Bytes(b) => {
            head(out, 2, b.len() as u64);
            out.extend_from_slice(b);
        }
        Value::Text(s) => {
            head(out, 3, s.len() as u64);
            out.extend_from_slice(s.as_bytes());
        }
        Value::Array(a) => {
            head(out, 4, a.len() as u64);
            for x in a {
                encode_into(x, out);
            }
        }
        Value::Map(m) => {
            // 按键的规范编码字节排序（短键在前，同长按字节序）。
            let mut items: Vec<(Vec<u8>, &Value)> = m
                .iter()
                .map(|(k, v)| {
                    let mut kb = Vec::with_capacity(k.len() + 9);
                    head(&mut kb, 3, k.len() as u64);
                    kb.extend_from_slice(k.as_bytes());
                    (kb, v)
                })
                .collect();
            items.sort_by(|a, b| a.0.cmp(&b.0));
            head(out, 5, items.len() as u64);
            for (kb, v) in items {
                out.extend_from_slice(&kb);
                encode_into(v, out);
            }
        }
        Value::Bool(false) => out.push(0xf4),
        Value::Bool(true) => out.push(0xf5),
    }
}

/// 规范编码。
pub fn encode(v: &Value) -> Vec<u8> {
    let mut out = Vec::new();
    encode_into(v, &mut out);
    out
}

struct Reader<'a> {
    buf: &'a [u8],
    pos: usize,
}

impl<'a> Reader<'a> {
    fn take(&mut self, n: usize) -> Result<&'a [u8], DecodeError> {
        let end = self.pos.checked_add(n).ok_or(DecodeError::UnexpectedEnd)?;
        if end > self.buf.len() {
            return Err(DecodeError::UnexpectedEnd);
        }
        let s = &self.buf[self.pos..end];
        self.pos = end;
        Ok(s)
    }

    /// 读取头部，返回 (主类型, 参数)；检查最短编码与保留值。
    fn head(&mut self) -> Result<(u8, u64), DecodeError> {
        let b = self.take(1)?[0];
        let major = b >> 5;
        let info = b & 0x1f;
        let n = match info {
            0..=23 => info as u64,
            24 => {
                let v = self.take(1)?[0] as u64;
                if v < 24 {
                    return Err(DecodeError::NonShortest);
                }
                v
            }
            25 => {
                let s = self.take(2)?;
                let v = u16::from_be_bytes([s[0], s[1]]) as u64;
                if v <= 0xff {
                    return Err(DecodeError::NonShortest);
                }
                v
            }
            26 => {
                let s = self.take(4)?;
                let v = u32::from_be_bytes([s[0], s[1], s[2], s[3]]) as u64;
                if v <= 0xffff {
                    return Err(DecodeError::NonShortest);
                }
                v
            }
            27 => {
                let s = self.take(8)?;
                let mut a = [0u8; 8];
                a.copy_from_slice(s);
                let v = u64::from_be_bytes(a);
                if v <= 0xffff_ffff {
                    return Err(DecodeError::NonShortest);
                }
                v
            }
            28..=30 => return Err(DecodeError::Reserved),
            _ => return Err(DecodeError::Indefinite),
        };
        Ok((major, n))
    }

    fn len(&self, n: u64) -> Result<usize, DecodeError> {
        let n = usize::try_from(n).map_err(|_| DecodeError::TooLarge)?;
        if n > self.buf.len() - self.pos {
            // 长度声明超过剩余输入，直接拒绝，避免按声明值预分配内存。
            return Err(DecodeError::UnexpectedEnd);
        }
        Ok(n)
    }

    fn value(&mut self, depth: usize) -> Result<Value, DecodeError> {
        if depth > MAX_DEPTH {
            return Err(DecodeError::TooDeep);
        }
        let first = *self.buf.get(self.pos).ok_or(DecodeError::UnexpectedEnd)?;
        if first >> 5 == 7 {
            self.pos += 1;
            return match first {
                0xf4 => Ok(Value::Bool(false)),
                0xf5 => Ok(Value::Bool(true)),
                0xff => Err(DecodeError::Indefinite),
                _ => Err(DecodeError::SimpleNotAllowed),
            };
        }
        let (major, n) = self.head()?;
        match major {
            0 => i64::try_from(n)
                .map(Value::Int)
                .map_err(|_| DecodeError::IntOutOfRange),
            1 => {
                let m = i64::try_from(n).map_err(|_| DecodeError::IntOutOfRange)?;
                Ok(Value::Int(-1 - m))
            }
            2 => {
                let l = self.len(n)?;
                Ok(Value::Bytes(self.take(l)?.to_vec()))
            }
            3 => {
                let l = self.len(n)?;
                let s =
                    core::str::from_utf8(self.take(l)?).map_err(|_| DecodeError::InvalidUtf8)?;
                Ok(Value::Text(String::from(s)))
            }
            4 => {
                let l = self.len(n)?;
                let mut a = Vec::with_capacity(l);
                for _ in 0..l {
                    a.push(self.value(depth + 1)?);
                }
                Ok(Value::Array(a))
            }
            5 => {
                let l = self.len(n)?;
                let mut m = BTreeMap::new();
                let mut prev: Option<&'a [u8]> = None;
                for _ in 0..l {
                    let kstart = self.pos;
                    let (kmaj, kn) = self.head()?;
                    if kmaj != 3 {
                        return Err(DecodeError::NonTextKey);
                    }
                    let kl = self.len(kn)?;
                    let kbytes = self.take(kl)?;
                    let kenc = &self.buf[kstart..self.pos];
                    if let Some(p) = prev {
                        match p.cmp(kenc) {
                            core::cmp::Ordering::Less => {}
                            core::cmp::Ordering::Equal => return Err(DecodeError::DuplicateKey),
                            core::cmp::Ordering::Greater => return Err(DecodeError::UnsortedKeys),
                        }
                    }
                    prev = Some(kenc);
                    let k = core::str::from_utf8(kbytes).map_err(|_| DecodeError::InvalidUtf8)?;
                    let v = self.value(depth + 1)?;
                    m.insert(String::from(k), v);
                }
                Ok(Value::Map(m))
            }
            6 => Err(DecodeError::TagNotAllowed),
            _ => Err(DecodeError::SimpleNotAllowed),
        }
    }
}

/// 严格解码；`max_len` 为该对象类型允许的最大编码长度。
pub fn decode_with_limit(input: &[u8], max_len: usize) -> Result<Value, DecodeError> {
    if input.len() > max_len {
        return Err(DecodeError::TooLarge);
    }
    let mut r = Reader { buf: input, pos: 0 };
    let v = r.value(0)?;
    if r.pos != input.len() {
        return Err(DecodeError::TrailingBytes);
    }
    // 纵深防御：重新编码必须与输入逐字节一致。
    if encode(&v) != input {
        return Err(DecodeError::NonShortest);
    }
    Ok(v)
}

/// 严格解码，使用默认长度上限。
pub fn decode(input: &[u8]) -> Result<Value, DecodeError> {
    decode_with_limit(input, DEFAULT_MAX_ENCODED_BYTES)
}

/// 构造摘要输入（规范编码后的字节）。
pub fn digest_input(object_type: &str, schema_version: &str, payload: &Value) -> Vec<u8> {
    encode(&Value::Array(alloc::vec![
        Value::Text(String::from("pqw-digest")),
        Value::Int(ENCODING_VERSION as i64),
        Value::Text(String::from(object_type)),
        Value::Text(String::from(schema_version)),
        payload.clone(),
    ]))
}

/// 计算摘要。若对象含自身摘要字段（Schema 的 `x-digest-field`），调用方先移除该字段。
pub fn digest(object_type: &str, schema_version: &str, payload: &Value) -> Digest {
    let h = Sha3_256::digest(digest_input(object_type, schema_version, payload));
    let mut value = [0u8; 32];
    value.copy_from_slice(&h);
    Digest {
        encoding_version: ENCODING_VERSION,
        value,
    }
}

/// 从映射中移除摘要字段后计算摘要。
pub fn digest_without_field(
    object_type: &str,
    schema_version: &str,
    payload: &Value,
    digest_field: &str,
) -> Digest {
    match payload {
        Value::Map(m) => {
            let mut m = m.clone();
            m.remove(digest_field);
            digest(object_type, schema_version, &Value::Map(m))
        }
        other => digest(object_type, schema_version, other),
    }
}

const CROCKFORD: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/// 短指纹：摘要前 80 位的 Crockford Base32，16 个字符按 4 位分组，例如 `DWZH-M41E-Y7DZ-X2MZ`。
pub fn fingerprint(d: &Digest) -> String {
    let mut bits: u128 = 0;
    for b in &d.value[..10] {
        bits = (bits << 8) | *b as u128;
    }
    let mut s = String::with_capacity(19);
    for i in 0..16 {
        if i > 0 && i % 4 == 0 {
            s.push('-');
        }
        let idx = ((bits >> (5 * (15 - i))) & 31) as usize;
        s.push(CROCKFORD[idx] as char);
    }
    s
}
