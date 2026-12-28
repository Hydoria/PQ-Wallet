import { lockTicket, observeSession, walletContext } from '../lib/wallet-epoch';
import { signerStatus } from './signer-host';

// A new service worker may inherit an offscreen signer. A fresh AbortSignal alone
// never grants access. Reject status replies from a previous lock generation.
export async function requireSession(ctx = walletContext()) {
  ctx.check();
  const ticket = lockTicket();
  const status = await signerStatus();
  ctx.check();
  if (!observeSession(status.unlocked, ticket, status.sessionId)) throw new Error('LOCKED');
  return ctx.forSession();
}
