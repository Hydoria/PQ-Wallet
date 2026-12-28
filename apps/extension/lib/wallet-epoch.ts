// 钱包“代”：重置钱包时加一。内存里的缓存和还在途中的查询据此判断自己是否属于已被清除的旧钱包，
// 属于就作废，不把旧钱包的地址和余额带给新钱包。后台重启会清零，但那时内存缓存和在途查询也都没了。
let epoch = 0;
let controller = new AbortController();
let changing = false;

export function checkWallet(born: number): void {
  if (changing || born !== epoch) throw new Error('WALLET_CHANGED');
}

export function walletSignal(born: number): AbortSignal {
  checkWallet(born);
  return controller.signal;
}

// 调用方持有 wallet-initialization 锁。切换期间启动的任务同样不能跨越边界。
export async function replaceWallet<T>(commit: () => Promise<T>): Promise<T> {
  changing = true;
  bumpWalletEpoch();
  try {
    return await commit();
  } finally {
    bumpWalletEpoch();
    changing = false;
  }
}

export const walletEpoch = (): number => epoch;
export function bumpWalletEpoch(): void {
  epoch++;
  const old = controller;
  controller = new AbortController();
  old.abort();
}

let session = new AbortController();
let sessionId: string | undefined;
export function currentSessionId() {
  if (!sessionAvailable() || !sessionId) throw new Error('LOCKED');
  return sessionId;
}

let state: 'unknown' | 'locked' | 'unlocked' = 'unknown';
let lockVersion = 0;
export const lockTicket = () => lockVersion;
export function checkTicket(ticket: number) {
  if (ticket !== lockVersion) throw new Error('LOCKED');
}

export function confirmSession(ticket: number, id: string) {
  checkTicket(ticket);
  if (!id) throw new Error('LOCKED');
  sessionId = id;
  state = 'unlocked';
}

export function sessionAvailable() {
  return state === 'unlocked';
}

// A restarted service worker must consult the existing offscreen worker first.
export function observeSession(unlocked: boolean, ticket: number, id?: string) {
  if (ticket !== lockVersion) return false;
  if (!unlocked || !id || (state === 'unlocked' && sessionId !== id)) {
    if (state !== 'locked') invalidateSession();
    return false;
  }
  if (state === 'unknown') confirmSession(ticket, id);
  return sessionAvailable();
}

export function invalidateSession(previous?: string): void {
  if (previous && sessionId && previous !== sessionId) return;
  state = 'locked';
  lockVersion++;
  const old = session;
  session = new AbortController();
  sessionId = undefined;
  old.abort();
}

// Capture once before the first await. Nested tasks must inherit this identity.
export interface WalletContext {
  readonly born: number;
  readonly signal: AbortSignal;
  check(): void;
  forSession(): WalletContext;
}

export function walletContext(born = walletEpoch()): WalletContext {
  const signal = walletSignal(born);
  const active = session.signal;
  const check = () => checkWallet(born);
  return {
    born, signal, check,
    forSession() {
      const assertActive = () => {
        check();
        if (active.aborted || !sessionAvailable()) throw new Error('LOCKED');
      };
      assertActive();
      return { born, signal: AbortSignal.any([signal, active]), check: assertActive, forSession() { return this; } };
    },
  };
}
