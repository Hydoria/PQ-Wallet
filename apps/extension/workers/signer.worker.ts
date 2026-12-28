// 签名 Worker（架构 §3，ADR-004）：唯一持有解锁会话的上下文，运行 Rust 核心（WASM）。
// - 只接受 offscreen 宿主转发的请求（宿主只接受后台 Service Worker）；
// - 会话空闲超时自动锁定；锁定即释放 WASM 内的 Session（内存中的秘密由 Rust zeroize）；
// - 签名前的批准核验（WebAuthn 或密码回退）全部在 Rust 签名器内完成，本文件不做安全判断。
import { coreError, loadCore, type Core } from '../lib/core';
import { b64, fromB64 } from '../lib/hex';

// chrome.runtime 消息按 JSON 传递，字节字段一律用 base64 字符串。

type SessionT = import('../wasm-pkg/bindings_wasm.js').Session;

let core: Core | null = null;
let session: SessionT | null = null;
let sessionId: string | undefined;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let idleMs = 15 * 60_000;

// Argon2id 参数（KdfParams::DEFAULT；最终值由 S06 决定）
const KDF = { m: 64 * 1024, t: 3, p: 1 };

function lock(notify = true) {
  const previous = sessionId;
  sessionId = undefined;
  session?.free();
  session = null;
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = null;
  if (notify && previous) (self as unknown as Worker).postMessage({ event: 'locked', sessionId: previous });
}

let lastActivity = 0;

function scheduleLock() {
  if (idleTimer) clearTimeout(idleTimer);
  const remaining = idleMs - (Date.now() - lastActivity);
  if (remaining <= 0) lock();
  else idleTimer = setTimeout(lock, remaining);
}

function touch() {
  lastActivity = Date.now();
  scheduleLock();
}

function rand(n: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(n));
}

function need(expected: unknown): SessionT {
  if (!session || !sessionId || sessionId !== expected) throw new Error('LOCKED');
  touch();
  return session;
}

async function handle(m: any): Promise<object> {
  core ??= await loadCore();
  switch (m.op) {
    case 'status':
      return { sessionId, unlocked: !!session, hasAuthenticator: session?.has_authenticator() ?? false };
    case 'create': {
      const c = core.vault_create(m.password, rand(60), KDF.m, KDF.t, KDF.p);
      const out = { vault: b64(c.vault), mnemonic: c.mnemonic };
      c.free();
      return out;
    }
    case 'import':
      return { vault: b64(core.vault_import(m.phrase, m.password, rand(28), KDF.m, KDF.t, KDF.p)) };
    case 'changePassword': {
      const vault = b64(core.vault_change_password(fromB64(m.vault), m.oldPassword, m.newPassword, rand(28), KDF.m, KDF.t, KDF.p));
      lock(); // 成功改密即销毁旧密码批准会话，即使随后持久化失败也不能继续使用旧会话
      return { vault };
    }
    case 'unlock': {
      const previous = sessionId;
      lock(false);
      if (typeof m.idleMs === 'number' && m.idleMs >= 60_000 && m.idleMs <= 4 * 3600_000) idleMs = m.idleMs;
      try {
        session = core.Session.unlock(fromB64(m.vault), m.password, m.authRecord ? fromB64(m.authRecord) : new Uint8Array());
      } catch (error) {
        if (previous) (self as unknown as Worker).postMessage({ event: 'locked', sessionId: previous });
        throw error;
      }
      sessionId = crypto.randomUUID();
      touch();
      return { sessionId, unlocked: true, hasAuthenticator: session.has_authenticator() };
    }
    case 'setIdle':
      if (!Number.isInteger(m.idleMs) || m.idleMs < 60_000 || m.idleMs > 4 * 3600_000) throw new Error('BAD_IDLE');
      idleMs = m.idleMs;
      if (session) scheduleLock();
      return { unlocked: !!session };
    case 'lock':
      lock();
      return { unlocked: false };
    case 'addresses': {
      const s = need(m.sessionId);
      const idx: number[] = Array.isArray(m.indices) ? m.indices.slice(0, 50) : [0];
      return { addresses: idx.map((i) => s.evm_address(i)) };
    }
    case 'register': {
      const s = need(m.sessionId);
      const rec = s.register_authenticator(m.password, fromB64(m.credentialId), fromB64(m.spki), m.origin);
      return { authRecord: b64(rec) };
    }
    case 'markUsed': {
      const s = need(m.sessionId);
      for (const d of m.digests ?? []) s.mark_used(d);
      return { ok: true };
    }
    case 'signTx': {
      const s = need(m.sessionId);
      const raw = s.sign_evm_transaction(JSON.stringify(m.plan), JSON.stringify(m.approval), BigInt(m.now));
      return { raw, authRecord: b64(s.authenticator_record()) };
    }
    case 'signMessage': {
      const s = need(m.sessionId);
      const signature = s.sign_evm_message(JSON.stringify(m.plan), JSON.stringify(m.approval), BigInt(m.now));
      return { signature, authRecord: b64(s.authenticator_record()) };
    }
    case 'btcPlanPsbt':
      return { psbt: need(m.sessionId).btc_plan_psbt(JSON.stringify(m.plan)) };
    case 'btcPsbtImport':
      return JSON.parse(need(m.sessionId).btc_psbt_import(m.psbt, m.network));
    case 'btcAddresses':
      return { addresses: JSON.parse(need(m.sessionId).btc_addresses(m.network, m.account, m.kind, m.change, m.start, m.count)) };
    case 'signBtc': {
      const s = need(m.sessionId);
      const r = JSON.parse(s.sign_btc_transaction(JSON.stringify(m.plan), JSON.stringify(m.approval), BigInt(m.now), rand(32)));
      return { raw: r.raw, txid: r.txid, authRecord: b64(s.authenticator_record()) };
    }
    // 封装 v2（审计 L-4、L-5）：context 把密文绑定到具体记录（例如对话 ID）；读到旧格式时 legacy 为 true，宿主应重新封装
    case 'seal':
      return { sealed: b64(need(m.sessionId).seal(m.label, String(m.context ?? ''), new TextDecoder().decode(fromB64(m.plaintext)), rand(12))) };
    case 'open': {
      const s = need(m.sessionId);
      const text = s.open(m.label, String(m.context ?? ''), fromB64(m.sealed));
      return { plaintext: b64(new TextEncoder().encode(text)), legacy: s.last_open_legacy() };
    }
    // 临时会话（不影响当前会话）：核对某个密钥库的密码
    case 'verifyVault': {
      const t = core.Session.unlock(fromB64(m.vault), m.password, new Uint8Array());
      t.free();
      return { ok: true };
    }
    // 临时会话：读出 keystore 的账户 1 地址并计算认证码，用来核对文件是否被改过
    case 'inspectVault': {
      const t = core.Session.unlock(fromB64(m.vault), m.password, new Uint8Array());
      try {
        return { address: t.evm_address(0), mac: t.backup_mac(new TextEncoder().encode(String(m.macData ?? ''))) };
      } finally {
        t.free();
      }
    }
    case 'backupMac':
      return { mac: need(m.sessionId).backup_mac(new TextEncoder().encode(String(m.data ?? ''))) };
    case 'exportMnemonic':
      return { mnemonic: need(m.sessionId).export_mnemonic(m.password) };
    case 'safeOwnerPublic':
      return JSON.parse(need(m.sessionId).safe_owner_public(Number(m.index) >>> 0));
    case 'safeFindMember': {
      // 在前 max 个成员序号里找出与给定 ECDSA 地址之一相同的本机成员密钥
      const s = need(m.sessionId);
      const want = new Set<string>((m.ecdsa ?? []).map((x: string) => String(x).toLowerCase()));
      const max = Math.min(Number(m.max) || 20, 256);
      for (let i = 0; i < max; i++) {
        const o = JSON.parse(s.safe_owner_public(i));
        if (want.has(o.ecdsa.toLowerCase())) return { index: i, ecdsa: o.ecdsa };
      }
      return { index: null };
    }
    case 'safeRecovery':
      return JSON.parse(core.safe_recovery_member(rand(32)));
    case 'signSafe': {
      const s = need(m.sessionId);
      const signature = s.sign_safe_owner(JSON.stringify(m.plan), JSON.stringify(m.approval), BigInt(m.now), rand(32));
      return { signature, authRecord: b64(s.authenticator_record()) };
    }
    case 'entropyBits':
      return { bits: need(m.sessionId).entropy_bits() };
    case 'pqPublicKey':
      return { publicKey: b64(need(m.sessionId).pq_public_key(m.suite, m.account, m.existing === true)) };
    default:
      return { error: 'UNKNOWN_OP' };
  }
}

self.onmessage = async (e: MessageEvent) => {
  const m = e.data ?? {};
  let r: object;
  try {
    r = await handle(m);
  } catch (err) {
    r = { error: coreError(err) };
  }
  (self as unknown as Worker).postMessage({ id: m.id, ...r });
};
