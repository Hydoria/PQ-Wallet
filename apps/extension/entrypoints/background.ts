import { walletContext, invalidateSession, lockTicket, checkTicket } from '../lib/wallet-epoch';
// 后台 Service Worker：消息路由、调用方判定、权限检查、任务恢复（架构 §3）。
// 不持有解锁会话；秘密只在签名 Worker 中。
import { BUILD_ID } from '@/lib/build';
import { audit, getAll, pruneHistory, STORES } from '@/lib/db';
import { ALLOWED, classifySender, type Caller } from '@/lib/messages';
import type { Execution } from '@/lib/types';
import * as assets from '@/background/assets';
import * as dapp from '@/background/dapp';
import { history, needsReview, pollExecutions } from '@/background/executor';
import * as plans from '@/background/plans';
import { resolveLang, setLang } from '@/lib/i18n';
import { getSettings, setSettings, allNetworks } from '@/background/settings';
import * as wallet from '@/background/wallet';
import { routeExtra } from '@/background/extra';
import { resumeSafeExecutions } from '@/background/safe';
import { checkHydoriaEvm, resumeHydoria } from '@/background/hydoria';

/** 这些操作会改变未连接网站看到的网络，或清空全部授权；单个网站的授权变化由 dapp.ts 通知。 */
const AFFECTS_SITES = new Set(['setNetwork', 'setSettings', 'hydoriaSelect', 'hydoriaAddNetwork', 'createWallet', 'importWallet', 'importBackup', 'importKeystore', 'resetWallet']);

export default defineBackground(() => {
  let startup: Promise<void> | undefined;
  function ready() {
    return startup ??= plans.sweepPlans(true).catch(error => {
      startup = undefined;
      throw error;
    });
  }
  const extBase = chrome.runtime.getURL('/');
  const extOrigin = extBase.replace(/\/$/, '');

  /** 通知已打开的钱包页面重新加载（批准、拒绝、连接之后）。 */
  function changed(detail: { forgottenVault?: string; vaultImported?: boolean } = {}) {
    chrome.runtime.sendMessage({ type: 'event', event: 'changed', ...detail }).catch(() => {});
  }

  async function handle(msg: any, caller: Caller): Promise<unknown> {
    const type = msg?.type;
    const ticket = lockTicket();
    const ctx = type === 'lock' ? undefined : walletContext();
    // 后台生成的文字（风险提示、自检项、报错说明）按用户设置的语言
    if (type !== 'lock') {
      await ready();
      setLang(resolveLang((await getSettings()).language));
    }
    if (typeof type !== 'string' || !ALLOWED[caller.kind].has(type)) {
      // DApp 以外的未授权请求记录审计，便于发现同源页面被攻破（威胁模型 TM-27）
      if (caller.kind !== 'dapp') await audit(caller.kind, 'forbidden', String(type).slice(0, 40));
      throw new Error('FORBIDDEN');
    }
    ctx?.check();
    if (['unlock', 'createWallet', 'importWallet', 'importBackup', 'importKeystore',
      'chatSend', 'chatWebDecision', 'chatConsentDecision', 'chatList', 'chatGet', 'approve'].includes(type)) {
      checkTicket(ticket);
    }
    if (msg.hydoriaId !== undefined && ['balances', 'maxTransfer', 'proposeTransfer'].includes(type)) {
      await checkHydoriaEvm(msg.hydoriaId, msg.networkId, Number(msg.accountIndex ?? 0), type === 'proposeTransfer');
      ctx?.check();
    }
    switch (type) {
      // ---- 钱包状态与生命周期 ----
      case 'state': {
        const st = await wallet.walletState();
        const s = await getSettings();
        return { ...st, settings: s, networks: await allNetworks(), build: BUILD_ID };
      }
      case 'createWallet':
        return wallet.createWallet(msg.password);
      case 'importWallet':
        return wallet.importWallet(msg.phrase, msg.password);
      case 'confirmBackup': {
        const { kvSet, KV } = await import('@/lib/db');
        await kvSet(KV.backupConfirmed, true);
        return { ok: true };
      }
      case 'unlock':
        await navigator.locks.request('wallet-initialization', async () => {
          await wallet.unlock(msg.password, ticket);
          const active = lockTicket();
          try {
            await import('@/background/btc').then(btc => btc.migrateHeldTransactions());
            checkTicket(active);
          } catch (error) {
            await wallet.lock();
            throw error;
          }
        });
        return { ok: true };
      case 'lock':
        await wallet.lock();
        return { ok: true };
      case 'registerAuthenticator':
        await wallet.registerAuthenticator(msg, extOrigin);
        return { ok: true };
      case 'authenticatorOptions':
        return plans.authenticatorOptions();
      case 'addAccount':
        return wallet.addAccount();
      case 'renameAccount':
        return wallet.renameAccount(msg.index, msg.label);
      case 'exportMnemonic':
        return { mnemonic: await wallet.exportMnemonic(msg.password) };
      case 'changePassword':
        await wallet.changePassword(msg.oldPassword, msg.newPassword);
        return { ok: true };
      case 'resetWallet':
        if (msg.confirm !== 'RESET') throw new Error('CONFIRM_REQUIRED');
        await wallet.resetWallet();
        return { ok: true };
      case 'settings':
        return getSettings();
      case 'setSettings':
        return setSettings(msg.patch ?? {});
      // 页面右上角的主题、语言按钮：只能改这两项，别的设置碰不到
      case 'setUiPrefs':
        return setSettings({ ...(msg.theme === 'light' || msg.theme === 'dark' ? { theme: msg.theme } : {}), ...(msg.language === 'zh' || msg.language === 'en' ? { language: msg.language } : {}) });
      // ---- 资产 ----
      case 'maxTransfer':
        return assets.maxTransfer(Number(msg.accountIndex ?? 0), msg.to, String(msg.networkId));
      case 'balances':
        return assets.balances(Number(msg.accountIndex ?? 0), msg.hydoriaId ? msg.networkId : undefined);
      case 'addToken':
        return assets.addToken(msg.address, msg.networkId === undefined ? undefined : String(msg.networkId));
      case 'removeToken':
        await assets.removeToken(msg.networkId, msg.address);
        return { ok: true };
      case 'setNetwork':
        try {
          return await setSettings({ networkId: msg.networkId });
        } finally {
          changed();
        }
      case 'addNetwork':
        return assets.addNetwork(msg.network);
      case 'removeNetwork':
        await dapp.removeNetwork(msg.networkId);
        return { ok: true };
      case 'recipients':
        return assets.recipients();
      case 'addRecipient':
        await assets.addRecipient(msg.address, msg.label);
        return { ok: true };
      case 'removeRecipient':
        await assets.removeRecipient(msg.address);
        return { ok: true };
      case 'proposeTransfer': {
        const { planId } = await assets.proposeTransfer(msg, { kind: 'wallet-ui' });
        return { planId };
      }
      case 'history':
        return Promise.all((await history()).map(async (e) => ({ ...e, payment: await assets.signedPayment(e) })));
      case 'connections':
        return dapp.connections();
      case 'switchConnection':
        return dapp.switchConnection(msg.origin, msg.accountIndex, msg.vault);
      case 'switchConnectionNetwork':
        return dapp.switchConnectionNetwork(msg.origin, msg.networkId);
      case 'revokeConnection':
        await dapp.revokeConnection(msg.origin);
        return { ok: true };
      case 'audit': {
        const all = await getAll<any>(STORES.audit);
        return all.slice(-200).reverse();
      }
      // ---- 确认窗口 ----
      case 'getPlan':
        if (typeof msg.connect === 'string') return { connect: dapp.getConnectRequest(msg.connect) };
        {
          const plan = await plans.currentPlan(msg.planId);
          const outcome = plan.status === 'approved' ? await plans.planOutcome(plan.planId) : undefined;
          return { plan, outcome };
        }
      case 'approve':
        try {
          if (typeof msg.connect === 'string') {
            await dapp.answerConnect(msg.connect, true, msg.accountIndex, msg.vault, msg.hydoriaDomain);
            return { ok: true };
          }
          return await plans.approve(msg.planId, msg.planDigest, msg.proof);
        } finally {
          changed();
        }
      case 'reject':
        try {
          if (typeof msg.connect === 'string') {
            await dapp.answerConnect(msg.connect, false, null);
            return { ok: true };
          }
          await plans.reject(String(msg.planId));
          return { ok: true };
        } finally {
          changed();
        }
      // ---- DApp ----
      case 'dapp':
        return dapp.handleDapp(caller, msg.method, msg.params);
      case 'dappState':
        return dapp.dappState(caller);
      default:
        return routeExtra(type, msg, caller);
    }
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg?.type === 'event' && msg.event === 'locked' && sender.url === chrome.runtime.getURL('offscreen.html')) invalidateSession(msg.sessionId);
    if (msg?.target === 'offscreen' || msg?.type === 'event') return false; // 不是发给后台的
    const caller = classifySender(sender, extBase, chrome.runtime.id);
    handle(msg, caller).then(
      (result) => {
        if (AFFECTS_SITES.has(msg.type)) void dapp.notifySites();
        if (msg.type === 'safeForget') changed({ forgottenVault: msg.vault });
        else if (msg.type === 'safeImport') changed({ vaultImported: true });
        else if (['removeNetwork', 'hydoriaSelect', 'hydoriaAddNetwork', 'hydoriaRemoveNetwork', 'switchConnection', 'switchConnectionNetwork'].includes(msg.type)) changed();
        sendResponse({ result });
      },
      (err) => {
        if (err instanceof dapp.ProviderError) sendResponse({ error: { code: err.code, message: err.message, data: err.data } });
        else sendResponse({ error: { code: -32603, message: String(err?.message ?? err).slice(0, 300) } });
      },
    );
    return true;
  });

  // 系统锁屏或休眠时立即锁定钱包，不等空闲计时器（审计 L-7）。'idle' 权限不触发安装警告。
  chrome.idle?.onStateChanged.addListener((state) => {
    if (state === 'locked') void wallet.lock().catch(() => console.error('LOCK_UNCONFIRMED'));
  });

  chrome.windows.onRemoved.addListener((id) => {
    plans.onWindowRemoved(id);
    dapp.onConnectWindowRemoved(id);
  });

  // 执行恢复：启动时与定时轮询（架构 §9：休眠、重启后恢复，不盲目重复付款）
  chrome.alarms.create('poll-executions', { periodInMinutes: 0.5 });
  chrome.alarms.onAlarm.addListener((a) => {
    if (a.name === 'poll-executions') void pollPending().catch(() => {});
  });
  async function pollPending() {
    await ready();
    await Promise.allSettled([plans.sweepPlans(), resumeSafeExecutions(), resumeHydoria(), pollTransfers()]);
  }
  async function pollTransfers() {
    // 定时器唤醒时没有经过 handle：这里也按设置取语言（交易后总结里的文字）
    setLang(resolveLang((await getSettings()).language));
    const pending = (await getAll<Execution>(STORES.executions)).some((e) => needsReview(e) || ['signed', 'submitted', 'unknown', 'included'].includes(e.status));
    if (pending) await pollExecutions();
  }
  chrome.runtime.onStartup.addListener(() => void pollPending().catch(() => {}));

  // 旧版本的保险箱额度付款轮询：已移除（用户决定不设额度），清掉遗留的定时器与角标
  void chrome.alarms.clear('poll-vault-payments');
  void chrome.action?.setBadgeText({ text: '' });
  void pollPending().catch(() => {});
  void pruneHistory().catch(() => undefined);

  chrome.runtime.onInstalled.addListener((d) => {
    if (d.reason === 'install') void chrome.tabs.create({ url: chrome.runtime.getURL('/wallet.html') });
  });
});
