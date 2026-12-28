use super::*;
use hmac::{Hmac, Mac};
use records::num;
use sha2::Sha256;
const AREA: usize = 65536;
const SLOT: usize = 16384;
const TAG: &[u8] = b"PQWSHR31";
type Key = Zeroizing<[u8; 32]>;
#[derive(serde::Deserialize, serde::Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
struct Header {
    revision: u8,
    suite: u8,
    app: String,
    file_id: [u8; 16],
    salt: [u8; 32],
    kdf: [u32; 4],
    g: usize,
    s: usize,
    n: usize,
    m: usize,
    hint: String,
    address: String,
}
const KDF: [u32; 4] = [19, 65536, 3, 1];
impl Header {
    fn len(&self) -> usize {
        AREA * 3 + self.g * 15 * SLOT
    }
    fn offset(&self, i: usize) -> usize {
        AREA + i * SLOT + if i >= self.g * 15 / 2 { AREA } else { 0 }
    }
    fn wrap(&self, p: &str) -> R<Key> {
        let mut key = Zeroizing::new([0; 32]);
        let params = argon2::Params::new(KDF[1], KDF[2], KDF[3], Some(32)).map_err(|_| BAD)?;
        argon2::Argon2::new(argon2::Algorithm::Argon2id, argon2::Version::V0x13, params)
            .hash_password_into(p.as_bytes(), &self.salt, key.as_mut())
            .map_err(|_| AUTH)?;
        self.derive(&key[..], "wrap")
    }
    fn derive(&self, x: &[u8], label: &str) -> R<Key> {
        let mut k = Zeroizing::new([0; 32]);
        hkdf::Hkdf::<Sha256>::new(Some(&self.file_id), x)
            .expand(&pack(&json!([MAGIC, 1, label]))?, k.as_mut())
            .map_err(|_| BAD)?;
        Ok(k)
    }
}
fn crypt(
    key: &Key,
    h: &[u8],
    label: &str,
    i: usize,
    msg: &[u8],
    seal: bool,
) -> R<Zeroizing<Vec<u8>>> {
    let mut n = [0; 12];
    n[4..].copy_from_slice(&(i as u64).to_be_bytes());
    let nonce = Nonce::from(n);
    let aad = encode(&V::Array(vec![
        V::Text(MAGIC.into()),
        V::Bytes(h.to_vec()),
        V::Text(label.into()),
        V::Int(i as i64),
    ]));
    let c = Aes256Gcm::new_from_slice(key.as_ref()).map_err(|_| BAD)?;
    let pl = Payload { msg, aad: &aad };
    if seal {
        c.encrypt(&nonce, pl)
    } else {
        c.decrypt(&nonce, pl)
    }
    .map(Zeroizing::new)
    .map_err(|_| AUTH)
}
fn mac(k: &Key, h: &[u8], s: &[u8]) -> R<Hmac<Sha256>> {
    let mut a = Hmac::<Sha256>::new_from_slice(k.as_ref()).map_err(|_| BAD)?;
    a.update(h);
    a.update(s);
    Ok(a)
}
pub fn write(b: &Backup, p: &str, hint: &str, public: bool, r: &[u8]) -> R<Vec<u8>> {
    b.validate()?;
    let (frames, m, info) = records::build(&b.data)?;
    let n = frames.len();
    let header = Header {
        revision: 1,
        suite: 1,
        app: env!("CARGO_PKG_VERSION").into(),
        file_id: r[..16].try_into().map_err(|_| BAD)?,
        salt: r[16..48].try_into().map_err(|_| BAD)?,
        kdf: KDF,
        g: n.div_ceil(10),
        s: 15,
        n,
        m,
        hint: hint.to_owned(),
        address: if public {
            b.meta["addresses"][0].as_str().ok_or(BAD)?.to_owned()
        } else {
            String::new()
        },
    };
    let raw = pack(&json!(header))?;
    size(raw.len() <= 4096)?;
    let h = hash(&raw);
    let dek = &r[48..];
    let wrap = header.wrap(p)?;
    let core = header.derive(dek, "core")?;
    let data = header.derive(dek, "data")?;
    let shard = header.derive(dek, "shard")?;
    let entropy = if let Some(u) = &b.vault {
        bip39::Mnemonic::parse_normalized(&u.mnemonic_for_backup())
            .map_err(|_| BAD)?
            .to_entropy()
    } else {
        vec![]
    };
    let mut obj = V::Array(vec![V::Bytes(entropy), val(&b.meta, 0)?, val(&info, 0)?]);
    let secret = Zeroizing::new(encode(&obj));
    if let V::Array(a) = &mut obj
        && let V::Bytes(e) = &mut a[0]
    {
        zeroize::Zeroize::zeroize(e)
    }
    size(secret.len() <= 60 * 1024 && raw.len() + secret.len() + 145 <= AREA)?;
    let mut out = vec![0; header.len()];
    for (i, o) in [0, AREA + header.g * 15 / 2 * SLOT, header.len() - AREA]
        .into_iter()
        .enumerate()
    {
        let mut area = MAGIC.as_bytes().to_vec();
        area.push(i as u8);
        area.extend((raw.len() as u32).to_be_bytes());
        area.extend(&raw);
        area.extend_from_slice(&crypt(&wrap, &h, "wrap", i, dek, true)?);
        let ct = crypt(&core, &h, "core", i, &secret, true)?;
        area.extend((ct.len() as u32).to_be_bytes());
        area.extend_from_slice(&ct);
        area.resize(AREA - 64, 0);
        area.extend(hash(&area));
        out[o..o + AREA].copy_from_slice(&area);
    }
    let pad = records::dummy();
    for g in 0..header.g {
        let mut v = vec![vec![0; SLOT - 64]; 15];
        for (s, x) in v.iter_mut().take(10).enumerate() {
            let i = g * 10 + s;
            *x = crypt(&data, &h, "data", i, frames.get(i).unwrap_or(&pad), true)?.to_vec();
        }
        stripe::encode(&mut v)?;
        for (s, x) in v.iter().enumerate() {
            let o = header.offset(s * header.g + g);
            let a = &mut out[o..o + SLOT];
            a[..8].copy_from_slice(TAG);
            a[8..24].copy_from_slice(&header.file_id);
            a[24..28].copy_from_slice(&(g as u32).to_be_bytes());
            a[28] = s as u8;
            a[32..SLOT - 32].copy_from_slice(x);
            let tag = mac(&shard, &h, &a[..SLOT - 32])?.finalize().into_bytes();
            a[SLOT - 32..].copy_from_slice(&tag);
        }
    }
    Ok(out)
}
struct Area<'a> {
    i: usize,
    h: Header,
    raw: &'a [u8],
    wrap: &'a [u8],
    core: &'a [u8],
    good: bool,
}
fn area(a: &[u8]) -> R<Area<'_>> {
    size(a.len() >= 13)?;
    let n = num(&a[9..]);
    let i = a[8] as usize;
    size(n <= 4096 && a.len() >= 61 + n && i < 3)?;
    let raw = &a[13..13 + n];
    let h: Header = serde_json::from_value(unpack(raw)?).map_err(|_| BAD)?;
    size(h.n <= records::MAX && h.m > 0 && h.m <= h.n)?;
    check(
        h.revision == 1
            && h.suite == 1
            && h.kdf == KDF
            && h.s == 15
            && h.g == h.n.div_ceil(10)
            && hint_ok(&h.hint),
    )?;
    let tail = &a[61 + n..];
    let core = if tail.len() >= 4 && num(tail) <= 60 * 1024 + 16 && num(tail) + n + 129 <= AREA {
        tail.get(4..4 + num(tail)).unwrap_or_default()
    } else {
        &[]
    };
    Ok(Area {
        i,
        h,
        raw,
        wrap: &a[13 + n..61 + n],
        core,
        good: a.len() >= AREA && hash(&a[..AREA - 64]) == a[AREA - 64..AREA],
    })
}
fn areas(raw: &[u8]) -> R<Vec<Area<'_>>> {
    size(raw.len() <= LIMIT)?;
    let mut v = vec![];
    for (i, _) in raw
        .windows(8)
        .enumerate()
        .filter(|(_, s)| *s == MAGIC.as_bytes())
        .take(32)
    {
        if let Ok(a) = area(&raw[i..]) {
            v.push(a);
            size(v.len() <= 3)?
        }
    }
    check(!v.is_empty())?;
    Ok(v)
}
pub fn inspect(raw: &[u8]) -> R<String> {
    let v = areas(raw)?;
    if v.iter().any(|x| x.raw != v[0].raw) {
        return Err(CONFLICT);
    }
    Ok(json!({"hint":v[0].h.hint,"id":hex::encode(v[0].h.file_id),"suite":1,"revision":1,"app":v[0].h.app,"address":v[0].h.address,"copies":v.len()}).to_string())
}
pub fn read(raw: &[u8], p: &str) -> R<Backup> {
    let v = areas(raw)?;
    let mut found = None;
    let mut valid_wraps = Vec::new();
    for (j, a) in v.iter().enumerate() {
        if v[..j].iter().any(|x| x.raw == a.raw) {
            continue;
        }
        let h = hash(a.raw);
        let wrap = a.h.wrap(p)?;
        for x in v.iter().filter(|x| x.raw == a.raw) {
            if let Ok(k) = crypt(&wrap, &h, "wrap", x.i, x.wrap, false) {
                if let Some((prior, ref dek)) = found
                    && (prior != a.raw || dek != &k)
                {
                    return Err(CONFLICT);
                }
                valid_wraps.push(x.wrap);
                found = Some((a.raw, k));
            }
        }
    }
    let (header, dek) = found.ok_or(AUTH)?;
    let h = hash(header);
    let a = v.iter().find(|x| x.raw == header).ok_or(AUTH)?;
    let head = &a.h;
    let core = head.derive(&dek, "core")?;
    let mut secret = None;
    let mut good = 0;
    let mut copies = [false; 3];
    for x in v.iter().filter(|x| x.raw == header) {
        if let Ok(bytes) = crypt(&core, &h, "core", x.i, x.core, false) {
            if secret.as_ref().is_some_and(|old| old != &bytes) {
                return Err(CONFLICT);
            }
            secret = Some(bytes);
            if x.good && !copies[x.i] && valid_wraps.contains(&x.wrap) {
                good += 1;
                copies[x.i] = true;
            }
        }
    }
    let mut b = Backup {
        vault: None,
        meta: json!({"scope":"data"}),
        data: empty(),
        repaired: 3 - good + usize::from(raw.len() != head.len()),
    };
    let mut info = J::Null;
    if let Some(s) = secret {
        let V::Array(mut fields) = decode_with_limit(&s, 60 * 1024).map_err(|_| BAD)? else {
            return Err(BAD);
        };
        check(fields.len() == 3)?;
        let V::Bytes(e) = fields.remove(0) else {
            return Err(BAD);
        };
        let e = Zeroizing::new(e);
        if !e.is_empty() {
            check(matches!(e.len(), 16 | 32))?;
            b.vault = Some(UnlockedVault::from_mnemonic(
                Mnemonic::from_entropy(&e).map_err(|_| BAD)?,
            ))
        }
        b.meta = unpack(&encode(&fields[0]))?;
        info = unpack(&encode(&fields[1]))?;
        check((b.meta["scope"] == "data") == b.vault.is_none())?;
        if !head.address.is_empty() && b.meta["addresses"][0] != head.address {
            return Err(CONFLICT);
        }
    }
    let data = head.derive(&dek, "data")?;
    let shard = head.derive(&dek, "shard")?;
    let mut slots = vec![None; head.g * 15];
    for (o, _) in raw
        .windows(8)
        .enumerate()
        .filter(|(_, s)| *s == TAG)
        .take(16384)
    {
        let Some(x) = raw.get(o..o + SLOT) else { break };
        let g = num(&x[24..]);
        let s = x[28] as usize;
        if x[8..24] != head.file_id || g >= head.g || s >= 15 || x[29..32] != [0; 3] {
            continue;
        }
        let payload = &x[32..SLOT - 32];
        if mac(&shard, &h, &x[..SLOT - 32])?
            .verify_slice(&x[SLOT - 32..])
            .is_err()
        {
            if s >= 10 || crypt(&data, &h, "data", g * 10 + s, payload, false).is_err() {
                continue;
            }
            b.repaired += 1;
        }
        if head.offset(s * head.g + g) != o {
            b.repaired += 1
        }
        let entry = &mut slots[g * 15 + s];
        if entry.as_ref().is_some_and(|old: &Vec<u8>| old != payload) {
            return Err(CONFLICT);
        }
        *entry = Some(payload.to_vec());
    }
    let mut parts = vec![None; head.n];
    for (g, stripe) in slots.chunks_mut(15).enumerate() {
        let lost = stripe.iter().filter(|x| x.is_none()).count();
        b.repaired += lost;
        if (1..=5).contains(&lost) {
            stripe::repair(stripe, 10)?
        }
        for (s, x) in stripe.iter().take(10).enumerate() {
            if let Some(ct) = x {
                let i = g * 10 + s;
                let f = crypt(&data, &h, "data", i, ct, false)?;
                if i < head.n {
                    parts[i] = Some(f.to_vec())
                } else {
                    check(*f == records::dummy())?
                }
            }
        }
    }
    if b.vault.is_none() && parts.iter().skip(head.m).all(Option::is_none) {
        return Err(AUTH);
    }
    records::recover(&mut b, parts, head.m, &info)?;
    b.validate()?;
    Ok(b)
}
