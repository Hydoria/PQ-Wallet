import { describe, expect, it } from 'vitest';
import { ALLOWED } from '@/lib/messages';

// 弹窗只做日常操作。这张表改动时必须同时改这里：新增一项就是多给弹窗一项权限。
const POPUP = [
  'state', 'unlock', 'lock', 'setUiContext',
  'balances', 'maxTransfer', 'proposeTransfer', 'history', 'recipients', 'addToken', 'removeToken', 'setNetwork',
  'btcConfig', 'setBtcConfig', 'btcOverview', 'btcReceive', 'btcFees', 'proposeBtc',
  'hydoriaNetworks', 'hydoriaSelect', 'hydoriaOverview', 'hydoriaPropose', 'hydoriaHistory', 'hydoriaSubs',
  'safeList', 'safeStatus',
  // 底栏 AI 页签
  'aiConfig', 'aiScope', 'chatList', 'chatGet', 'chatSend', 'chatWebDecision', 'chatConsentDecision', 'planOutcome',
];

describe('弹窗权限', () => {
  it('权限表与清单逐项一致', () => {
    expect([...ALLOWED.popup].sort()).toEqual([...POPUP].sort());
  });
  it('每一项都是完整页面或对话页已有的权限', () => {
    for (const t of ALLOWED.popup) expect(ALLOWED['wallet-ui'].has(t) || ALLOWED.chat.has(t), t).toBe(true);
  });
  it('不能批准、不能碰密钥和备份、不能改设置和成员', () => {
    const never = [
      'approve', 'reject', 'getPlan',
      'createWallet', 'importWallet', 'confirmBackup', 'exportMnemonic', 'exportBackup', 'importBackup', 'resetWallet', 'changePassword',
      'registerAuthenticator', 'setSettings', 'addNetwork', 'removeNetwork', 'addAccount', 'renameAccount', 'addRecipient', 'removeRecipient',
      'revokeConnection', 'switchConnection', 'setAiConfig', 'audit', 'createPqCredential',
      'btcExportPsbt', 'btcImportPsbt', 'btcBroadcast', 'btcReadSigned',
      'safePrepare', 'safeDeploy', 'safePropose', 'safeSign', 'safeExecute', 'safeManage', 'safeImport', 'safeExport', 'safeForget', 'safeReject',
      'safeExportVault', 'safeBackupDone', 'safeMemberExport', 'safeRecoveryMember',
      'hydoriaAddNetwork', 'hydoriaRemoveNetwork', 'hydoriaAgents', 'hydoriaManage', 'hydoriaMultisigs', 'hydoriaCosign',
      'chatDelete', 'chatClearAll', 'pageSave', 'pageList', 'pageGet', 'pageDelete', 'pageAction', 'pageData',
    ];
    for (const t of never) expect(ALLOWED.popup.has(t), t).toBe(false);
  });
});
