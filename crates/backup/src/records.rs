use super::*;
use ruzstd::{
    decoding::StreamingDecoder,
    encoding::{CompressionLevel, compress_to_vec},
};
use std::io::Read;
pub const FRAME: usize = 16304;
const PART: usize = FRAME - 85;
pub const MAX: usize = ((LIMIT - 3 * 65536) / (15 * 16384)) * 10;
pub fn dummy() -> Vec<u8> {
    let mut b = vec![0; FRAME];
    b[4..6].fill(255);
    b
}
fn frames(out: &mut Vec<Vec<u8>>, id: usize, t: usize, b: &[u8]) -> R<()> {
    let digest = hash(b);
    let n = b.len().div_ceil(PART);
    size(out.len() + n <= MAX)?;
    for (i, s) in b.chunks(PART).enumerate() {
        let z = if t != 0 && s.len() > 128 {
            compress_to_vec(s, CompressionLevel::Fastest)
        } else {
            vec![]
        };
        let compressed = !z.is_empty() && z.len() < s.len();
        let payload = if compressed { &z[..] } else { s };
        let mut f = Vec::with_capacity(FRAME);
        f.extend((id as u32).to_be_bytes());
        f.extend((t as u16).to_be_bytes());
        f.extend(1u16.to_be_bytes());
        f.extend((i as u32).to_be_bytes());
        f.extend((n as u32).to_be_bytes());
        f.push(compressed as u8);
        f.extend((s.len() as u16).to_be_bytes());
        f.extend((payload.len() as u16).to_be_bytes());
        f.extend(&digest);
        f.extend(payload);
        f.resize(FRAME, 0);
        out.push(f);
    }
    Ok(())
}
pub fn build(data: &J) -> R<(Vec<Vec<u8>>, usize, J)> {
    // Small address books get one contact per record. Bound the cost of
    // fixed-size frames as lists grow. Keep old near-limit files migratable.
    match build_records(data, false) {
        Err(BIG) => build_records(data, true),
        result => result,
    }
}
fn build_records(data: &J, compact: bool) -> R<(Vec<Vec<u8>>, usize, J)> {
    let mut body = vec![];
    let mut index = vec![];
    let mut total = 0;
    for (t, k) in TYPES.iter().enumerate().skip(1) {
        let items = data[k].as_array().ok_or(BAD)?;
        let batch_size = match *k {
            "accounts" | "safeVaults" if !compact => 1,
            "recipients" if !compact => items.len().div_ceil(128).clamp(1, 32),
            _ => 64,
        };
        for batch in items.chunks(batch_size) {
            let b = pack(&J::Array(batch.to_vec()))?;
            total += b.len();
            size(total <= LIMIT / 2)?;
            let id = index.len() + 1;
            index.push(json!([
                id,
                t,
                1,
                body.len(),
                b.len().div_ceil(PART),
                b.len(),
                hex::encode(hash(&b)),
                batch.len()
            ]));
            frames(&mut body, id, t, &b)?;
        }
    }
    let manifest = pack(
        &json!({"records":index,"excluded":["rpc","explorer","sessions","externalKeys","history","apiKeys"]}),
    )?;
    size(total + manifest.len() <= LIMIT / 2)?;
    let mut out = vec![];
    frames(&mut out, 0, 0, &manifest)?;
    let m = out.len();
    size(m + body.len() <= MAX)?;
    out.append(&mut body);
    Ok((
        out,
        m,
        json!({"digest":hex::encode(hash(&manifest)),"count":index.len()}),
    ))
}
pub fn num(b: &[u8]) -> usize {
    u32::from_be_bytes([b[0], b[1], b[2], b[3]]) as usize
}
fn short(b: &[u8]) -> usize {
    u16::from_be_bytes([b[0], b[1]]) as usize
}
fn append(b: &mut Vec<u8>, f: &[u8]) -> R<()> {
    let l = short(&f[17..]);
    let n = short(&f[19..]);
    size(l > 0 && l <= PART && n > 0 && n <= PART)?;
    check(f[85 + n..].iter().all(|x| *x == 0))?;
    let s = &f[85..85 + n];
    match f[16] {
        0 if n == l => b.extend(s),
        1 if f[4..6] != [0, 0] => {
            let mut decoder =
                StreamingDecoder::new_with_max_window_size(s, 1 << 20).map_err(|_| BAD)?;
            let r = decoder
                .by_ref()
                .take(l as u64 + 1)
                .read_to_end(b)
                .map_err(|_| BAD)?;
            check(r == l && decoder.into_inner().is_empty())?;
        }
        _ => return Err(BAD),
    }
    Ok(())
}
pub fn recover(b: &mut Backup, parts: Vec<Option<Vec<u8>>>, m: usize, info: &J) -> R<()> {
    let mut index = None;
    let mut seen = std::collections::BTreeSet::new();
    let mut total = 0;
    let mut incomplete = false;
    for (start, first) in parts.iter().enumerate() {
        let Some(f) = first else {
            incomplete = true;
            continue;
        };
        let id = num(f);
        let t = short(&f[4..]);
        let n = num(&f[12..]);
        let j = num(&f[8..]);
        check(
            t < TYPES.len()
                && short(&f[6..]) == 1
                && n <= parts.len()
                && j < n
                && j <= start
                && (start < m) == (id == 0)
                && (t == 0) == (id == 0),
        )?;
        if j != 0 {
            continue;
        }
        let seq = parts.get(start..start + n).ok_or(BAD)?;
        if seq.iter().any(Option::is_none) {
            continue;
        }
        let mut raw = vec![];
        for (i, x) in seq.iter().flatten().enumerate() {
            check(
                x[..8] == f[..8]
                    && num(&x[8..]) == i
                    && num(&x[12..]) == n
                    && x[21..85] == f[21..85],
            )?;
            append(&mut raw, x)?;
        }
        total += raw.len();
        size(total <= LIMIT / 2)?;
        check(hash(&raw) == f[21..85] && seen.insert(id))?;
        let v = unpack(&raw)?;
        if id == 0 {
            check(start == 0 && n == m)?;
            let rows = v["records"].as_array().ok_or(BAD)?;
            size(rows.len() <= MAX)?;
            if !info.is_null() {
                check(info["digest"] == hex::encode(hash(&raw)) && info["count"] == rows.len())?;
            }
            index = Some(rows.clone());
        } else {
            let batch = v.as_array().ok_or(BAD)?;
            size(!batch.is_empty() && batch.len() <= 64)?;
            if let Some(rows) = &index {
                check(
                    rows.get(id - 1)
                        == Some(&json!([
                            id,
                            t,
                            1,
                            start - m,
                            n,
                            raw.len(),
                            hex::encode(hash(&raw)),
                            batch.len()
                        ])),
                )?;
            }
            b.data[TYPES[t]]
                .as_array_mut()
                .ok_or(BAD)?
                .extend(batch.iter().cloned());
        }
    }
    let gaps = b.data["gaps"].as_array_mut().ok_or(BAD)?;
    if let Some(rows) = index {
        for (i, r) in rows.iter().enumerate() {
            if !seen.contains(&(i + 1)) {
                gaps.push(json!({"id":i+1,"type":r[1],"missing":r[7]}))
            }
        }
        check(incomplete || seen.len() == rows.len() + 1)?;
    } else {
        gaps.push(json!({"manifest":"missing","missing":"unknown"}))
    }
    if b.vault.is_none() && gaps.is_empty() {
        gaps.push(json!({"core":"missing"}))
    }
    Ok(())
}
