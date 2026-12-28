//! Systematic (15,10) RS over GF(256) with primitive polynomial 0x11d.
//! Interpolate the degree <10 polynomial at the missing coordinates.
//! Operates only on ciphertext. The caller authenticates the inputs and output.
use super::*;
fn mul(mut a: u8, mut b: u8) -> u8 {
    let mut x = 0;
    while b != 0 {
        if b & 1 != 0 {
            x ^= a
        }
        b >>= 1;
        a = (a << 1) ^ if a & 128 != 0 { 0x1d } else { 0 };
    }
    x
}
fn inverse(x: u8) -> u8 {
    let mut y = x;
    for _ in 0..6 {
        y = mul(mul(y, y), x)
    }
    mul(y, y)
}
fn interpolate(src: &[(u8, &[u8])], target: u8) -> R<Vec<u8>> {
    check(src.len() == 10)?;
    let mut dst = vec![0; src[0].1.len()];
    for &(i, bytes) in src {
        check(bytes.len() == dst.len())?;
        let mut numerator = 1;
        let mut denominator = 1;
        for &(j, _) in src {
            if i != j {
                numerator = mul(numerator, target ^ j);
                denominator = mul(denominator, i ^ j)
            }
        }
        let weight = mul(numerator, inverse(denominator));
        let table: [u8; 256] = std::array::from_fn(|x| mul(x as u8, weight));
        for (out, x) in dst.iter_mut().zip(bytes) {
            *out ^= table[*x as usize]
        }
    }
    Ok(dst)
}
pub fn encode(v: &mut [Vec<u8>]) -> R<()> {
    check(v.len() == 15)?;
    let (data, parity) = v.split_at_mut(10);
    let src: Vec<_> = data
        .iter()
        .enumerate()
        .map(|(i, b)| (i as u8, b.as_slice()))
        .collect();
    for (i, b) in parity.iter_mut().enumerate() {
        *b = interpolate(&src, (10 + i) as u8)?
    }
    Ok(())
}
pub fn repair(v: &mut [Option<Vec<u8>>], count: usize) -> R<()> {
    check(v.len() == 15 && count <= 15)?;
    for i in 0..count {
        if v[i].is_some() {
            continue;
        }
        let src: Vec<_> = v
            .iter()
            .enumerate()
            .filter_map(|(j, x)| Some((j as u8, x.as_deref()?)))
            .take(10)
            .collect();
        v[i] = Some(interpolate(&src, i as u8)?);
    }
    Ok(())
}
