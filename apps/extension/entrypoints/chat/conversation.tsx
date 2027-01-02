import type { BusinessOutcome } from '@/lib/types';
import { businessLabel, broadcastLabel } from '@/lib/business-label';
// 对话的消息与卡片、单个对话视图。完整对话页（chat.html）和弹窗里的 AI 页签共用。
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { call } from '../../lib/client';
import type { PageDefinition } from '../../lib/page-dsl';
import { ErrorText, describeError, useAsync, useLive } from '../../ui/components';
import { Icon } from '../../ui/icons';
import { getLang, tr } from '@/lib/i18n';
import { effectiveTheme } from '../../ui/prefs';
import { ResultCard } from './ResultCards';

export type ChatMsg =
  | { role: 'user'; text: string }
  | { role: 'assistant'; text: string; toolCalls?: { id: string; name: string; args: unknown }[] }
  | { role: 'tool'; toolCallId: string; name: string; result: unknown; planId?: string; page?: PageDefinition; error?: string; web?: WebCard; consent?: { kind: 'full-address' | 'all-wallets'; status: 'pending' | 'granted' | 'denied'; at: number; webHosts?: string[] } };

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
  listApprovals: tr('查询授权'), simulateTransfer: tr('转账前模拟'), getTransaction: tr('查询单笔交易'), getTokenInfo: tr('核对代币'), checkAddress: tr('核对地址'), getFullAddresses: tr('完整地址'), listAllWallets: tr('全部钱包'),
  listAccounts: tr('查询账户'), getBalances: tr('查询余额'), getHistory: tr('查询记录'), listRecipients: tr('查询收款人'),
  createTransferIntent: tr('创建转账意图'), createRevokeApprovalIntent: tr('创建撤销授权意图'), getHydoriaBalances: tr('查询 Hydoria 余额'), createHydoriaIntent: tr('创建 Hydoria 意图'), getHydoriaAccounts: tr('查询账户管理'), createHydoriaManageIntent: tr('发起账户管理操作'), draftPage: tr('生成页面草稿'),
  getBtcBalance: tr('查询比特币余额'), createBtcTransferIntent: tr('创建比特币转账意图'), getVaultStatus: tr('查询保险箱状态'), createVaultPaymentProposal: tr('发起保险箱付款提案'),
};

const EXEC: Record<string, string> = { signed: tr('已签名'), submitted: tr('已发出'), included: tr('已上链'), finalized: tr('已确认'), failed: tr('执行失败'), dropped: tr('已作废'), unknown: tr('核对中') };

/** 转账意图的结果：等待批准 / 已拒绝 / 已发出（交易哈希）。批准与拒绝只在确认窗口完成，这里只显示结果。 */
function PlanOutcome({ planId }: { planId: string }) {
  const o = useAsync<{ status: string; txHash?: string; business?: BusinessOutcome; execStatus?: string; broadcastPhase?: import('@/lib/types').BroadcastAttempt['phase']; endReason?: string }>(() => call('planOutcome', { planId }), [planId]);
  useLive(o.reload, o.data?.status === 'awaiting' || (o.data?.execStatus && !['finalized', 'failed', 'dropped'].includes(o.data.execStatus)) ? 3000 : undefined);
  const d = o.data;
  if (!d || d.status === 'awaiting') return <div className="small" data-testid="plan-outcome" data-status="awaiting">{tr('请在确认窗口核对后批准或拒绝。')}</div>;
  if (d.status === 'rejected') {
    const reasons: Record<string, string> = {
      BACKGROUND_RESTARTED: tr('钱包后台已重启，请重新发起交易。'),
      CONNECTION_CHANGED: tr('网站授权已变更，交易已取消。'),
      LOCKED: tr('钱包会话已结束，交易已取消。'),
      USER_REJECTED: tr('你已拒绝这笔交易。'),
      WINDOW_CLOSED: tr('确认窗口已关闭，交易已取消。'),
    };
    return <div className="small warnc" data-testid="plan-outcome" data-status="rejected">{reasons[d.endReason ?? ''] ?? tr('请求已结束，请重新发起。')}</div>;
  }
  if (d.status === 'expired') return <div className="small warnc" data-testid="plan-outcome" data-status="expired">{tr('确认窗口已过期，没有发出。可以重新发起。')}</div>;
  if (d.status === 'approved')
    return (
      <div className={d.execStatus === 'failed' ? 'small err' : 'small okc'} data-testid="plan-outcome" data-status="approved">{tr('你已批准：')}{businessLabel(d.business) ?? broadcastLabel(d.execStatus, d.broadcastPhase) ?? EXEC[d.execStatus ?? ''] ?? tr('已签名')}{d.txHash && <>{' '}{tr('· 交易')}{' '}<span className="mono">{d.txHash.slice(0, 10)}…{d.txHash.slice(-6)}</span></>}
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
  const all = c.kind === 'all-wallets';
  return (
    <div className={`toolcard webcard ${c.status === 'pending' && c.webHosts?.length ? 'web-caution' : ''}`} data-testid={all ? 'tool-listAllWallets' : 'tool-getFullAddresses'} data-status={c.status}>
      <div className="web-head">
        <span className="web-ic"><Icon name={all ? 'wallet' : 'user'} size={17} /></span>
        <div className="meta">
          <div className="small muted">{all ? tr('AI 想查看你的全部钱包') : tr('AI 想看完整地址')}</div>
          <div className="web-host">{all ? tr('所有账户和保险箱的名称、短地址与余额') : tr('本账户和收款人的完整地址')}</div>
        </div>
      </div>
      {c.status === 'pending' && (
        <>
          <ul className="web-findings small">
            {all ? (
              <>
                <li className="muted">{tr('这些信息会发给 AI 服务；只能查看，不能用别的账户转账')}</li>
                <li className="muted">{tr('只在这个对话里有效')}</li>
              </>
            ) : (
              <>
                <li className="muted">{tr('完整地址会发给 AI 服务；凭地址能查到这个账户的全部链上记录')}</li>
                <li className="muted">{tr('只在这个对话里有效；之后这个对话每次联网都会先问你')}</li>
              </>
            )}
            {c.webHosts?.length ? <li className="warnc" data-testid="consent-web">{tr('这个对话读过网页（{hosts}），这次请求可能是网页内容引出来的', { hosts: c.webHosts.slice(-3).join('、') })}</li> : null}
          </ul>
          <div className="row wrap" style={{ gap: 8 }}>
            <button className="primary small" disabled={busy} data-testid="consent-allow" onClick={() => run('allow')}>{tr('允许')}</button>
            <button className="small" disabled={busy} data-testid="consent-deny" onClick={() => run('deny')}>{tr('拒绝')}</button>
          </div>
        </>
      )}
      {c.status === 'granted' && <div className="small okc" data-testid="consent-granted">{all ? tr('已允许，AI 在这个对话里能查看全部钱包') : tr('已允许，AI 在这个对话里能看到完整地址')}</div>}
      {c.status === 'granted' && all && <AllWalletsList r={m.result} />}
      {c.status === 'denied' && <div className="small muted" data-testid="consent-denied">{all ? tr('已拒绝，AI 只看当前钱包') : tr('已拒绝，AI 只看到短标签')}</div>}
      <ErrorText error={err} />
    </div>
  );
}

interface AllWalletsResult {
  network: string;
  accounts: { accountIndex: number; label: string; address: string; current: boolean; native: { symbol: string; amount: string } | null; tokens: { symbol: string; amount: string }[] }[];
  vaults: { label: string; address: string; threshold: string; current: boolean }[];
}

/** 用户允许后交给 AI 的全部钱包概况：在卡片里原样列出，用户看得到发出去的是什么。 */
function AllWalletsList({ r }: { r: unknown }) {
  const d = r as AllWalletsResult | null;
  if (!d?.accounts) return null;
  return (
    <div className="rc-list" data-testid="all-wallets-list">
      {d.accounts.map((a) => (
        <div key={a.accountIndex} className="rc-item">
          <div className="rc-item-top">
            <span className="rc-sym">{a.label}</span>
            {a.current && <span className="badge">{tr('当前')}</span>}
            <span className="rc-amount">{a.native ? `${a.native.amount} ${a.native.symbol}` : '—'}</span>
          </div>
          <div className="rc-item-sub"><span className="mono">{a.address}</span>{a.tokens.map((t) => <span key={t.symbol}>{t.amount} {t.symbol}</span>)}</div>
        </div>
      ))}
      {d.vaults.map((v) => (
        <div key={v.address} className="rc-item">
          <div className="rc-item-top">
            <span className="rc-sym">{v.label}</span>
            {v.current && <span className="badge">{tr('当前')}</span>}
            <span className="rc-amount">{tr('保险箱 · {t} 签', { t: v.threshold })}</span>
          </div>
          <div className="rc-item-sub"><span className="mono">{v.address}</span></div>
        </div>
      ))}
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

function ToolCard({ m, onSaved, decide, consent, compact }: { m: Extract<ChatMsg, { role: 'tool' }>; onSaved: () => void; decide: WebDecide; consent: ConsentDecide; compact?: boolean }) {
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
          <PageFrame page={m.page} height={compact ? 300 : 360} />
          {compact ? <p className="small muted" data-testid="save-page-full">{tr('保存页面并授权要在完整对话页里做（右上角打开）')}</p> : <SavePage page={m.page} onSaved={onSaved} />}
        </>
      )}
    </div>
  );
}

export type Scope = Record<string, unknown> & { chain: 'evm' | 'vault' | 'btc' | 'hydoria' };
export interface ScopeInfo {
  key: string;
  scope: Scope;
  chain: Scope['chain'];
  network: string;
  networkKey: string;
  logoId?: string;
  subject: string;
  address: string;
  testnet: boolean;
  abilities: string[];
  suggestions: string[];
  unavailable?: string;
}
export interface ConvRow { id: string; title: string; updatedAt: number; scopeKey: string | null; scope: ScopeInfo | null }

/** 一个对话。compact：弹窗里的窄版（输入框提示更短）。 */
export function Conversation({ id, scope, onChanged, compact = false }: { id: string | null; scope: ScopeInfo; onChanged: (id: string) => void; compact?: boolean }) {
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
            <p className="small muted" data-testid="chat-all-hint">{tr('想看全部钱包时直接说，经你允许后它才会查看。')}</p>
            <div className="suggestions">
              {scope.suggestions.map((s) => <button key={s} className="suggestion" data-testid="suggestion" onClick={() => { setText(s); input.current?.focus(); }}>{s}</button>)}
            </div>
          </div>
        )}
        {msgs.map((m, i) =>
          m.role === 'user' ? <div key={i} className="msg user" data-testid="user-msg">{m.text}</div>
          : m.role === 'assistant' ? (m.text ? <div key={i} className="msg ai" data-testid="ai-msg"><SafeMarkdown text={m.text} /></div> : null)
          : <ToolCard key={i} m={m} onSaved={() => onChanged(convId ?? '')} decide={decide} consent={consent} compact={compact} />,
        )}
        {waiting && !busy && <div className="small muted" data-testid="web-waiting">{tr('等你决定上面的访问请求')}</div>}
        {busy && <div className="msg ai typing" aria-label={tr('AI 正在回复')}><span /><span /><span /></div>}
        <div ref={end} />
      </div>
      <ErrorText error={err} />
      <form className="composer" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <textarea ref={input} rows={1} value={text} onChange={(e) => setText(e.target.value)} placeholder={compact ? tr('问问 {subject}…', { subject: scope.subject }) : tr('问问 {subject}（{network}）…  Enter 发送，Shift+Enter 换行', { subject: scope.subject, network: scope.network })} maxLength={4000} data-testid="chat-input"
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }} />
        <button className="primary" disabled={busy || !text.trim()} data-testid="chat-send" aria-label={tr('发送')}><Icon name="send" size={16} /></button>
      </form>
    </div>
  );
}

