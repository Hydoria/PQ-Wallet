// 扩展内部消息协议与调用方判定（架构 §3：调用身份由宿主确认，不取请求自报值）。

export type CallerKind = 'wallet-ui' | 'popup' | 'chat' | 'confirm' | 'offscreen' | 'dapp' | 'unknown';

export interface Caller {
  kind: CallerKind;
  /** DApp 为浏览器给出的来源；扩展页面为 'extension' */
  origin: string;
  topFrame: boolean;
  tabId?: number;
}

const PAGE_KIND: Record<string, CallerKind> = {
  '/wallet.html': 'wallet-ui',
  '/popup.html': 'popup',
  '/chat.html': 'chat',
  '/confirm.html': 'confirm',
  '/offscreen.html': 'offscreen',
};

export function classifySender(sender: chrome.runtime.MessageSender, extBase: string, extId: string): Caller {
  if (sender.id !== extId) return { kind: 'unknown', origin: 'foreign', topFrame: false };
  const url = sender.url ?? '';
  if (url.startsWith(extBase)) {
    const path = new URL(url).pathname;
    return { kind: PAGE_KIND[path] ?? 'unknown', origin: 'extension', topFrame: sender.frameId === 0 || sender.frameId === undefined };
  }
  // 内容脚本：来源取 sender.origin（浏览器给出），不读请求自报的 origin（TM-01）
  if (sender.tab && url && /^https?:/.test(url)) {
    let origin = sender.origin;
    if (!origin) {
      try {
        origin = new URL(url).origin;
      } catch {
        origin = 'unknown';
      }
    }
    return { kind: 'dapp', origin, topFrame: sender.frameId === 0, tabId: sender.tab.id };
  }
  return { kind: 'unknown', origin: 'unknown', topFrame: false };
}

/** 各类调用方允许的请求类型（最小权限）。 */
export const ALLOWED: Record<CallerKind, ReadonlySet<string>> = {
  'wallet-ui': new Set([
    'state', 'createWallet', 'importWallet', 'confirmBackup', 'unlock', 'lock', 'registerAuthenticator', 'authenticatorOptions',
    'balances', 'maxTransfer', 'proposeTransfer', 'history', 'addToken', 'removeToken', 'setNetwork', 'addNetwork', 'removeNetwork',
    'recipients', 'addRecipient', 'removeRecipient', 'connections', 'revokeConnection', 'switchConnection', 'switchConnectionNetwork', 'settings', 'setSettings', 'setUiPrefs', 'addAccount', 'renameAccount',
    'exportMnemonic', 'pqCredentials', 'createPqCredential', 'pqSuites', 'pqSelfTest', 'pqEntropyBits', 'exportBackup', 'importBackup', 'exportKeystore', 'importKeystore', 'aiConfig', 'setAiConfig', 'setUiContext',
    'audit', 'resetWallet', 'changePassword', 'btcOverview', 'btcReceive', 'btcConfig', 'setBtcConfig', 'btcFees', 'proposeBtc', 'btcExportPsbt', 'btcImportPsbt', 'btcBroadcast', 'btcReadSigned',
    'safeList', 'safeStatus', 'safeReviewReceipt', 'safeResumeBroadcast', 'reviewConflict', 'safeServiceSync', 'safeMemberExport', 'safeParseMember', 'safeRecoveryMember', 'safeLocalTestMember', 'safePrepare', 'safeDeploy', 'safePropose', 'safeSign',
    'safeExport', 'safeImport', 'safeExecute', 'safeManage', 'safeForget', 'safeReject', 'safeExportVault', 'safeBackupDone',
    'hydoriaNetworks', 'hydoriaAddNetwork', 'hydoriaRemoveNetwork', 'hydoriaSelect', 'hydoriaProbe', 'hydoriaOverview', 'hydoriaPropose', 'hydoriaHistory',
    'hydoriaSubs', 'hydoriaAgents', 'hydoriaManage', 'hydoriaMultisigs', 'hydoriaCosign',
  ]),
  // 弹窗：日常操作（解锁、切换、查看、发起转账）。批准仍只在确认窗口。
  // 不给：创建导入、助记词、备份导入导出、清除数据、改密码、改设置、加网络、账户增改、收款人增删、网站连接、
  //      PSBT 导入导出与广播、保险箱的创建、签名、付款、执行、成员变更和备份、Hydoria 网络增删与账户管理、抗量子凭证、AI 配置、安全日志、
  //      删除对话、保存或管理 AI 功能页面。
  popup: new Set([
    'state', 'unlock', 'lock', 'setUiContext',
    'balances', 'maxTransfer', 'proposeTransfer', 'history', 'recipients', 'addToken', 'removeToken', 'setNetwork',
    'btcConfig', 'setBtcConfig', 'btcOverview', 'btcReceive', 'btcFees', 'proposeBtc',
    'hydoriaNetworks', 'hydoriaSelect', 'hydoriaOverview', 'hydoriaPropose', 'hydoriaHistory', 'hydoriaSubs',
    'safeList', 'safeStatus',
    // 底栏 AI 页签：对话页的日常部分（发消息、对联网和查看全部钱包点允许或拒绝、看转账结果）。
    // 不给：删除和清空对话、保存与管理功能页面（授予页面权限只在完整对话页做）。
    'aiConfig', 'aiScope', 'chatList', 'chatGet', 'chatSend', 'chatWebDecision', 'chatConsentDecision', 'planOutcome',
  ]),
  chat: new Set(['state', 'setUiPrefs', 'planOutcome', 'aiScope', 'chatSend', 'chatWebDecision', 'chatConsentDecision', 'chatList', 'chatGet', 'chatDelete', 'chatClearAll', 'pageList', 'pageGet', 'pageSave', 'pageDelete', 'pageAction', 'pageData', 'aiConfig']),
  confirm: new Set(['getPlan', 'approve', 'reject', 'unlock', 'state', 'authenticatorOptions', 'safeList', 'hydoriaNetworks']),
  offscreen: new Set([]),
  dapp: new Set(['dapp', 'dappState']),
  unknown: new Set([]),
};
