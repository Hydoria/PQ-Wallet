import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import * as core from '../../wasm-pkg/bindings_wasm.js';

vi.mock('../../lib/core', async () => {
  const core = await import('../../wasm-pkg/bindings_wasm.js');
  return { loadCore: async () => core, coreError: (e: Error) => e.message };
});
const worker = { onmessage: null as any, postMessage: vi.fn() };
const PW = 'old-test-password';
let vault: string;
let seq = 0;
let sessionId: string | undefined;
async function send(op: string, args: object = {}) {
  const id = ++seq;
  await worker.onmessage({ data: { id, op, sessionId, ...args } });
  const result = worker.postMessage.mock.calls.find(([m]) => m.id === id)![0];
  if (op === 'unlock') sessionId = result.sessionId;
  return result;
}
beforeAll(async () => {
  core.initSync({ module: readFileSync(new URL('../../public/core.wasm', import.meta.url)) });
  vault = Buffer.from(core.vault_import('test test test test test test test test test test test junk', PW, crypto.getRandomValues(new Uint8Array(28)), 19456, 2, 1)).toString('base64');
  vi.stubGlobal('self', worker);
  await import('../../workers/signer.worker');
});
afterEach(async () => { await send('lock'); });
it('审计 1：改密后真实 WASM 会话销毁，旧密码不能签名或导出，重新解锁只接受新密码', async () => {
  await send('unlock', { vault, password: PW });
  const changed = await send('changePassword', { vault, oldPassword: PW, newPassword: 'new-test-password' });
  expect(changed.error).toBeUndefined();
  expect((await send('status')).unlocked).toBe(false);
  expect((await send('exportMnemonic', { password: PW })).error).toBe('LOCKED');
  expect((await send('signTx', { plan: {}, approval: {}, now: 0 })).error).toBe('LOCKED');
  expect((await send('unlock', { vault: changed.vault, password: PW })).error).toBe('WRONG_PASSWORD');
  expect((await send('unlock', { vault: changed.vault, password: 'new-test-password' })).unlocked).toBe(true);
  expect((await send('exportMnemonic', { password: 'new-test-password' })).mnemonic.split(' ')).toHaveLength(12);
});
it('审计 1：错误旧密码不会改密，也不会误销毁原会话', async () => {
  await send('unlock', { vault, password: PW });
  expect((await send('changePassword', { vault, oldPassword: 'wrong-password', newPassword: 'new-test-password' })).error).toBeTruthy();
  expect((await send('status')).unlocked).toBe(true);
  expect((await send('exportMnemonic', { password: PW })).mnemonic).toBeTruthy();
});
it('Keystore：临时会话核对密码与地址，不影响当前会话', async () => {
  await send('unlock', { vault, password: PW });
  expect((await send('verifyVault', { vault, password: PW })).ok).toBe(true);
  expect((await send('verifyVault', { vault, password: 'wrong-password' })).error).toBe('WRONG_PASSWORD');
  const r = await send('inspectVault', { vault, password: PW, macData: 'x' });
  expect(r.address).toBe('0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266');
  expect(r.mac).toBe((await send('backupMac', { data: 'x' })).mac);
  expect((await send('status')).unlocked).toBe(true);
});
it('主动锁定和空闲超时均通知所有页面清除明文', async () => {
  vi.useFakeTimers();
  try {
    for (const manual of [true, false]) {
      await send('unlock', { vault, password: PW, idleMs: 60000 });
      worker.postMessage.mockClear();
      if (manual) await send('lock');
      else vi.advanceTimersByTime(60001);
      expect(worker.postMessage).toHaveBeenCalledWith({ event: 'locked', sessionId });
      expect((await send('status')).unlocked).toBe(false);
    }
  } finally { vi.useRealTimers(); }
});

it('缩短超时保留已经空闲的时间，超过新期限则立即锁定', async () => {
  vi.useFakeTimers();
  try {
    for (const elapsed of [45000, 90000]) {
      await send('unlock', { vault, password: PW, idleMs: 900000 });
      vi.advanceTimersByTime(elapsed);
      const changed = await send('setIdle', { idleMs: 60000 });
      expect(changed.unlocked).toBe(elapsed < 60000);
      vi.advanceTimersByTime(15001);
      expect((await send('status')).unlocked).toBe(false);
    }
    expect((await send('setIdle', { idleMs: 120000 })).unlocked).toBe(false);
  } finally { vi.useRealTimers(); }
});

it('Signer rotates the session on unlock and rejects callers from the previous session', async () => {
  const old = await send('unlock', { vault, password: PW });
  expect(old.sessionId).toBeTruthy();
  await send('lock');
  const active = await send('unlock', { vault, password: PW });
  expect(active.sessionId).not.toBe(old.sessionId);
  expect((await send('status')).sessionId).toBe(active.sessionId);
  expect((await send('exportMnemonic', { password: PW, sessionId: old.sessionId })).error).toBe('LOCKED');
  expect((await send('exportMnemonic', { password: PW })).mnemonic.split(' ')).toHaveLength(12);
});
