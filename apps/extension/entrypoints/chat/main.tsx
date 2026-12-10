// 对话界面（架构 §10.1）：AI 回复只作为数据渲染（安全 Markdown 子集，无 HTML）；
// 工具调用以卡片显示；页面草稿在沙箱中预览，保存时由用户选择授权账户。
// 每个对话绑定一个对象（一条链上的一个网络 + 一个账户或保险箱），模型只拿到该对象可用的工具。
import { watchBackground } from '@/ui/stale';
import { StrictMode, useEffect, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { call, onEvent } from '../../lib/client';
import type { PageDefinition } from '../../lib/page-dsl';
import { ErrorText, describeError, useAsync, useLive } from '../../ui/components';
import { Icon } from '../../ui/icons';
import { Empty, NetDot, Popover, Switch, Toasts } from '../../ui/kit';
import '../../ui/ui.css';
import './chat.css';

document.title = tr('PQ Wallet · 对话');
import { getLang, locale, tr } from '@/lib/i18n';
import { effectiveTheme, syncPrefs } from '../../ui/prefs';
import { PrefToggles } from '../../ui/PrefToggles';
import { ResultCard } from './ResultCards';

type ChatMsg =
  | { role: 'user'; text: string }
  | { role: 'assistant'; text: string; toolCalls?: { id: string; name: string; args: unknown }[] }
  | { role: 'tool'; toolCallId: string; name: string; result: unknown; planId?: string; page?: PageDefinition; error?: string; web?: WebCard; consent?: { kind: 'full-address'; status: 'pending' | 'granted' | 'denied'; at: number; webHosts?: string[] } };

interface WebCard {
  status: 'pending' | 'needs-permission' | 'done' | 'denied' | 'failed';
  req: { url: string; host: string; method: 'GET' | 'POST'; body?: string };
  assessment: { level: 'known' | 'neutral' | 'caution'; findings: string[]; ref?: string };
}
type WebDecide = (toolCallId: string, decision: 'once' | 'trust' | 'deny') => Promise<void>;

// ---- 安全 Markdown 子集：段落、列表、行内代码、粗体；全部生成 React 文本节点 ----
function inline(s: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(`[^`]+`|\*\*[^*]+\*\*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push(s.slice(last, m.index));
    const t = m[0];
    out.push(t.startsWith('`') ? <code key={m.index}>{t.slice(1, -1)}</code> : <b key={m.index}>{t.slice(2, -2)}</b>);
    last = m.index + t.length;
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}

export function SafeMarkdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length) blocks.push(<ul key={blocks.length}>{list.map((l, i) => <li key={i}>{inline(l)}</li>)}</ul>);
    list = [];
  };
  for (const line of text.split('\n')) {
    const li = /^\s*(?:[-*]|\d+\.)\s+(.*)$/.exec(line);
    if (li) list.push(li[1]!);
    else {
      flush();
      if (line.trim()) blocks.push(<p key={blocks.length}>{inline(line.replace(/^#+\s*/, ''))}</p>);
    }
  }
  flush();
  return <div className="md">{blocks}</div>;
}

// ---- 沙箱页面框架 ----
export function PageFrame({ page, pageId, height = 360 }: { page: PageDefinition; pageId?: string; height?: number }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [data, setData] = useState<Record<string, unknown>>({});
  useEffect(() => {
    if (pageId) call('pageData', { id: pageId }).then(setData, () => {});
  }, [pageId]);
  useEffect(() => {
    const post = (m: unknown) => ref.current?.contentWindow?.postMessage(m, '*');
    post({ type: 'render', page, data });
    const l = async (e: MessageEvent) => {
      if (e.source !== ref.current?.contentWindow) return; // 只接受本框架
      const m = e.data;
      if (m?.type === 'ready') post({ type: 'render', page, data });
      if (m?.type === 'action' && typeof m.actionId === 'string') {
        if (!pageId) return post({ type: 'status', text: tr('草稿预览：保存页面后才能执行操作') });
        try {
          await call('pageAction', { id: pageId, actionId: m.actionId, values: m.values && typeof m.values === 'object' ? m.values : {} });
          post({ type: 'status', text: tr('已打开钱包确认窗口，请在窗口中核对并批准') });
        } catch (x) {
          post({ type: 'status', text: tr('未能创建请求：{0}', { 0: describeError(x) }) });
        }
      }
    };
    window.addEventListener('message', l);
    return () => window.removeEventListener('message', l);
  }, [page, pageId, data]);
  return <iframe ref={ref} className="pageframe" src={`/sandbox.html?lang=${getLang()}&theme=${effectiveTheme()}`} sandbox="allow-scripts" style={{ height }} title={page.title} data-testid="page-frame" />;
}

function SavePage({ page, onSaved }: { page: PageDefinition; onSaved: () => void }) {
  const { data: st } = useAsync<any>(() => call('state'), []);
  const [ids, setIds] = useState<number[]>([0]);
  const [err, setErr] = useState<unknown>();
  const [done, setDone] = useState(false);
  const ops = [...new Set((page.actions ?? []).map((a) => a.tool))];
  if (done) return <p className="okc small">{tr('页面已保存，可在“我的页面”中打开')}</p>;
  return (
    <div className="card small" data-testid="save-page">
      <b>{tr('保存页面并授权')}</b>
      <p className="muted">{tr('该页面可以读取所选账户的余额与记录')}{ops.length ? tr('，并可发起：{0}', { 0: ops.join(tr('、')) }) : ''}{tr('。每次操作需单独批准，授权 90 天。')}</p>
      {st?.accounts?.map((a: any) => (
        <label key={a.index} className="row"><input type="checkbox" style={{ width: 'auto' }} checked={ids.includes(a.index)} onChange={(e) => setIds(e.target.checked ? [...ids, a.index] : ids.filter((i) => i !== a.index))} /> {a.label}</label>
      ))}
      <button className="primary" disabled={ids.length === 0} data-testid="save-page-btn" onClick={async (e) => {
        if (!e.nativeEvent.isTrusted) return;
        try { await call('pageSave', { definition: page, accountIds: ids }); setDone(true); onSaved(); } catch (x) { setErr(x); }
      }}>{tr('保存')}</button>
      <ErrorText error={err} />
    </div>
  );
}

const TOOL_LABEL: Record<string, string> = {
  fetchUrl: tr('访问网页'),
  listApprovals: tr('查询授权'), simulateTransfer: tr('转账前模拟'), getTransaction: tr('查询单笔交易'), getTokenInfo: tr('核对代币'), checkAddress: tr('核对地址'), getFullAddresses: tr('完整地址'),
  listAccounts: tr('查询账户'), getBalances: tr('查询余额'), getHistory: tr('查询记录'), listRecipients: tr('查询收款人'),
  createTransferIntent: tr('创建转账意图'), createRevokeApprovalIntent: tr('创建撤销授权意图'), getHydoriaBalances: tr('查询 Hydoria 余额'), createHydoriaIntent: tr('创建 Hydoria 意图'), draftPage: tr('生成页面草稿'),
  getBtcBalance: tr('查询比特币余额'), createBtcTransferIntent: tr('创建比特币转账意图'), getVaultStatus: tr('查询保险箱状态'), createVaultPaymentProposal: tr('发起保险箱付款提案'),
};

const EXEC: Record<string, string> = { signed: tr('已签名'), submitted: tr('已发出'), included: tr('已上链'), finalized: tr('已确认'), failed: tr('执行失败'), dropped: tr('已作废'), unknown: tr('核对中') };

/** 转账意图的结果：等待批准 / 已拒绝 / 已发出（交易哈希）。批准与拒绝只在确认窗口完成，这里只显示结果。 */
function PlanOutcome({ planId }: { planId: string }) {
  const o = useAsync<{ status: string; txHash?: string; execStatus?: string }>(() => call('planOutcome', { planId }), [planId]);
  useLive(o.reload, o.data?.status === 'awaiting' || (o.data?.execStatus && !['finalized', 'failed', 'dropped'].includes(o.data.execStatus)) ? 3000 : undefined);
  const d = o.data;
  if (!d || d.status === 'awaiting') return <div className="small" data-testid="plan-outcome" data-status="awaiting">{tr('请在确认窗口核对后批准或拒绝。')}</div>;
  if (d.status === 'rejected') return <div className="small warnc" data-testid="plan-outcome" data-status="rejected">{tr('你已拒绝这笔交易（或关闭了确认窗口），没有发出。')}</div>;
  if (d.status === 'expired') return <div className="small warnc" data-testid="plan-outcome" data-status="expired">{tr('确认窗口已过期，没有发出。可以重新发起。')}</div>;
  if (d.status === 'approved')
    return (
      <div className="small okc" data-testid="plan-outcome" data-status="approved">{tr('你已批准：')}{EXEC[d.execStatus ?? ''] ?? tr('已发出')}{d.txHash && <>{' '}{tr('· 交易')}{' '}<span className="mono">{d.txHash.slice(0, 10)}…{d.txHash.slice(-6)}</span></>}
      </div>
    );
  return <div className="small muted" data-testid="plan-outcome">{tr('状态：{status}', { status: d.status })}</div>;
}

/** 网站评估的各条结论。level 决定颜色：caution 警告，known 正常，其余中性。 */
const WEB_FINDING = (code: string, ref?: string): { text: string; tone: 'ok' | 'warn' | 'muted' } => {
  switch (code) {
    case 'KNOWN_SITE': return { text: tr('常见网站（{ref}）', { ref: ref ?? '' }), tone: 'ok' };
    case 'LOOKALIKE': return { text: tr('域名和 {ref} 很像但不是它，可能是仿冒', { ref: ref ?? '' }), tone: 'warn' };
    case 'PUNYCODE': return { text: tr('域名含特殊编码字符，可能伪装成别的网站'), tone: 'warn' };
    case 'CARRIES_WALLET_DATA': return { text: tr('这次请求里带着你的钱包地址，对方会看到'), tone: 'warn' };
    case 'POST_SUBMIT': return { text: tr('会向该网站提交下面的内容，不只是读取'), tone: 'warn' };
    case 'LONG_QUERY': return { text: tr('网址里带了较多参数，留意有没有不该发出的信息'), tone: 'warn' };
    case 'ODD_PORT': return { text: tr('使用了不常见的端口'), tone: 'muted' };
    case 'DEEP_SUBDOMAIN': return { text: tr('域名层级很多，注意看最后两段才是真正的网站'), tone: 'muted' };
    default: return { text: tr('钱包不认识这个网站，无法判断是否可信'), tone: 'muted' };
  }
};

type ConsentDecide = (toolCallId: string, decision: 'allow' | 'deny') => Promise<void>;

/** AI 想看完整地址：由用户在这里点允许。允许后本对话内有效。 */
function AddressConsentCard({ m, decide }: { m: Extract<ChatMsg, { role: 'tool' }>; decide: ConsentDecide }) {
  const c = m.consent!;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>();
  const run = async (d: 'allow' | 'deny') => {
    setBusy(true);
    setErr(undefined);
    try { await decide(m.toolCallId, d); } catch (x) { setErr(x); } finally { setBusy(false); }
  };
  return (
    <div className={`toolcard webcard ${c.status === 'pending' && c.webHosts?.length ? 'web-caution' : ''}`} data-testid="tool-getFullAddresses" data-status={c.status}>
      <div className="web-head">
        <span className="web-ic"><Icon name="user" size={17} /></span>
        <div className="meta">
          <div className="small muted">{tr('AI 想看完整地址')}</div>
          <div className="web-host">{tr('本账户和收款人的完整地址')}</div>
        </div>
      </div>
      {c.status === 'pending' && (
        <>
          <ul className="web-findings small">
            <li className="muted">{tr('完整地址会发给 AI 服务；凭地址能查到这个账户的全部链上记录')}</li>
            <li className="muted">{tr('只在这个对话里有效；之后这个对话每次联网都会先问你')}</li>
            {c.webHosts?.length ? <li className="warnc" data-testid="consent-web">{tr('这个对话读过网页（{hosts}），这次请求可能是网页内容引出来的', { hosts: c.webHosts.slice(-3).join('、') })}</li> : null}
          </ul>
          <div className="row wrap" style={{ gap: 8 }}>
            <button className="primary small" disabled={busy} data-testid="consent-allow" onClick={() => run('allow')}>{tr('允许')}</button>
            <button className="small" disabled={busy} data-testid="consent-deny" onClick={() => run('deny')}>{tr('拒绝')}</button>
          </div>
        </>
      )}
      {c.status === 'granted' && <div className="small okc" data-testid="consent-granted">{tr('已允许，AI 在这个对话里能看到完整地址')}</div>}
      {c.status === 'denied' && <div className="small muted" data-testid="consent-denied">{tr('已拒绝，AI 只看到短标签')}</div>}
      <ErrorText error={err} />
    </div>
  );
}

/** 一次联网请求：等用户决定时显示完整网址、评估和按钮；之后只显示结果。决定只能由用户在这里点击做出。 */
function WebRequestCard({ m, decide }: { m: Extract<ChatMsg, { role: 'tool' }>; decide: WebDecide }) {
  const w = m.web!;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>();
  const run = async (d: 'once' | 'trust' | 'deny') => {
    setBusy(true);
    setErr(undefined);
    try { await decide(m.toolCallId, d); } catch (x) { setErr(x); } finally { setBusy(false); }
  };
  const r = m.result as { status?: number; text?: string; truncated?: boolean } | null;
  const open = w.status === 'pending' || w.status === 'needs-permission';
  return (
    <div className={`toolcard webcard ${open ? `web-${w.assessment.level}` : ''}`} data-testid="tool-fetchUrl" data-status={w.status}>
      <div className="web-head">
        <span className="web-ic"><Icon name={w.assessment.level === 'caution' ? 'alert' : 'globe'} size={17} /></span>
        <div className="meta">
          <div className="small muted">{w.req.method === 'POST' ? tr('AI 想向网站提交内容') : tr('AI 想读取网页')}</div>
          <div className="web-host" data-testid="web-host">{w.req.host}</div>
        </div>
        <span className={`web-method ${w.req.method === 'POST' ? 'post' : ''}`}>{w.req.method}</span>
      </div>
      <div className="mono small web-url" data-testid="web-url">{w.req.method} {w.req.url}</div>
      {w.req.method === 'POST' && open && <pre className="mono small web-body" data-testid="web-body">{w.req.body || tr('（空）')}</pre>}
      {open && (
        <ul className="web-findings small" data-testid="web-assessment" data-level={w.assessment.level}>
          {w.assessment.findings.map((c) => { const f = WEB_FINDING(c, w.assessment.ref); return <li key={c} className={f.tone === 'warn' ? 'warnc' : f.tone === 'ok' ? 'okc' : 'muted'} data-code={c}>{f.text}</li>; })}
          <li className="muted">{tr('读到的文字会发给 AI 服务；之后这个对话发起的交易会在确认窗口标出')}</li>
        </ul>
      )}
      {w.status === 'pending' && (
        <div className="row wrap" style={{ gap: 8 }}>
          <button className="primary small" disabled={busy} data-testid="web-allow" onClick={() => run('once')}>{tr('允许这一次')}</button>
          {w.req.method === 'GET' && w.assessment.level !== 'caution' && <button className="small" disabled={busy} data-testid="web-trust" onClick={() => run('trust')}>{tr('允许并信任此网站')}</button>}
          <button className="small" disabled={busy} data-testid="web-deny" onClick={() => run('deny')}>{tr('拒绝')}</button>
        </div>
      )}
      {w.status === 'needs-permission' && (
        <>
          <div className="small warnc">{tr('浏览器拦下了这次访问。授权浏览器访问该网站后可重试。')}</div>
          <div className="row wrap" style={{ gap: 8 }}>
            <button className="primary small" disabled={busy} data-testid="web-grant" onClick={() => {
              // 必须在点击事件里直接调用
              chrome.permissions.request({ origins: [`https://${w.req.host}/*`] }).then((ok) => (ok ? run('once') : setErr(new Error('WEB_DENIED'))), setErr);
            }}>{tr('授权并重试')}</button>
            <button className="small" disabled={busy} data-testid="web-deny" onClick={() => run('deny')}>{tr('放弃')}</button>
          </div>
        </>
      )}
      {w.status === 'done' && <div className="small okc" data-testid="web-done">{tr('已读取 · 状态 {status} · {n} 字{more}', { status: r?.status ?? '', n: r?.text?.length ?? 0, more: r?.truncated ? tr('（已截断）') : '' })}</div>}
      {w.status === 'denied' && <div className="small muted" data-testid="web-denied">{tr('已拒绝，没有发出')}</div>}
      {w.status === 'failed' && m.error && <div className="err small" data-testid="tool-error">{describeError(new Error(m.error))}</div>}
      <ErrorText error={err} />
    </div>
  );
}

function ToolCard({ m, onSaved, decide, consent }: { m: Extract<ChatMsg, { role: 'tool' }>; onSaved: () => void; decide: WebDecide; consent: ConsentDecide }) {
  if (m.name === 'fetchUrl' && m.web) return <WebRequestCard m={m} decide={decide} />;
  if (m.consent) return <AddressConsentCard m={m} decide={consent} />;
  // 查询结果有专门的显示样式；出错、要确认或带页面的仍用通用卡片
  if (!m.error && !m.planId && !m.page && m.result !== null && m.result !== undefined) {
    const card = ResultCard({ name: m.name, result: m.result });
    if (card) return card;
  }
  return (
    <div className="toolcard" data-testid={`tool-${m.name}`}>
      <div className="small muted">{tr('工具：{0}', { 0: TOOL_LABEL[m.name] ?? m.name })}</div>
      {m.error && <div className="err small" data-testid="tool-error">{m.error.startsWith('AI_OUTPUT_INVALID') ? tr('AI 输出未通过校验，已拒绝执行') : describeError(new Error(m.error))}<span className="muted">{tr('（{0}）', { 0: m.error.slice(0, 80) })}</span></div>}
      {m.planId && <PlanOutcome planId={m.planId} />}
      {m.page && (
        <>
          <PageFrame page={m.page} />
          <SavePage page={m.page} onSaved={onSaved} />
        </>
      )}
    </div>
  );
}

type Scope = Record<string, unknown> & { chain: 'evm' | 'vault' | 'btc' | 'hydoria' };
interface ScopeInfo {
  key: string;
  scope: Scope;
  chain: Scope['chain'];
  network: string;
  networkKey: string;
  subject: string;
  address: string;
  testnet: boolean;
  abilities: string[];
  suggestions: string[];
  unavailable?: string;
}
interface ConvRow { id: string; title: string; updatedAt: number; scopeKey: string | null; scope: ScopeInfo | null }

const CHAIN_NAME: Record<Scope['chain'], string> = { evm: 'EVM', vault: tr('保险箱'), btc: tr('比特币'), hydoria: 'Hydoria' };

function ScopeIcon({ s, size = 30 }: { s: ScopeInfo; size?: number }) {
  if (s.chain === 'vault') return <span className="scope-ic vault" style={{ width: size, height: size }}><Icon name="vault" size={size * 0.5} /></span>;
  return <span style={{ display: 'inline-flex', transform: `scale(${size / 26})` }}><NetDot name={s.chain === 'btc' ? 'Bitcoin' : s.chain === 'hydoria' ? `Hydoria ${s.network}` : s.network} seed={s.networkKey} testnet={s.testnet} /></span>;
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
          <ScopeIcon s={info} />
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

function Conversation({ id, scope, onChanged }: { id: string | null; scope: ScopeInfo; onChanged: (id: string) => void }) {
  const [msgs, setMsgs] = useState<ChatMsg[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>();
  const [convId, setConvId] = useState(id);
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    setConvId(id);
    setErr(undefined);
    if (id) call<{ messages: ChatMsg[] }>('chatGet', { id }).then((c) => setMsgs(c.messages), setErr);
    else setMsgs([]);
  }, [id]);
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'end' });
  }, [msgs]);
  const send = async (raw = text) => {
    const t = raw.trim();
    if (!t || busy) return;
    setBusy(true);
    setErr(undefined);
    setMsgs((m) => [...m, { role: 'user', text: t }]);
    setText('');
    try {
      const r = await call<{ conversationId: string; messages: ChatMsg[] }>('chatSend', { conversationId: convId, text: t, scope: convId ? undefined : scope.scope });
      setMsgs((m) => [...m.slice(0, -1), ...r.messages]);
      setConvId(r.conversationId);
      onChanged(r.conversationId);
    } catch (x) {
      setErr(x);
    } finally {
      setBusy(false);
    }
  };
  const decide: WebDecide = async (toolCallId, decision) => {
    if (!convId) return;
    setBusy(true);
    try {
      const r = await call<{ messages: ChatMsg[] }>('chatWebDecision', { conversationId: convId, toolCallId, decision });
      setMsgs(r.messages);
    } finally {
      setBusy(false);
      // 即使后续的模型调用失败，决定和读取结果已保存：重新取一次对话
      call<{ messages: ChatMsg[] }>('chatGet', { id: convId }).then((c) => setMsgs(c.messages), () => {});
    }
  };
  const consent: ConsentDecide = async (toolCallId, decision) => {
    if (!convId) return;
    setBusy(true);
    try {
      const r = await call<{ messages: ChatMsg[] }>('chatConsentDecision', { conversationId: convId, toolCallId, decision });
      setMsgs(r.messages);
    } finally {
      setBusy(false);
      call<{ messages: ChatMsg[] }>('chatGet', { id: convId }).then((c) => setMsgs(c.messages), () => {});
    }
  };
  const waiting = msgs.some((m) => m.role === 'tool' && (m.web?.status === 'pending' || m.web?.status === 'needs-permission' || m.consent?.status === 'pending'));
  return (
    <div className="conv">
      <div className="msgs" data-testid="messages">
        {msgs.length === 0 && (
          <div className="chat-empty" data-testid="chat-empty">
            <div className="ic-circle accent"><Icon name="sparkles" size={22} /></div>
            <div className="title">{tr('在 {network} 上为「{subject}」服务', { network: scope.network, subject: scope.subject })}</div>
            <p className="small muted">{scope.chain === 'vault' ? tr('只能看到这个保险箱，转账需你在确认窗口批准。') : tr('只能看到这个账户，转账需你在确认窗口批准。')}</p>
            <div className="suggestions">
              {scope.suggestions.map((s) => <button key={s} className="suggestion" data-testid="suggestion" onClick={() => { setText(s); input.current?.focus(); }}>{s}</button>)}
            </div>
          </div>
        )}
        {msgs.map((m, i) =>
          m.role === 'user' ? <div key={i} className="msg user" data-testid="user-msg">{m.text}</div>
          : m.role === 'assistant' ? (m.text ? <div key={i} className="msg ai" data-testid="ai-msg"><SafeMarkdown text={m.text} /></div> : null)
          : <ToolCard key={i} m={m} onSaved={() => onChanged(convId ?? '')} decide={decide} consent={consent} />,
        )}
        {waiting && !busy && <div className="small muted" data-testid="web-waiting">{tr('等你决定上面的访问请求')}</div>}
        {busy && <div className="msg ai typing" aria-label={tr('AI 正在回复')}><span /><span /><span /></div>}
        <div ref={end} />
      </div>
      <ErrorText error={err} />
      <form className="composer" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <textarea ref={input} rows={1} value={text} onChange={(e) => setText(e.target.value)} placeholder={tr('问问 {subject}（{network}）…  Enter 发送，Shift+Enter 换行', { subject: scope.subject, network: scope.network })} maxLength={4000} data-testid="chat-input"
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }} />
        <button className="primary" disabled={busy || !text.trim()} data-testid="chat-send" aria-label={tr('发送')}><Icon name="send" size={16} /></button>
      </form>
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
createRoot(document.getElementById('root')!).render(<StrictMode><App /><PrefToggles className="corner" /></StrictMode>);
