import { SessionBoundary } from '@/ui/session';
// 对话界面（架构 §10.1）：AI 回复只作为数据渲染（安全 Markdown 子集，无 HTML）；
// 工具调用以卡片显示；页面草稿在沙箱中预览，保存时由用户选择授权账户。
// 每个对话绑定一个对象（一条链上的一个网络 + 一个账户或保险箱），模型只拿到该对象可用的工具。
import { watchBackground } from '@/ui/stale';
import { StrictMode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { call, onEvent } from '../../lib/client';
import { ErrorText, useAsync } from '../../ui/components';
import { Icon } from '../../ui/icons';
import { Empty, NetDot, Popover, Switch, Toasts } from '../../ui/kit';
import '../../ui/ui.css';
import './chat.css';
import { locale, tr } from '@/lib/i18n';
import { syncPrefs } from '../../ui/prefs';
import { PrefToggles } from '../../ui/PrefToggles';
import { Conversation, PageFrame, type ConvRow, type Scope, type ScopeInfo } from './conversation';

document.title = tr('PQ Wallet · 对话');

const CHAIN_NAME: Record<Scope['chain'], string> = { evm: 'EVM', vault: tr('保险箱'), btc: tr('比特币'), hydoria: 'Hydoria' };

function ScopeIcon({ s, size = 30 }: { s: ScopeInfo; size?: number }) {
  if (s.chain === 'vault') return <span className="scope-ic vault" style={{ width: size, height: size }}><Icon name="vault" size={size * 0.5} /></span>;
  const networkId = s.chain === 'btc' ? 'btc:' : s.chain === 'hydoria' ? 'hyd:' : s.logoId ?? String(s.scope.networkId);
  return <NetDot name={s.network} networkId={networkId} testnet={s.testnet} size={size} />;
}

/** 顶部：当前对话绑定的对象，可切换到别的网络、账户或保险箱。 */
function ScopeBar({ info, options, onPick, locked }: { info: ScopeInfo; options: ScopeInfo[]; onPick: (s: ScopeInfo) => void; locked: boolean }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const groups = new Map<string, ScopeInfo[]>([[info.networkKey, []]]); // 当前网络排在最前
  for (const o of options.filter((o) => !q || `${o.network}${o.subject}${o.address}`.toLowerCase().includes(q.toLowerCase()))) {
    const g = groups.get(o.networkKey) ?? [];
    g.push(o);
    groups.set(o.networkKey, g);
  }
  return (
    <div className="scopebar" data-testid="scope-bar" data-scope={info.key} data-chain={info.chain}>
      <Popover open={open} setOpen={setOpen} align="left" trigger={
        <button className="scope-chip" onClick={() => setOpen(!open)} data-testid="scope-picker" title={locked ? tr('这个对话已绑定，切换会进入对应对象的对话') : tr('切换对象')}>
          <ScopeIcon s={options.find(o => o.key === info.key) ?? info} />
          <span className="meta">
            <span className="t" data-testid="scope-label">{info.network} · {info.subject}</span>
            <span className="s">{CHAIN_NAME[info.chain]}{info.address ? ` · ${info.address}` : ''}{info.testnet ? tr(' · 测试网') : ''}</span>
          </span>
          <Icon name="chevronDown" size={16} />
        </button>
      }>
        <div style={{ padding: 6 }}><input autoFocus placeholder={tr('搜索网络或账户')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
        {[...groups.values()].filter((g) => g.length > 0).map((g) => (
          <div key={g[0]!.networkKey}>
            <div className="menu-section">{g[0]!.network}</div>
            {g.map((o) => (
              <button key={o.key} className={`menu-item ${o.key === info.key ? 'on' : ''}`} data-scope-opt={o.key} onClick={() => { setOpen(false); setQ(''); onPick(o); }}>
                <ScopeIcon s={o} size={24} />
                <span className="meta"><span>{o.subject}</span><span className="sub">{CHAIN_NAME[o.chain]}{o.address ? ` · ${o.address}` : ''}</span></span>
                {o.key === info.key && <Icon name="check" size={16} />}
              </button>
            ))}
          </div>
        ))}
      </Popover>
      <div className="abilities" data-testid="scope-abilities">
        {info.abilities.map((a) => <span key={a} className="ability">{a}</span>)}
      </div>
      {info.unavailable && <span className="pill bad">{info.unavailable}</span>}
    </div>
  );
}

function Pages({ version }: { version: number }) {
  const { data, reload } = useAsync<any[]>(() => call('pageList'), [version]);
  const [open, setOpen] = useState<any>(null);
  if (open) return (
    <div className="pages">
      <div className="row" style={{ marginBottom: 12 }}><button className="small" onClick={() => setOpen(null)}><Icon name="chevronLeft" size={15} />{tr('返回')}</button><b>{open.definition.title}</b></div>
      <PageFrame page={open.definition} pageId={open.id} height={520} />
    </div>
  );
  return (
    <div className="pages" data-testid="pages">
      <h2 style={{ margin: '4px 0 14px' }}>{tr('我的页面')}</h2>
      {data?.length === 0 && <Empty icon="layers" title={tr('还没有保存的页面')} />}
      <div className="list">
        {data?.map((p) => (
          <div key={p.id} className="list-row">
            <span className="ic-circle accent"><Icon name="layers" size={18} /></span>
            <div className="meta"><b>{p.title}</b><div className="small muted">{tr('授权账户')}{' '}{p.capability.accountIds.map((i: number) => i + 1).join(tr('、'))}{' '}{tr('· 操作')}{' '}{p.capability.allowedOperations.join(tr('、')) || tr('只读')}{' '}{tr('· 到期 {0}', { 0: new Date(p.capability.expiresAt).toLocaleDateString(locale()) })}</div></div>
            <button className="small" onClick={async () => setOpen(await call('pageGet', { id: p.id }))} data-testid="open-page">{tr('打开')}</button>
            <button className="small ghost" onClick={async () => { await call('pageDelete', { id: p.id }); reload(); }} title={tr('删除')}><Icon name="trash" size={15} /></button>
          </div>
        ))}
      </div>
    </div>
  );
}

const FOLLOW_KEY = 'pqw-chat-follow';

function App() {
  const { data: st, error } = useAsync<any>(() => call('state'), []);
  useEffect(() => { syncPrefs(st?.settings); }, [st?.settings?.language, st?.settings?.theme]);
  const { data: cfg } = useAsync<any>(() => call('aiConfig'), []);
  const [version, setVersion] = useState(0);
  const { data: list } = useAsync<ConvRow[]>(() => (st?.unlocked ? call('chatList') : Promise.resolve([])), [version, st?.unlocked]);
  const { data: scopes, reload: reloadScopes } = useAsync<{ current: ScopeInfo; options: ScopeInfo[] }>(() => (st?.unlocked ? call('aiScope') : Promise.resolve(null as any)), [st?.unlocked]);
  const [follow, setFollowState] = useState(() => localStorage.getItem(FOLLOW_KEY) !== 'off');
  const setFollow = (v: boolean) => { setFollowState(v); localStorage.setItem(FOLLOW_KEY, v ? 'on' : 'off'); };
  const [active, setActive] = useState<ScopeInfo | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const [tab, setTab] = useState<'chat' | 'pages'>('chat');
  const [q, setQ] = useState('');
  const listRef = useRef<ConvRow[] | undefined>(list);
  listRef.current = list;

  /** 切到某个对象：进入它最近的对话；没有就开一个新对话。 */
  const enter = (s: ScopeInfo) => {
    setActive(s);
    setCurrent(listRef.current?.find((c) => c.scopeKey === s.key)?.id ?? null);
    setTab('chat');
  };
  // 首次加载、以及“跟随钱包”时钱包界面切换网络/账户/保险箱
  useEffect(() => {
    if (!scopes) return;
    if (!active || follow) enter(scopes.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopes?.current.key, list === undefined]);
  useEffect(() => onEvent((e) => { if (e.event === 'uiContext' || e.event === 'changed') reloadScopes(); }), [reloadScopes]);
  useEffect(() => { if (follow && scopes) enter(scopes.current); /* 重新打开跟随时立即对齐 */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [follow]);

  if (error) return <div className="center-shell"><ErrorText error={error} /></div>;
  if (!st || !cfg) return <div className="center-shell muted">{tr('加载中…')}</div>;
  if (!st.unlocked) return <div className="center-shell"><div className="center-card"><Empty icon="lock" title={tr('钱包已锁定')}>{tr('请先在钱包中解锁，然后刷新本页。')}</Empty><p style={{ textAlign: 'center', marginTop: 12 }}><a style={{ fontWeight: 600 }} href="/wallet.html" target="_blank" rel="noreferrer" data-testid="chat-open-wallet">{tr('打开钱包')}</a>{' '}<button className="small" onClick={() => location.reload()}>{tr('刷新')}</button></p></div></div>;
  if (!cfg.config) return <div className="center-shell"><div className="center-card"><Empty icon="sparkles" title={tr('尚未配置 AI 服务')}>{tr('请在钱包“设置 → AI 助手”中配置。')}</Empty><p style={{ textAlign: 'center', marginTop: 12 }}><a style={{ fontWeight: 600 }} href="/wallet.html#settings" target="_blank" rel="noreferrer" data-testid="chat-open-settings">{tr('去设置')}</a>{' '}<button className="small" onClick={() => location.reload()}>{tr('刷新')}</button></p></div></div>;
  if (!scopes || !active) return <div className="center-shell muted">{tr('加载中…')}</div>;

  // 会话列表：按网络分组，组内按对象（账户或保险箱）
  const rows = (list ?? []).filter((c) => !q || c.title.toLowerCase().includes(q.toLowerCase()) || (c.scope && `${c.scope.network}${c.scope.subject}`.toLowerCase().includes(q.toLowerCase())));
  const groups = new Map<string, { name: string; items: ConvRow[] }>();
  for (const c of rows) {
    const k = c.scope?.networkKey ?? 'legacy';
    const g = groups.get(k) ?? { name: c.scope?.network ?? tr('未绑定（旧对话）'), items: [] };
    g.items.push(c);
    groups.set(k, g);
  }
  const pick = (c: ConvRow) => {
    if (c.scope && c.scope.key !== active.key) {
      setActive(c.scope);
      if (follow && c.scope.key !== scopes.current.key) setFollow(false);
    }
    setCurrent(c.id);
    setTab('chat');
  };
  return (
    <div className="chat-app">
      <aside className="chat-side">
        <div className="brand"><span className="brand-mark"><Icon name="sparkles" size={16} /></span>{tr('AI 助手')}</div>
        <button className="primary" onClick={() => { setCurrent(null); setTab('chat'); }} data-testid="new-chat"><Icon name="plus" size={16} />{tr('新对话')}</button>
        <label className="follow row" title={tr('钱包里切换网络、账户或保险箱时，自动进入对应的对话')}>
          <span className="small" style={{ flex: 1 }}>{tr('跟随钱包当前选择')}</span>
          <Switch checked={follow} onChange={setFollow} testid="follow-wallet" />
        </label>
        <div className="search-in"><Icon name="search" size={15} /><input placeholder={tr('搜索对话')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div className="convlist" data-testid="conv-list">
          {groups.size === 0 && <p className="small muted" style={{ padding: '8px 10px' }}>{tr('还没有对话')}</p>}
          {[...groups.entries()].map(([k, g]) => (
            <div key={k} className="conv-group" data-testid="conv-group">
              <div className="menu-section">{g.name}</div>
              {g.items.map((c) => (
                <div key={c.id} className={`conv-item ${c.id === current && tab === 'chat' ? 'on' : ''}`} data-testid="conv-item" data-scope={c.scopeKey ?? ''} onClick={() => pick(c)}>
                  <span className="meta">
                    <span className="t">{c.title || tr('未命名')}</span>
                    <span className="s">{c.scope ? c.scope.subject : tr('首次发送时绑定当前对象')}</span>
                  </span>
                  <button className="icon-btn" onClick={async (e) => { e.stopPropagation(); await call('chatDelete', { id: c.id }); if (current === c.id) setCurrent(null); setVersion((v) => v + 1); }} title={tr('删除对话')}><Icon name="trash" size={14} /></button>
                </div>
              ))}
            </div>
          ))}
        </div>
        <div className="sidebar-foot">
          <button className={`nav-item ${tab === 'pages' ? 'on' : ''}`} onClick={() => setTab('pages')} data-testid="tab-pages"><Icon name="layers" size={18} />{tr('我的页面')}</button>
          <button className="nav-item" onClick={async () => { if (confirm(tr('清除全部对话记录？'))) { await call('chatClearAll'); setCurrent(null); setVersion((v) => v + 1); } }} data-testid="clear-chats"><Icon name="trash" size={18} />{tr('清除全部对话')}</button>
          <div className="small muted" style={{ padding: '6px 10px' }}>{tr('模型：{model}', { model: cfg.config.model })}</div>
        </div>
      </aside>
      <main className="chat-main">
        {tab === 'chat' ? (
          <>
            <ScopeBar info={active} options={scopes.options} locked={!!current} onPick={(s) => { if (follow && s.key !== scopes.current.key) setFollow(false); enter(s); }} />
            <Conversation key={`${active.key}|${current ?? 'new'}`} id={current} scope={active} onChanged={(id) => { if (id) setCurrent(id); setVersion((v) => v + 1); }} />
          </>
        ) : <Pages version={version} />}
      </main>
      <Toasts />
    </div>
  );
}

watchBackground();
createRoot(document.getElementById('root')!).render(<StrictMode><SessionBoundary><App /><PrefToggles className="corner" /></SessionBoundary></StrictMode>);
