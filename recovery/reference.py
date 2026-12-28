"""Independent, read-only verifier for the public conformance fixture only."""
import hashlib
import hmac
import pathlib
import struct

from argon2.low_level import hash_secret_raw, Type
import cbor2
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.hashes import SHA256
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from eth_account import Account
from eth_account.hdaccount.mnemonic import Mnemonic, Language


def require(condition):
    if not condition:
        raise ValueError("vector mismatch")


def digest(data):
    return hashlib.sha3_512(data).digest()


def cbor(data):
    return cbor2.dumps(data, canonical=True)


def gf(a, b):
    result = 0
    while b:
        if b & 1:
            result ^= a
        b >>= 1
        a = (a << 1) ^ (0x11D if a & 128 else 0)
    return result


def matrix():
    # Row reduce [V10 | I] independently of Rust's interpolation routine.
    rows = []
    for i in range(15):
        row = [1]
        for _ in range(9):
            row.append(gf(row[-1], i))
        rows.append(row + [int(i == j) for j in range(10)])
    for j in range(10):
        inv = next(n for n in range(1, 256) if gf(n, rows[j][j]) == 1)
        rows[j] = [gf(inv, v) for v in rows[j]]
        for i in range(15):
            if i != j:
                rows[i] = [v ^ gf(rows[i][j], u) for v, u in zip(rows[i], rows[j])]
    return [row[10:] for row in rows[10:]]


def verify(raw):
    expected = ('6effbfae3a1552cbea2cb003ab6c85b3bced63a3397825efe22f722aa79c103b'
                '522fb59bd233dc684c8da2d15d110f88121a712fbd6621182307ff122d7d0f10')
    require(len(raw) == 442368 and digest(raw).hex() == expected)
    magic = 'PQWBK3R1'
    n = int.from_bytes(raw[9:13], 'big')
    header = raw[13:13+n]
    h = digest(header)
    obj = cbor2.loads(header)
    require(cbor(obj) == header and obj['kdf'] == [19, 65536, 3, 1])
    fid = bytes(obj['file_id'])
    p = hash_secret_raw('backup-密码-123456'.encode(), bytes(obj['salt']), 3, 65536, 1, 32, Type.ID)

    def derive(key, label):
        return HKDF(SHA256(), 32, fid, cbor([magic, 1, label])).derive(key)

    def decrypt(key, label, i, data):
        return AESGCM(derive(key, label)).decrypt(i.to_bytes(12, 'big'), data, cbor([magic, h, label, i]))

    for i, offset in enumerate([0, 65536+7*16384, len(raw)-65536]):
        area = raw[offset:offset+65536]
        require(digest(area[:-64]) == area[-64:])
        dek = decrypt(p, 'wrap', i, area[13+n:61+n])
        require(dek == bytes(range(48, 80)))
        length = int.from_bytes(area[61+n:65+n], 'big')
        entropy, meta, info = cbor2.loads(decrypt(dek, 'core', i, area[65+n:65+n+length]))
        require(entropy == bytes(16))
    Account.enable_unaudited_hdwallet_features()
    words = Mnemonic(Language.ENGLISH).to_mnemonic(entropy)
    address = Account.from_mnemonic(words).address
    require(meta['addresses'] == [address])
    shards = []
    for i in range(15):
        off = 65536 + i*16384 + (65536 if i >= 7 else 0)
        slot = raw[off:off+16384]
        require(hmac.compare_digest(hmac.digest(derive(dek,'shard'), h + slot[:-32], 'sha256'), slot[-32:]))
        shards.append(slot[32:-32])
        if i < 10:
            f = decrypt(dek,'data',i,shards[-1])
            if i == 0:
                length = struct.unpack('>H',f[17:19])[0]
                require(digest(f[85:85+length]).hex() == info['digest'])
            else:
                require(f == bytes(4) + b'\xff\xff' + bytes(16298))
    for row, parity in zip(matrix(), shards[10:]):
        value = 0
        for coeff, shard in zip(row, shards):
            table = bytes(gf(coeff, x) for x in range(256))
            value ^= int.from_bytes(shard.translate(table), 'big')
        require(value.to_bytes(16320, 'big') == parity)
    print('Verified public account', address, 'header', h.hex(), 'manifest', info['digest'])


if __name__ == '__main__':
    verify(pathlib.Path('target/public-vector.pqwbackup').read_bytes())
