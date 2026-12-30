// 对话、页面、备份、PQ 凭证等路由。
import type { Caller } from '../lib/messages';
import * as ai from './ai';
import * as btc from './btc';
import * as hydoria from './hydoria';
import * as cosign from './hydoria-cosign';
import * as pages from './pages';
import * as plans from './plans';
import * as pq from './pq-backup';
import * as keystore from './keystore';
import * as safe from './safe';

export async function routeExtra(type: string, msg: any, caller: Caller): Promise<unknown> {
  switch (type) {
    case 'pqCredentials':
      return pq.pqCredentials();
    case 'createPqCredential':
      return pq.createPqCredential(msg.suite);
    case 'pqSuites':
      return pq.pqSuites();
    case 'pqEntropyBits':
      return pq.pqEntropyBits();
    case 'pqSelfTest':
      return pq.pqSelfTest(msg.suite);
    case 'exportBackup':
      return pq.exportBackup();
    case 'importBackup':
      return pq.importBackup(msg.text, msg.password);
    case 'exportKeystore':
      return keystore.exportKeystore();
    case 'importKeystore':
      return keystore.importKeystore(msg.text, msg.password, msg.currentPassword);
    case 'hydoriaNetworks': {
      const s = await hydoria.selected();
      return { networks: await hydoria.networks(), selected: s?.id ?? null };
    }
    case 'hydoriaAddNetwork':
      return hydoria.addHydoriaNetwork(msg.config, msg.gateway ? { gateway: String(msg.gateway) } : undefined);
    case 'hydoriaRemoveNetwork':
      return hydoria.removeHydoriaNetwork(msg.id).then(() => ({ ok: true }));
    case 'hydoriaSelect':
      return hydoria.select(msg.id).then(() => ({ ok: true }));
    case 'hydoriaProbe':
      return hydoria.probeGateway(msg.gateway);
    case 'hydoriaOverview':
      return hydoria.overview(Number(msg.accountIndex) || 0, msg.networkId, msg.sub);
    case 'hydoriaSubs':
      return hydoria.subAccounts(Number(msg.accountIndex) || 0, msg.networkId);
    case 'hydoriaAgents':
      return hydoria.agents(Number(msg.accountIndex) || 0, msg.networkId, msg.sub);
    case 'hydoriaManage': {
      const { planId } = await hydoria.proposeManage({ accountIndex: Number(msg.accountIndex) || 0, networkId: msg.networkId, sub: msg.sub, op: msg.op ?? {} });
      return { planId };
    }
    // 多签：账户列表、待签请求。签名仍走确认窗口。
    case 'hydoriaMultisigs':
      return cosign.multisigs(msg.networkId);
    case 'hydoriaCosign':
      switch (msg.action) {
        case 'list': return cosign.cosigns(msg.networkId);
        case 'add': return cosign.addMultisig(msg.networkId, msg.address).then(() => ({ ok: true }));
        case 'forget': return cosign.removeMultisig(msg.networkId, msg.address).then(() => ({ ok: true }));
        case 'policy': return cosign.proposePolicy(msg.accountIndex, msg.networkId, msg.sub, { threshold: msg.threshold, members: msg.members });
        case 'import': return cosign.importRequest(msg.networkId, msg.text);
        case 'sign': return cosign.signRequest(msg.id).then(({ planId }) => ({ planId }));
        case 'migrate': return cosign.migrate(msg.id).then(({ planId }) => ({ planId }));
        case 'submit': return cosign.submitRequest(msg.id);
        case 'remove': return cosign.removeRequest(msg.id).then(() => ({ ok: true }));
        default: throw new Error('UNKNOWN_MESSAGE');
      }
    case 'hydoriaPropose': {
      const { planId } = await hydoria.proposeHydoria({ accountIndex: Number(msg.accountIndex) || 0, sub: msg.sub, op: msg.op, fromDomain: msg.fromDomain, networkId: msg.networkId, to: msg.to, domain: msg.domain, amount: msg.amount, note: msg.note, source: { kind: 'wallet-ui', origin: 'extension' } });
      return { planId };
    }
    case 'hydoriaHistory':
      return hydoria.hydoriaHistory(msg.networkId);
    case 'btcReceive':
      return btc.btcReceiveOffline(Number(msg.accountIndex) || 0);
    case 'btcOverview':
      return btc.btcOverview(Number(msg.accountIndex) || 0, undefined, { fresh: msg.fresh === true });
    case 'btcConfig':
      return btc.btcConfig();
    case 'setBtcConfig':
      // 弹窗只能切换比特币网络；索引服务地址（余额从哪里来）只能在完整页面改
      if (caller.kind === 'popup') return btc.setBtcConfig({ network: msg.config?.network });
      return btc.setBtcConfig(msg.config ?? {});
    case 'btcExportPsbt':
      return btc.btcExportPsbt({ accountIndex: Number(msg.accountIndex) || 0, to: msg.to, amount: msg.amount, feeRate: msg.feeRate, source: { kind: 'wallet-ui', origin: 'extension' } });
    case 'btcImportPsbt': {
      const { planId } = await btc.btcImportPsbt({ psbt: msg.psbt, broadcast: !!msg.broadcast, source: { kind: 'wallet-ui', origin: 'extension' } });
      return { planId };
    }
    case 'btcReadSigned':
      return btc.btcReadSigned(String(msg.planId));
    case 'btcBroadcast':
      return btc.btcBroadcast(String(msg.planId)).then(() => ({ ok: true }));
    case 'btcFees':
      return btc.feeEstimates(await btc.btcConfig());
    case 'proposeBtc': {
      const { planId } = await btc.proposeBtc({ accountIndex: Number(msg.accountIndex) || 0, to: msg.to, amount: msg.amount, feeRate: msg.feeRate, source: { kind: 'wallet-ui', origin: 'extension' } });
      return { planId };
    }
    case 'aiConfig':
      return { config: await ai.getAiConfig(), disclosure: ai.dataDisclosure() };
    case 'setUiContext': {
      const r = await ai.setUiContext(msg.context ?? {});
      // 对话页“跟随钱包”时据此切换到对应的对话
      chrome.runtime.sendMessage({ type: 'event', event: 'uiContext' }).catch(() => {});
      return r;
    }
    case 'setAiConfig':
      return ai.setAiConfig(msg.config ?? {});
    case 'planOutcome':
      return plans.planOutcome(msg.planId);
    case 'chatSend':
      return ai.chatSend(msg.conversationId, msg.text, msg.scope);
    case 'chatWebDecision':
      return ai.chatWebDecision(msg.conversationId, msg.toolCallId, msg.decision);
    case 'chatConsentDecision':
      return ai.chatConsentDecision(msg.conversationId, msg.toolCallId, msg.decision);
    case 'aiScope':
      return ai.aiScope();
    case 'chatList':
      return ai.chatList();
    case 'chatGet':
      return ai.chatGet(msg.id);
    case 'chatDelete':
      await ai.chatDelete(msg.id);
      return { ok: true };
    case 'chatClearAll':
      await ai.chatClearAll();
      return { ok: true };
    case 'pageList':
      return pages.pageList();
    case 'pageGet':
      return pages.pageGet(msg.id);
    case 'pageSave':
      return pages.pageSave(msg.definition, msg.accountIds);
    case 'pageDelete':
      await pages.pageDelete(msg.id);
      return { ok: true };
    case 'pageData':
      return pages.pageData(msg.id);
    case 'pageAction':
      return pages.pageAction(msg.id, msg.actionId, msg.values);
    // ---- 抗量子保险箱（ADR-006 修订 2）----
    case 'safeList':
      return safe.safeList();
    case 'safeStatus':
      return safe.vaultStatus(msg.vault);
    case 'safeResumeBroadcast':
      return safe.resumeBroadcast(msg.id, msg.hash, msg.hold);
    case 'reviewConflict':
      return (await import('./executor')).reviewConflict(msg.planId);
    case 'safeReviewReceipt':
      return safe.reviewReceipt(msg.id);
    case 'safeServiceSync':
      return safe.serviceSync(msg.vault);
    case 'safeMemberExport':
      return safe.memberExport(msg.index);
    case 'safeParseMember':
      return safe.parseMember(msg.text);
    case 'safeLocalTestMember':
      return safe.localTestMember(msg.networkId, msg.slot);
    case 'safeRecoveryMember':
      return safe.recoveryMember();
    case 'safePrepare':
      return safe.prepareVault(msg);
    case 'safeDeploy':
      return safe.deployVault(msg.vault, msg.payerIndex);
    case 'safePropose': {
      // 新界面给十进制金额与代币（amount/token）；旧调用给最小单位 value 与 data
      const src = { kind: 'wallet-ui', origin: 'extension' } as const;
      const { id, done } = msg.amount !== undefined ? await safe.proposePayment({ vault: msg.vault, to: msg.to, amount: msg.amount, token: msg.token, note: msg.note }, src) : await safe.propose({ vault: msg.vault, to: msg.to, value: msg.value, data: msg.data, note: msg.note }, src);
      done.catch(() => {});
      return { id };
    }
    case 'safeSign': {
      const { planId, done } = await safe.signProposal(msg.id);
      done.catch(() => {});
      return { planId };
    }
    case 'safeExport':
      return safe.exportProposal(msg.id);
    case 'safeImport':
      return safe.importProposal(msg.text);
    case 'safeExecute':
      return safe.executeProposal(msg.id, msg.payerIndex);
    case 'safeManage':
      return safe.manage(msg);
    case 'safeReject': {
      const { id, done } = await safe.rejectProposal(msg.id);
      done.catch(() => {});
      return { id };
    }
    case 'safeExportVault':
      return safe.exportVault(msg.vault);
    case 'safeBackupDone':
      return safe.markBackedUp(msg.vault, msg.revision);
    case 'safeForget':
      return safe.forgetVault(msg.vault);
    default:
      throw new Error(`NOT_IMPLEMENTED:${type}`);
  }
}
