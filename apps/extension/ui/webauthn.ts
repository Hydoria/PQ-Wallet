// 平台认证器（ADR-004）：登记与断言。挑战值 = 计划摘要。
import { b64, b64url, fromB64, hexToBytes } from '../lib/hex';

export async function platformAuthenticatorAvailable(): Promise<boolean> {
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

/** 登记：返回凭证 ID 与 SPKI 公钥（均为标准 base64），交给签名 Worker 保存（带 MAC）。 */
export async function registerPlatformAuthenticator(): Promise<{ credentialId: string; spki: string }> {
  const c = (await navigator.credentials.create({
    publicKey: {
      rp: { name: 'PQ Wallet' },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'pq-wallet', displayName: 'PQ Wallet' },
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
      timeout: 120_000,
      attestation: 'none',
    },
  })) as PublicKeyCredential | null;
  if (!c) throw new Error('WEBAUTHN_CANCELLED');
  const resp = c.response as AuthenticatorAttestationResponse;
  const pk = resp.getPublicKey();
  if (!pk || resp.getPublicKeyAlgorithm() !== -7) throw new Error('UNSUPPORTED_AUTHENTICATOR_KEY');
  return { credentialId: b64(new Uint8Array(c.rawId)), spki: b64(new Uint8Array(pk)) };
}

/** 断言：挑战值为 32 字节计划摘要。 */
export async function assertWithDigest(credentialIdB64: string, digestHex: string, signal?: AbortSignal) {
  const a = (await navigator.credentials.get({
    signal,
    publicKey: {
      challenge: hexToBytes(digestHex),
      allowCredentials: [{ type: 'public-key', id: fromB64(credentialIdB64) }],
      userVerification: 'required',
      timeout: 120_000,
    },
  })) as PublicKeyCredential | null;
  if (!a) throw new Error('WEBAUTHN_CANCELLED');
  const r = a.response as AuthenticatorAssertionResponse;
  return {
    kind: 'webauthn' as const,
    credentialId: b64url(a.rawId),
    authenticatorData: b64url(r.authenticatorData),
    clientDataJSON: b64url(r.clientDataJSON),
    signature: b64url(r.signature),
  };
}
