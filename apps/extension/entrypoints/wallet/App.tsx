import { useCallback, useEffect, useState } from 'react';
import { call, onEvent } from '@/lib/client';
import type { Account, Network } from '@/lib/types';
import { evmLogoId } from '@/lib/networks';
import { describeError, ErrorText, useAsync, useLive } from '@/ui/components';
import { Icon, type IconName } from '@/ui/icons';
import { Avatar, Callout, LogoMark, NetDot, Popover, Toasts, short, toast } from '@/ui/kit';
import { Onboarding } from './Onboarding';
import { Assets, Audit, Connections, History, Receive, Recipients, Send } from './views';
import { SettingsView } from './SettingsView';
import { PqView } from './PqView';
import { BTC_NETS, BtcAccountAddress, BtcAssets, BtcSend, type BtcConfig } from './BtcView';
import type { HydoriaTarget } from '@/lib/hydoria';
import { HydoriaAccounts, type AgentDraft } from './HydoriaAccounts';
import { HydoriaAccountPicker, HydoriaAssets, HydoriaDev, HydoriaHistory, HydoriaSend, type HydoriaNetworksData, type HydoriaMultisig, type HydoriaSub, type HydoriaDraft, type SendPreset } from './HydoriaView';
import { VaultCompact, VaultHome, VaultMembers, VaultPending, VaultSend, VaultSetup, type SafeListData } from './SafeView';
import { tr } from '@/lib/i18n';
import { syncPrefs } from '@/ui/prefs';
import { PrefToggles } from '@/ui/PrefToggles';
import type { AiScope } from '@/lib/ai-scope';
import { PopupChat } from './PopupChat';

export interface WalletState {
  exists: boolean;
  unlocked: boolean;
  hasAuthenticator: boolean;
  backupConfirmed: boolean;
  accounts: Account[];
  selectedAccount?: number;
  selectedVault?: string | null;
  settings: { networkId: string; idleMinutes: number; aiNarrative: boolean; showTestnets: boolean; safeServiceSync: boolean; language: 'auto' | 'zh' | 'en'; theme: 'system' | 'light' | 'dark' };
  networks: Network[];
}

type NavItem = readonly [string, string, IconName];
// 一条链一套导航：侧边栏只显示该链适用的功能
const CHAIN_TABS = {
  evm: [
    ['assets', tr('资产'), 'home'],
    ['send', tr('发送'), 'send'],
    ['receive', tr('收款'), 'receive'],
    ['history', tr('交易记录'), 'activity'],
    ['recipients', tr('收款人##nav'), 'contacts'],
    ['connections', tr('网站连接'), 'link'],
  ],
  btc: [
    ['assets', tr('资产'), 'home'],
    ['send', tr('发送'), 'send'],
    ['history', tr('交易记录'), 'activity'],
  ],
  hydoria: [
    ['hassets', tr('资产'), 'home'],
    ['hsend', tr('发送'), 'send'],
    ['hreceive', tr('收款'), 'receive'],
    ['hhistory', tr('交易记录'), 'activity'],
    ['haccounts', tr('账户管理'), 'user'],
    ['hdev', tr('网络与开发'), 'code'],
  ],
} as const satisfies Record<string, readonly NavItem[]>;
// 选中抗量子保险箱时的导航（ADR-006 修订 2「钱包交互」）
const VAULT_TABS = [
  ['vault', tr('保险箱概览'), 'vault'],
  ['vsend', tr('付款'), 'send'],
  ['pending', tr('待签提案'), 'clock'],
  ['members', tr('成员与门限'), 'contacts'],
] as const satisfies readonly NavItem[];
// 弹窗底栏最后一个页签：在弹窗里直接和 AI 对话（默认只操作当前选中的账户或保险箱）
const AI_TAB = ['ai', tr('AI'), 'sparkles'] as const satisfies NavItem;
// 弹窗（compact）里的页签：只放日常操作，其余在完整页面
const COMPACT_TABS = {
  evm: [
    ['assets', tr('资产'), 'home'],
    ['send', tr('发送'), 'send'],
    ['receive', tr('收款'), 'receive'],
    ['history', tr('记录'), 'activity'],
    AI_TAB,
  ],
  btc: [
    ['assets', tr('资产'), 'home'],
    ['send', tr('发送'), 'send'],
    ['history', tr('记录'), 'activity'],
    AI_TAB,
  ],
  hydoria: [
    ['hassets', tr('资产'), 'home'],
    ['hsend', tr('发送'), 'send'],
    ['hreceive', tr('收款'), 'receive'],
    ['hhistory', tr('记录'), 'activity'],
    AI_TAB,
  ],
} as const satisfies Record<string, readonly NavItem[]>;
const COMPACT_VAULT_TABS = [['vault', tr('保险箱'), 'vault'], AI_TAB] as const satisfies readonly NavItem[];
/** 从弹窗打开完整页面的某一页，并关闭弹窗。 */
const openFull = (hash = '') => {
  chrome.tabs.create({ url: chrome.runtime.getURL(`/wallet.html${hash ? `#${hash}` : ''}`) });
  window.close();
};
const SETUP_TABS = [['vsetup', tr('创建或加入保险箱'), 'plus']] as const satisfies readonly NavItem[];
// 全局页面：与当前链、账户、保险箱无关
const GLOBAL_TABS = [
  ['pq', tr('后量子凭证'), 'key'],
  ['audit', tr('安全日志'), 'log'],
  ['settings', tr('设置'), 'settings'],
] as const satisfies readonly NavItem[];
type Chain = keyof typeof CHAIN_TABS;
type Tab = typeof AI_TAB[0] | (typeof CHAIN_TABS)[Chain][number][0] | (typeof GLOBAL_TABS)[number][0] | (typeof VAULT_TABS)[number][0] | (typeof SETUP_TABS)[number][0];
const VAULT_KEY = 'pqw.vault';
const CHAIN_KEY = 'pqw.chain';

function Brand() {
  return (
    <div className="brand">
      <span className="brand-mark"><LogoMark /></span>
      <span>PQ Wallet</span>
    </div>
  );
}

function Unlock({ onDone, compact }: { onDone: () => void; compact?: boolean }) {
  const [pw, setPw] = useState('');
  const [reset, setReset] = useState('');
  const [err, setErr] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false);
  return (
    <div className={`center-shell ${compact ? 'compact' : ''}`}>
      {!compact && <PrefToggles className="corner" />}
      <form className="center-card" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await call('unlock', { password: pw });
          setPw('');
          onDone();
        } catch (x) {
          setErr(x);
        } finally {
          setBusy(false);
        }
      }}>
        <Brand />
        <div className="unlock-ic"><Icon name="lock" size={26} /></div>
        <h2>{tr('欢迎回来')}</h2>
        <p className="lead">{tr('输入密码解锁钱包')}</p>
        <input type="password" placeholder={tr('钱包密码')} value={pw} onChange={(e) => setPw(e.target.value)} autoFocus data-testid="unlock-pw" className="input-lg" />
        <ErrorText error={err} />
        <button className="primary large block" style={{ marginTop: 14 }} disabled={busy || !pw} data-testid="unlock">{busy ? tr('正在解锁…') : tr('解锁')}</button>
        <div style={{ textAlign: 'center', marginTop: 14 }}>
          <button type="button" className="ghost small" onClick={() => (compact ? openFull() : setForgot(!forgot))} data-testid="forgot">{tr('忘记密码？')}</button>
        </div>
        {forgot && (
          <Callout kind="warn" title={tr('密码无法找回')}>{tr('可清除本机数据后用助记词重新导入。资产不受影响，本机记录会被清除。')}<div className="row" style={{ marginTop: 10 }}>
              <input value={reset} onChange={(e) => setReset(e.target.value)} placeholder={tr('输入“清除”以确认')} data-testid="forgot-confirm" />
              <button type="button" className="danger" disabled={reset.trim().toLowerCase() !== tr('清除').toLowerCase()} data-testid="forgot-reset" onClick={async () => {
                await call('resetWallet', { confirm: 'RESET' });
                onDone();
              }}>{tr('清除并恢复')}</button>
            </div>
          </Callout>
        )}
      </form>
    </div>
  );
}

interface NetOption { value: string; logoId?: string; name: string; group: string; testnet?: boolean; sub?: string }

function NetworkSwitcher({ options, value, onPick }: { options: NetOption[]; value: string; onPick: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const cur = options.find((o) => o.value === value);
  const shown = options.filter((o) => !q || `${o.name} ${o.group}`.toLowerCase().includes(q.toLowerCase()));
  const groups = [...new Set(shown.map((o) => o.group))];
  return (
    <Popover open={open} setOpen={(v) => { setOpen(v); if (!v) setQ(''); }} trigger={
      <button className="pill-btn" onClick={() => setOpen(!open)} data-testid="network" data-value={value} aria-haspopup="menu" aria-expanded={open}>
        {cur ? <NetDot name={cur.name} networkId={cur.logoId ?? cur.value} testnet={cur.testnet} /> : <Icon name="globe" size={16} />}
        <span>{cur?.name ?? tr('选择网络')}</span>
        {cur?.testnet && <span className="badge test">{tr('测试网')}</span>}
        <Icon name="chevronDown" size={15} />
      </button>
    }>
      <input className="menu-search" placeholder={tr('搜索网络')} value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      {groups.map((g) => (
        <div key={g}>
          <div className="menu-section">{g}</div>
          {shown.filter((o) => o.group === g).map((o) => (
            <button key={o.value} className={`menu-item ${o.value === value ? 'on' : ''}`} data-net={o.value} onClick={() => { setOpen(false); setQ(''); onPick(o.value); }}>
              {o.value === 'hyd:add' ? <span className="net-dot add"><Icon name="plus" size={12} /></span> : <NetDot name={o.name} networkId={o.logoId ?? o.value} testnet={o.testnet} />}
              <span className="meta">{o.name}{o.sub && <span className="muted small"> · {o.sub}</span>}</span>
              {o.testnet && <span className="badge test">{tr('测试')}</span>}
              {o.value === value && <Icon name="check" size={16} className="check" />}
            </button>
          ))}
        </div>
      ))}
    </Popover>
  );
}

export function App({ compact = false, initialDraft, agentDraft }: { compact?: boolean; initialDraft?: HydoriaDraft; agentDraft?: AgentDraft } = {}) {
  const { data: st, error, reload } = useAsync<WalletState>(() => call('state'), []);
  const [selection, setAccount] = useState(initialDraft?.account ?? agentDraft?.account);
  const account = st?.accounts.find(a => a.index === (selection ?? st.selectedAccount))?.index ?? 0;
  useEffect(() => {
    if (st && !st.exists) setAccount(undefined);
    else if (st?.unlocked && selection === undefined) setAccount(account);
  }, [st, selection, account]);
  useEffect(() => { syncPrefs(st?.settings); }, [st?.settings.language, st?.settings.theme]);
  const btc = useAsync<BtcConfig>(() => call('btcConfig'), [st?.unlocked]);
  const [chain, setChainState] = useState<Chain>(() => {
    const c = agentDraft ? 'hydoria' : localStorage.getItem(CHAIN_KEY);
    return c === 'btc' || c === 'hydoria' ? c : 'evm';
  });
  const hyd = useAsync<HydoriaNetworksData | undefined>(() => (st?.unlocked ? call('hydoriaNetworks') : Promise.resolve(undefined)), [], st?.unlocked ? 'unlocked' : 'locked');
  useLive(hyd.reload);
  const hydNet = hyd.data?.networks.find((n) => n.id === hyd.data?.selected);
  // 选中的子账户或多签账户；换主账户或网络后回到主账户
  const [hydSub, setHydSub] = useState<{ of: string; target: HydoriaTarget }>();
  const hydKey = `${account}/${hydNet?.id}/${hydNet?.chainDomain}`;
  useEffect(() => {
    if (agentDraft?.sub !== undefined && agentDraft.account === account && hydNet) setHydSub({ of: hydKey, target: agentDraft.sub });
    else setHydSub(current => current?.of === hydKey ? current : undefined);
  }, [agentDraft, account, hydKey]);
  const subs = useAsync<HydoriaSub[]>(() => (st?.unlocked && chain === 'hydoria' && hydNet ? call('hydoriaSubs', { accountIndex: account, networkId: hydNet.id }) : Promise.resolve([])), [st?.unlocked, chain], hydKey);
  const multisigs = useAsync<HydoriaMultisig[]>(() => (st?.unlocked && !compact && chain === 'hydoria' && hydNet ? call('hydoriaMultisigs', { networkId: hydNet.id }) : Promise.resolve([])), [st?.unlocked], `${chain}/${hydNet?.chainDomain}`);
  const target = hydSub?.of === hydKey ? hydSub.target : undefined;
  const curSub = subs.data?.find((x) => x.index === target);
  // 账户自己已改为多签时仍按主账户操作，由后台改走联合签名；这里只找别人建的多签
  const ownAddress = st?.accounts.find((a) => a.index === account)?.address.toLowerCase();
  const curMultisig = multisigs.data?.find((x) => x.address === target && x.member);
  const hydTarget = curSub?.index ?? curMultisig?.address;
  const pickSub = (t?: HydoriaTarget) => setHydSub(t === undefined ? undefined : { of: hydKey, target: t });
  const [hydPreset, setHydPreset] = useState<Partial<HydoriaDraft>>();
  const [tab, setTab] = useState<Tab>(() => (location.hash.slice(1).split('?')[0] as Tab) || 'assets');
  // 资产页随余额恢复，账户管理页已有刷新。其他有选择器的页面只在查询失败时重试。
  const retrySubs = subs.error ? subs.reload : undefined;
  const retryMultisigs = multisigs.error ? multisigs.reload : undefined;
  const retryAccounts = useCallback(() => {
    retrySubs?.();
    retryMultisigs?.();
  }, [retrySubs, retryMultisigs]);
  useLive((retrySubs || retryMultisigs) && ['hreceive', 'hsend', 'hhistory'].includes(tab) ? retryAccounts : undefined, 15000);
  const [addingNet, setAddingNet] = useState(location.hash === '#hdev?add');
  const [draft, setDraft] = useState(initialDraft);
  const [resumeId, setResumeId] = useState<string>();
  const owner = st?.accounts.find(a => a.index === account)?.address;
  const ownDraft = draft && draft.account === account && draft.address === owner ? draft : undefined;
  useEffect(() => {
    if (!st) return;
    if (chain === 'hydoria' && resumeId && hydNet && tab === 'hdev' && ownDraft && st.unlocked) {
      setTab(hydNet.id === resumeId ? 'hsend' : 'hassets');
      return;
    }
    if (!st.unlocked || !ownDraft || chain !== 'hydoria' || !['hdev', 'hsend'].includes(tab) || hydNet) {
      setDraft(undefined);
      setResumeId(undefined);
    }
  }, [st, ownDraft, chain, tab, hydNet, resumeId]);
  const [acctOpen, setAcctOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  async function lockWallet() {
    setMoreOpen(false);
    try {
      await call('lock');
      reload();
    } catch (error) {
      toast(describeError(error), 'bad');
    }
  }
  const [authHintOff, setAuthHintOff] = useState(() => localStorage.getItem('pqw.authHintOff') === '1');
  // 选中的保险箱地址；'new' 为“创建或加入”；null 为普通账户
  const [vault, setVaultState] = useState<string | null>(() => localStorage.getItem(VAULT_KEY));
  const setVault = (v: string | null) => {
    if (v) localStorage.setItem(VAULT_KEY, v);
    else localStorage.removeItem(VAULT_KEY);
    setVaultState(v);
  };
  const safe = useAsync<SafeListData | undefined>(() => (st?.unlocked ? call('safeList') : Promise.resolve(undefined)), [], st?.unlocked ? st.settings.networkId : 'locked');
  const netVaults = (safe.data?.vaults ?? []).filter((x) => x.networkId === st?.settings.networkId);
  // 弹窗里不做“创建或加入保险箱”：那是长流程，去完整页面
  const vaultMode = chain === 'evm' && vault ? (vault === 'new' ? (compact ? null : 'setup') : netVaults.some((x) => x.address === vault) ? 'vault' : null) : null;
  const tabs: readonly NavItem[] = compact
    ? (vaultMode === 'vault' ? COMPACT_VAULT_TABS : COMPACT_TABS[chain])
    : vaultMode === 'vault' ? VAULT_TABS : vaultMode === 'setup' ? SETUP_TABS : CHAIN_TABS[chain];
  const isGlobal = !compact && GLOBAL_TABS.some(([k]) => k === tab);
  const setChain = (c: Chain) => {
    if (c !== 'hydoria') setHydSub(undefined);
    localStorage.setItem(CHAIN_KEY, c);
    setChainState(c);
  };
  useEffect(() => {
    if (!st?.unlocked || (chain === 'evm' && vault && !safe.data && !safe.error)) return;
    if (!isGlobal && !tabs.some(([k]) => k === tab)) setTab(tabs[0]![0] as Tab);
  }, [chain, vaultMode, vault, st?.unlocked, !!safe.data, safe.error]);
  // 切换链、账户或保险箱时离开全局页面，回到该账户的首页
  const leaveGlobal = () => {
    if (isGlobal) setTab(tabs[0]![0] as Tab);
  };
  useEffect(() => onEvent(({ forgottenVault, vaultImported }) => {
    reload();
    if (vaultImported || typeof forgottenVault === 'string') safe.reload();
    if (typeof forgottenVault !== 'string') return;
    const removed = forgottenVault.toLowerCase();
    // 每个窗口独立选择，不能清掉另一个窗口刚选中的保险箱。
    setVaultState(current => current?.toLowerCase() === removed ? null : current);
    if (localStorage.getItem(VAULT_KEY)?.toLowerCase() === removed) localStorage.removeItem(VAULT_KEY);
  }), [reload, safe.reload]);
  // 弹窗和完整页各自保留选择，重新聚焦时同步给网站连接和 AI 助手。
  const ctxVault = vaultMode === 'vault' ? vault : null;
  const rememberSelection = () => call('setUiContext', { context: { chain, accountIndex: account, vault: ctxVault } });
  useEffect(() => {
    if (st?.unlocked && !document.hidden) void rememberSelection().catch(() => {});
  }, [st?.unlocked, chain, account, ctxVault, st?.settings.networkId, btc.data?.network]);
  useEffect(() => {
    if (!st?.unlocked) return;
    // 返回已打开的页面时，也可能只有页面里的控件收到焦点。
    const sync = (event: FocusEvent) => {
      if (event.target === window || st.selectedAccount !== account || st.selectedVault !== ctxVault) {
        void rememberSelection().catch(() => {});
      }
    };
    window.addEventListener('focus', sync, true);
    return () => window.removeEventListener('focus', sync, true);
  }, [st?.unlocked, st?.selectedAccount, st?.selectedVault, chain, account, ctxVault]);
  useEffect(() => {
    location.hash = tab;
    document.querySelector('.content')?.scrollTo?.(0, 0);
  }, [tab]);
  // 定期刷新锁定状态（空闲超时后自动锁定）
  useEffect(() => {
    const t = setInterval(reload, 30_000);
    return () => clearInterval(t);
  }, [reload]);

  if (error) return <div className="center-shell"><div className="center-card"><ErrorText error={error} /></div></div>;
  if (!st) return <div className="center-shell"><div className="spinner" /></div>;
  if (!st.exists) {
    if (!compact) return <><Onboarding onDone={reload} /><Toasts /></>;
    // 创建、导入要抄写和核对助记词，弹窗一失焦就关：放在完整页面做
    return (
      <div className="center-shell compact">
        <div className="center-card" style={{ textAlign: 'center' }}>
          <Brand />
          <div className="unlock-ic"><Icon name="wallet" size={26} /></div>
          <h2>{tr('还没有钱包')}</h2>
          <p className="lead">{tr('EVM、比特币、Hydoria · 抗量子多签保险箱')}</p>
          <button className="primary large block" data-testid="popup-setup" onClick={() => openFull()}><Icon name="plus" size={16} />{tr('创建或导入钱包')}</button>
        </div>
      </div>
    );
  }
  if (!st.unlocked) return <><Unlock onDone={reload} compact={compact} /><Toasts /></>;

  const sendPreset = !hydNet || hydNet.id === resumeId ? ownDraft ?? hydPreset : hydPreset;
  const netOptions: NetOption[] = [
    ...(hyd.data?.networks ?? []).map((n) => ({ value: `hyd:${n.id}`, name: /^Hydoria\b/i.test(n.name) ? n.name : `Hydoria ${n.name}`, group: tr('Hydoria 公链'), testnet: n.kind !== 'mainnet' })),
    ...(!hydNet ? [{ value: 'hyd:offline', name: 'Hydoria', group: tr('Hydoria 公链'), sub: tr('未连接网络') }] : []),
    { value: 'hyd:add', name: tr('添加 Hydoria 网络'), group: tr('Hydoria 公链') },
    ...st.networks.filter((n) => !n.testnet && !n.custom).map((n) => ({ value: n.id, name: n.name, group: tr('EVM 主网') })),
    ...st.networks.filter((n) => n.testnet || n.custom).map((n) => ({ value: n.id, logoId: evmLogoId(n, hyd.data?.networks), name: n.name, group: tr('EVM 测试网（无真实价值）'), testnet: true, sub: n.custom ? tr('自定义') : undefined })),
    ...BTC_NETS.map(([k, l]) => ({ value: `btc:${k}`, name: tr('比特币 {l}', { l }), group: tr('比特币'), testnet: k !== 'bitcoin' })),
  ];
  const netValue = chain === 'btc' && btc.data ? `btc:${btc.data.network}` : chain === 'hydoria' ? (hydNet ? `hyd:${hydNet.id}` : 'hyd:offline') : st.settings.networkId;
  const logoId = netOptions.find(o => o.value === netValue)?.logoId ?? netValue;
  const configureHydoria = () => {
    if (!compact) { setAddingNet(true); return setTab('hdev'); }
    if (!ownDraft || hydNet || tab !== 'hsend') return openFull('hdev?add');
    // 先在后台创建完整页，收到草稿后再激活，避免弹窗提前关闭。
    const channel = new BroadcastChannel(crypto.randomUUID());
    const timeout = setTimeout(() => channel.close(), 10000);
    channel.onmessage = () => {
      channel.postMessage(ownDraft);
      channel.close();
      clearTimeout(timeout);
    };
    void chrome.tabs.create({ active: false, url: chrome.runtime.getURL('/wallet.html#hdev/' + channel.name) }).catch((error) => {
      channel.close();
      clearTimeout(timeout);
      throw error;
    });
  };
  const pickNetwork = async (v: string) => {
    if (v === 'hyd:offline') {
      setChain('hydoria');
      setTab('hassets');
      return;
    }
    if (v === 'hyd:add') {
      setChain('hydoria');
      return configureHydoria();
    }
    if (v.startsWith('hyd:')) {
      await call('hydoriaSelect', { id: v.slice(4) });
      hyd.reload();
      setChain('hydoria');
    } else if (v.startsWith('btc:')) {
      const network = v.slice(4);
      if (btc.data?.network !== network) {
        await call('setBtcConfig', { config: { network } });
        btc.reload();
      }
      setChain('btc');
    } else {
      await call('setNetwork', { networkId: v });
      setChain('evm');
      reload();
    }
    leaveGlobal();
  };
  const acctValue = chain === 'evm' && vaultMode === 'vault' ? `v:${vault}` : chain === 'evm' && vaultMode === 'setup' ? 'new' : `a:${account}`;
  const pickAccount = (x: string) => {
    setAcctOpen(false);
    if (x.startsWith('a:')) {
      setAccount(Number(x.slice(2)));
      setVault(null);
    } else if (x === 'new') {
      setVault('new');
      if (compact) return openFull('vsetup');
    } else setVault(x.slice(2));
    leaveGlobal();
  };
  const acc = st.accounts.find((a) => a.index === account) ?? st.accounts[0]!;
  const hydAcc = curSub ? { address: curSub.address, label: curSub.name || tr('子账户 {index}', { index: curSub.index }) } : curMultisig ? { address: curMultisig.address, label: curMultisig.label ?? tr('多签账户') } : acc;
  const curVault = vaultMode === 'vault' ? netVaults.find((x) => x.address === vault) : undefined;
  const allTabs: readonly NavItem[] = [...tabs, ...GLOBAL_TABS];
  const title = allTabs.find(([k]) => k === tab)?.[1] ?? '';
  const go = (t: string) => {
    if (compact && t === 'haccounts') return openFull(t); // 弹窗里没有账户管理
    if (t !== 'hsend') setHydPreset(undefined);
    setAddingNet(false);
    setTab(t as Tab);
  };
  const openChat = () => chrome.tabs.create({ url: chrome.runtime.getURL('/chat.html') });
  // 弹窗 AI 页签绑定的对象：与界面当前选中的链、网络、账户或保险箱一致
  const aiScope: AiScope | null = vaultMode === 'vault' && vault ? { chain: 'vault', networkId: st.settings.networkId, vault }
    : chain === 'btc' ? (btc.data ? { chain: 'btc', network: btc.data.network, accountIndex: account } : null)
    : chain === 'hydoria' ? (hydNet ? { chain: 'hydoria', networkId: hydNet.id, accountIndex: account } : null)
    : { chain: 'evm', networkId: st.settings.networkId, accountIndex: account };

  const acctMenu = (
        <Popover align="left" open={acctOpen} setOpen={setAcctOpen} trigger={
          <button className="acct-chip" onClick={() => setAcctOpen(!acctOpen)} data-testid="account" data-value={acctValue} aria-haspopup="menu" aria-expanded={acctOpen}>
            {curVault ? <span className="avatar vault-av" style={{ width: 34, height: 34 }}><Icon name="vault" size={17} /></span>
              : vaultMode === 'setup' ? <span className="avatar vault-av" style={{ width: 34, height: 34 }}><Icon name="plus" size={17} /></span>
              : <Avatar seed={acc.address} size={34} />}
            <span className="meta">
              <div className="name">{curVault ? curVault.label : vaultMode === 'setup' ? tr('新保险箱') : acc.label}</div>
              <div className="addr">{curVault ? tr('{threshold}/{length} 签 · {2}', { threshold: curVault.threshold, length: curVault.members.length, 2: short(curVault.address) }) : vaultMode === 'setup' ? tr('创建或加入') : chain === 'btc' ? <BtcAccountAddress key={`${btc.data?.network}/${account}`} account={account} /> : short(acc.address)}</div>
            </span>
            <Icon name="chevronDown" size={16} className="muted" />
          </button>
        }>
          <div className="menu-section">{tr('普通账户')}</div>
          {st.accounts.map((a) => (
            <button key={a.index} className={`menu-item ${acctValue === `a:${a.index}` ? 'on' : ''}`} data-acct={`a:${a.index}`} onClick={() => pickAccount(`a:${a.index}`)}>
              <Avatar seed={a.address} size={28} />
              <span className="meta"><div>{a.label}</div><div className="sub">{chain === 'btc' ? <BtcAccountAddress key={`${btc.data?.network}/${a.index}`} account={a.index} /> : short(a.address)}</div></span>
              {acctValue === `a:${a.index}` && <Icon name="check" size={16} className="check" />}
            </button>
          ))}
          {chain === 'evm' && (
            <>
              <div className="menu-section">{tr('抗量子保险箱 · 多人签名')}</div>
              <div className="menu-hint small muted" data-testid="menu-vault-hint">{tr('保险箱身份看成员指纹，不是账户地址')}</div>
              {netVaults.map((x) => (
                <button key={x.address} className={`menu-item ${acctValue === `v:${x.address}` ? 'on' : ''}`} data-acct={`v:${x.address}`} onClick={() => pickAccount(`v:${x.address}`)}>
                  <span className="avatar vault-av" style={{ width: 28, height: 28 }}><Icon name="vault" size={15} /></span>
                  <span className="meta"><div>{x.label} <span className="badge">{x.threshold}/{x.members.length}</span></div><div className="sub">{short(x.address)}{x.members.filter((m) => m.ownerIndex !== undefined).map((m) => tr(' · 我是成员 {role} · 指纹 {1}…', { role: m.role, 1: m.fingerprint.slice(0, 6) })).join('') || tr(' · 仅查看')}</div></span>
                  {acctValue === `v:${x.address}` && <Icon name="check" size={16} className="check" />}
                </button>
              ))}
              <button className="menu-item" data-acct="new" onClick={() => pickAccount('new')}>
                <span className="avatar vault-av" style={{ width: 28, height: 28 }}><Icon name="shield" size={15} /></span>
                <span className="meta"><div>{tr('创建或加入保险箱')}</div><div className="muted small">{tr('后量子签名，多位成员共同批准')}</div></span>
              </button>
            </>
          )}
          <div className="menu-sep" />
          {compact ? (
            <button className="menu-item" data-testid="menu-manage-full" onClick={() => openFull('settings')}><Icon name="external" size={16} />{tr('在完整页面管理账户')}</button>
          ) : (
            <>
          <button className="menu-item" data-testid="menu-add-account" onClick={async () => {
            const list = await call<Account[]>('addAccount');
            reload();
            pickAccount(`a:${list[list.length - 1]!.index}`);
          }}><Icon name="plus" size={16} />{tr('添加账户')}</button>
          <button className="menu-item" onClick={() => { setAcctOpen(false); setTab('settings'); setTimeout(() => document.getElementById('set-accounts')?.scrollIntoView({ block: 'start' }), 50); }}>
            <Icon name="edit" size={16} />{tr('管理与重命名账户')}</button>
            </>
          )}
        </Popover>
  );
  const body = (
    <>
          {!st.backupConfirmed && (
            <Callout kind="warn" title={tr('尚未完成助记词备份')} action={<button className="small" onClick={() => (compact ? openFull('settings') : setTab('settings'))}>{tr('去备份')}</button>}>
            </Callout>
          )}
          {!compact && !st.hasAuthenticator && !authHintOff && (tab === 'assets' || tab === 'vault') && (
            <Callout icon="fingerprint" title={tr('建议启用系统验证')} testid="auth-hint" action={<>
              <button className="primary small" onClick={() => setTab('settings')}>{tr('去启用')}</button>
              <button className="ghost small" onClick={() => { localStorage.setItem('pqw.authHintOff', '1'); setAuthHintOff(true); }} data-testid="auth-hint-off">{tr('不再提醒')}</button>
            </>}>{tr('每笔确认都要本人验证。')}</Callout>
          )}
          {vaultMode === 'setup' && tab === 'vsetup' && <VaultSetup state={st} onCreated={(a) => { safe.reload(); setVault(a); setTab('vault'); }} />}
          {compact && vaultMode === 'vault' && vault && <VaultCompact address={vault} proposals={safe.data?.proposals ?? []} onFull={(t: string) => openFull(t)} />}
          {!compact && vaultMode === 'vault' && vault && tab === 'vault' && <VaultHome address={vault} state={st} account={account} onNav={go} />}
          {vaultMode === 'vault' && vault && tab === 'vsend' && <VaultSend address={vault} state={st} account={account} onNav={go} />}
          {vaultMode === 'vault' && vault && tab === 'pending' && <VaultPending address={vault} state={st} />}
          {vaultMode === 'vault' && vault && tab === 'members' && <VaultMembers address={vault} state={st} account={account} onNav={go} />}
          {chain === 'evm' && !vaultMode && tab === 'assets' && <Assets logoId={logoId} key={`${st.settings.networkId}:${account}`} account={account} state={st} hasVault={netVaults.length > 0} onVault={() => { setVault('new'); if (compact) return openFull('vsetup'); leaveGlobal(); }} onNav={go} onChat={openChat} />}
          {chain === 'evm' && !vaultMode && tab === 'send' && <Send key={`${st.settings.networkId}:${account}`} account={account} state={st} onNav={go} />}
          {chain === 'evm' && !vaultMode && tab === 'receive' && <Receive account={acc} state={st} />}
          {chain === 'btc' && tab === 'assets' && btc.data && <BtcAssets key={`${account}/${btc.data.network}/${btc.data.esploraUrl}`} account={account} config={btc.data} onConfig={btc.reload} compact={compact} />}
          {chain === 'btc' && tab === 'send' && btc.data && <BtcSend key={`${account}/${btc.data.network}/${btc.data.esploraUrl}`} account={account} config={btc.data} compact={compact} />}
          {chain === 'hydoria' && !hydNet && hyd.data && ['hassets', 'hsend', 'hhistory'].includes(tab) &&
            <Callout title={tr('未连接网络')} action={<button className="small" data-testid="hydoria-configure" onClick={configureHydoria}>{tr('添加 Hydoria 网络')}</button>} />}
          {chain === 'hydoria' && hydNet && ['hassets', 'hsend', 'hreceive', 'hhistory'].includes(tab) && <HydoriaAccountPicker label={tr('操作账户')} subs={subs.data ?? []} multisigs={multisigs.data ?? []} own={ownAddress} value={hydTarget} onPick={pickSub} />}
          {chain === 'hydoria' && hyd.data && tab === 'hassets' && <HydoriaAssets key={JSON.stringify([account, hydNet?.id, hydTarget])} address={hydAcc.address} account={account} sub={hydTarget} net={hydNet} retryAccounts={retryAccounts} onNav={(t, p) => { setHydPreset(p); go(t); }} />}
          {chain === 'hydoria' && tab === 'hreceive' && <Receive account={hydAcc} state={st} hydoriaName={hydNet?.name ?? 'Hydoria'} sub={curSub ? 'sub' : (curMultisig || multisigs.data?.some((x) => x.address === ownAddress)) ? 'multisig' : hydNet && !compact && !multisigs.data ? 'unknown' : undefined} />}
          {chain === 'hydoria' && hyd.data && tab === 'hsend' && <HydoriaSend key={`${account}/${hydNet?.id}/${hydTarget}/${JSON.stringify(hydPreset)}`} account={account} sub={hydTarget} address={acc.address} net={hydNet} preset={sendPreset} onDraft={setDraft} onNav={go} />}
          {chain === 'hydoria' && hyd.data && tab === 'hhistory' && <HydoriaHistory key={JSON.stringify([account, hydNet?.id, hydTarget])} address={hydAcc.address} net={hydNet} state={st} />}
          {!compact && chain === 'hydoria' && tab === 'haccounts' && (hydNet
            ? <HydoriaAccounts key={hydKey} account={account} main={acc} address={hydAcc.address} label={hydAcc.label} sub={hydTarget} net={hydNet} subs={subs} multisigs={multisigs} onPick={pickSub} draft={agentDraft?.account === account ? agentDraft : undefined} />
            : hyd.data && <Callout title={tr('未连接网络')} action={<button className="small" onClick={configureHydoria}>{tr('添加 Hydoria 网络')}</button>} />)}
          {chain === 'hydoria' && tab === 'hdev' && hyd.data && <HydoriaDev data={hyd.data} adding={addingNet} setAdding={setAddingNet} onChanged={() => { hyd.reload(); reload(); }} onAdded={(n) => {
              if (ownDraft && !hydNet) {
                setResumeId(n.id);
              } else setTab('hassets');
            }} />}
          {chain === 'evm' && !vaultMode && tab === 'history' && <History state={st} chain="evm" address={acc.address} />}
          {chain === 'btc' && btc.data && tab === 'history' && <History state={st} chain="btc" networkId={`btc:${btc.data.network}`} address={`btc:${btc.data.network}:${account}`} />}
          {chain === 'evm' && !vaultMode && tab === 'recipients' && <Recipients />}
          {chain === 'evm' && !vaultMode && tab === 'connections' && <Connections state={st} />}
          {tab === 'pq' && <PqView />}
          {tab === 'settings' && <SettingsView state={st} reload={reload} account={account} />}
          {tab === 'audit' && <Audit />}
    </>
  );

  if (compact) {
    return (
      <div className="app compact" data-testid="popup-app">
        <header className="c-head">
          {acctMenu}
          <span className="spacer" />
          <NetworkSwitcher options={netOptions} value={netValue} onPick={pickNetwork} />
          <Popover open={moreOpen} setOpen={setMoreOpen} trigger={
            <button className="icon-btn" onClick={() => setMoreOpen(!moreOpen)} data-testid="popup-more" aria-haspopup="menu" aria-expanded={moreOpen} title={tr('更多')} aria-label={tr('更多')}><Icon name="more" size={18} /></button>
          }>
            <button className="menu-item" data-testid="popup-expand" onClick={async () => {
              if (tab === 'ai') { openChat(); window.close(); return; }
              try { await rememberSelection(); openFull(tab); } catch (e) { toast(describeError(e), 'bad'); }
            }}><Icon name="external" size={16} />{tr('在完整页面打开')}</button>
            <button className="menu-item" onClick={() => openFull('settings')}><Icon name="settings" size={16} />{tr('设置')}</button>
            <button className="menu-item" onClick={() => { openChat(); window.close(); }}><Icon name="sparkles" size={16} />{tr('AI 助手')}</button>
            <div className="menu-sep" />
            <button className="menu-item" data-testid="lock" onClick={lockWallet}><Icon name="lock" size={16} />{tr('锁定钱包')}</button>
          </Popover>
        </header>
        {tab === 'ai' ? (
          <div className="content ai" key={`${chain}:${tab}`}>
            <PopupChat scope={aiScope} onSettings={() => openFull('settings')} />
          </div>
        ) : (
          <div className="content" key={`${chain}:${tab}`}>
            {body}
          </div>
        )}
        {tabs.length > 1 && (
          <nav className="c-tabs">
            {tabs.map(([k, label, ic]) => (
              <button key={k} className={tab === k ? 'on' : ''} onClick={() => go(k)} data-testid={`tab-${k}`}>
                <Icon name={ic} size={19} /><span>{label}</span>
              </button>
            ))}
          </nav>
        )}
        <Toasts />
      </div>
    );
  }

  return (
    <div className="app">
      <aside className="sidebar">
        <Brand />
        {acctMenu}

        <nav className="nav-group">
          <div className="nav-label">{vaultMode ? tr('保险箱') : chain === 'btc' ? tr('比特币') : chain === 'hydoria' ? 'Hydoria' : tr('钱包')}</div>
          {tabs.map(([k, label, ic]) => (
            <button key={k} className={`nav-item ${tab === k ? 'on' : ''}`} onClick={() => go(k)} data-testid={`tab-${k}`} title={label}>
              <Icon name={ic} /><span>{label}</span>
            </button>
          ))}
        </nav>
        <nav className="nav-group">
          <div className="nav-label">{tr('通用')}</div>
          {GLOBAL_TABS.map(([k, label, ic]) => (
            <button key={k} className={`nav-item ${tab === k ? 'on' : ''}`} onClick={() => go(k)} data-testid={`tab-${k}`} title={tr('{label}（对所有链和账户生效）', { label })}>
              <Icon name={ic} /><span>{label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">
          <button className="nav-item" onClick={openChat} data-testid="open-chat" title={tr('AI 助手（新标签页）')}>
            <Icon name="sparkles" /><span>{tr('AI 助手')}</span><Icon name="external" size={14} className="muted" style={{ marginLeft: 'auto' }} />
          </button>
          <button className="nav-item" onClick={lockWallet} data-testid="lock" title={tr('锁定钱包')}>
            <Icon name="lock" /><span>{tr('锁定')}</span>
          </button>
        </div>
      </aside>

      <main className="main">
        <header className="topbar" data-tab={tab}>
          <h1>{title}</h1>
          <span className="spacer" />
          <NetworkSwitcher options={netOptions} value={netValue} onPick={pickNetwork} />
          <PrefToggles />
        </header>
        <div className="content" key={`${chain}:${tab}`}>
          {body}
        </div>
      </main>
      <Toasts />
    </div>
  );
}
