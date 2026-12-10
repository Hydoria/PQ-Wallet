// 查询结果的显示样式：授权列表、交易详情、模拟结果、代币核对、地址核对、余额、交易记录。
// 数据是钱包后台算好的工具结果，和发给模型的是同一份；这里只负责排版。所有文字按文本节点渲染。
// 只读展示：这里没有任何会发起交易的按钮。
import type { ReactNode } from 'react';
import { Icon, type IconName } from '../../ui/icons';
import { CopyButton } from '../../ui/kit';
import { locale, tr } from '@/lib/i18n';

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null);
const str = (v: unknown, max = 200): string => (typeof v === 'string' ? v.slice(0, max) : typeof v === 'number' || typeof v === 'boolean' ? String(v) : '');
const list = (v: unknown): Obj[] => (Array.isArray(v) ? (v.map(obj).filter(Boolean) as Obj[]) : []);
const isAddr = (s: string) => /^0x[0-9a-fA-F]{40}$/.test(s);
const when = (iso: unknown) => {
  const t = typeof iso === 'string' ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' }) : '';
};
/** 金额显示最多 6 位小数，不改整数部分 */
const amt = (v: unknown) => {
  const s = str(v, 80);
  const m = /^(-?\d+)\.(\d+)(.*)$/.exec(s);
  if (!m) return s;
  const f = m[2]!.slice(0, 6).replace(/0+$/, '');
  return `${m[1]}${f ? `.${f}` : ''}${m[3]}`;
};

/** 地址：完整地址显示首尾并可复制；后台给的短标签原样显示 */
function Addr({ value }: { value: unknown }) {
  const s = str(value, 80);
  if (!s) return <span className="muted">—</span>;
  if (!isAddr(s)) return <span className="mono">{s}</span>;
  return (
    <span className="rc-addr mono" title={s}>
      {s.slice(0, 8)}…{s.slice(-6)}
      <CopyButton text={s} className="icon-btn rc-copy" />
    </span>
  );
}

function Card({ icon, title, sub, tone, testid, tool, children }: { icon: IconName; title: string; sub?: string; tone?: 'ok' | 'warn' | 'bad'; testid: string; tool: string; children: ReactNode }) {
  return (
    <div className={`toolcard rc ${tone ? `rc-${tone}` : ''}`} data-testid={`tool-${tool}`} data-card={testid} data-tone={tone ?? ''}>
      <div className="rc-head">
        <span className="rc-ic"><Icon name={icon} size={16} /></span>
        <span className="rc-title">{title}</span>
        {sub && <span className="rc-sub">{sub}</span>}
      </div>
      {children}
    </div>
  );
}

function Rows({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="rc-rows">
      {rows.filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => (
        <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
      ))}
    </dl>
  );
}

const Warn = ({ children, testid }: { children: ReactNode; testid?: string }) => (
  <div className="rc-alert" data-testid={testid}><Icon name="alert" size={15} /><span>{children}</span></div>
);

const KIND: Record<string, () => string> = { erc20: () => tr('代币'), nft: () => 'NFT', permit2: () => 'Permit2' };

function Approvals({ d }: { d: Obj }) {
  const items = list(d.items);
  const risky = items.filter((x) => x.unlimited === true).length;
  return (
    <Card icon="shield" title={tr('授权一览')} sub={str(d.network, 40)} tone={risky ? 'warn' : items.length ? undefined : 'ok'} testid="approvals" tool="listApprovals">
      <div className="rc-stats">
        <div><b data-testid="approvals-count">{items.length}</b><span>{tr('仍然有效')}</span></div>
        <div className={risky ? 'bad' : ''}><b data-testid="approvals-risky">{risky}</b><span>{tr('无限或全部')}</span></div>
      </div>
      {items.length === 0 ? (
        <div className="rc-empty okc">{tr('没有查到仍然有效的授权')}</div>
      ) : (
        <div className="rc-list">
          {items.map((x, i) => (
            <div className={`rc-item ${x.unlimited === true ? 'risk' : ''}`} key={i} data-testid="approval-row" data-kind={str(x.kind, 10)}>
              <div className="rc-item-top">
                <span className="badge test">{KIND[str(x.kind, 10)]?.() ?? str(x.kind, 10)}</span>
                <span className="rc-sym">{str(x.symbol, 20) || <Addr value={x.token} />}</span>
                <span className={`rc-amount ${x.unlimited === true ? 'bad' : ''}`}>{x.unlimited === true && <Icon name="alert" size={13} />}{amt(x.allowance)}</span>
              </div>
              <div className="rc-item-sub">
                <span>{tr('被授权方')} <Addr value={x.spender} /></span>
                {str(x.symbol) && <span>{tr('合约')} <Addr value={x.token} /></span>}
                {when(x.expires) && <span>{tr('到期 {t}', { t: when(x.expires) })}</span>}
                {when(x.since) && <span>{tr('授权于 {t}', { t: when(x.since) })}</span>}
              </div>
            </div>
          ))}
        </div>
      )}
      <div className={`rc-foot ${d.complete === false ? 'warnc' : 'muted'}`} data-testid="approvals-coverage">{str(d.coverage, 300)}</div>
    </Card>
  );
}

function Simulation({ d }: { d: Obj }) {
  const outcome = str(d.outcome, 20);
  const tone = outcome === 'likely-ok' ? 'ok' : outcome === 'would-fail' ? 'bad' : 'warn';
  const verdict = outcome === 'likely-ok' ? tr('预计能成功') : outcome === 'would-fail' ? tr('预计会失败') : tr('无法估算');
  const now = obj(d.balanceNow) ?? {};
  const after = obj(d.balanceAfterAtLeast) ?? {};
  const rcp = obj(d.recipient);
  return (
    <Card icon="activity" title={tr('转账前模拟')} sub={str(d.network, 40)} tone={tone} testid="simulation" tool="simulateTransfer">
      <div className="rc-hero">
        <div className="rc-flow"><b>{amt(d.amount)} {str(d.asset, 20)}</b><Icon name="send" size={14} style={{ transform: 'rotate(90deg)' }} /><span className="mono">{str(d.to, 80)}</span></div>
        <span className={`pill ${tone === 'ok' ? 'ok' : tone === 'bad' ? 'bad' : ''}`} data-testid="sim-verdict" data-outcome={outcome}>{verdict}</span>
      </div>
      {str(d.reason) && <Warn>{str(d.reason, 200)}</Warn>}
      {str(rcp?.warning) && <Warn testid="sim-address-warning">{str(rcp?.warning, 200)}</Warn>}
      <Rows rows={[
        [tr('手续费'), <>{amt(d.feeLikely)} <span className="muted">{tr('最高 {max}', { max: amt(d.feeMax) })}</span></>],
        ...Object.keys(now).slice(0, 3).map((k): [string, ReactNode] => [tr('{sym} 余额', { sym: k.slice(0, 16) }), <><span className="muted">{amt(now[k])}</span> → <b>{amt(after[k])}</b></>]),
        [tr('收款方'), rcp ? <RecipientFacts d={rcp} /> : null],
      ]} />
      <div className="rc-foot muted">{tr('这是估算，以确认窗口为准')}</div>
    </Card>
  );
}

function RecipientFacts({ d }: { d: Obj }) {
  const paid = Number(d.paidBefore) || 0;
  return (
    <span className="rc-tags">
      {str(d.ownAccount) && <span className="badge ok">{tr('你的账户：{name}', { name: str(d.ownAccount, 40) })}</span>}
      {str(d.savedRecipient) && <span className="badge ok">{tr('已保存：{name}', { name: str(d.savedRecipient, 40) })}</span>}
      {paid > 0 ? <span className="badge ok">{tr('付过 {n} 次', { n: paid })}</span> : !str(d.ownAccount) && <span className="badge exp">{tr('第一次付款')}</span>}
      {d.isContract === true && <span className="badge test">{tr('合约地址')}</span>}
    </span>
  );
}

function AddressCheck({ d }: { d: Obj }) {
  const warn = str(d.warning, 200);
  const known = !!(str(d.ownAccount) || str(d.savedRecipient) || Number(d.paidBefore) > 0);
  return (
    <Card icon="search" title={tr('地址核对')} tone={warn ? 'bad' : known ? 'ok' : 'warn'} testid="address" tool="checkAddress">
      <div className="rc-hero"><span className="mono rc-big">{str(d.address, 80)}</span></div>
      {warn && <Warn testid="address-warning">{warn}</Warn>}
      <RecipientFacts d={d} />
      {!warn && !known && <div className="rc-foot muted">{tr('钱包没见过这个地址，转账前请自己核对完整地址')}</div>}
    </Card>
  );
}

const TX_TONE: Record<string, 'ok' | 'warn' | 'bad'> = { finalized: 'ok', included: 'ok', failed: 'bad', dropped: 'bad', signed: 'warn', submitted: 'warn', unknown: 'warn' };
const TX_STEPS = ['signed', 'submitted', 'included', 'finalized'];

function Transaction({ d }: { d: Obj }) {
  const status = str(d.status, 20);
  const tone = TX_TONE[status];
  const at = TX_STEPS.indexOf(status === 'unknown' ? 'submitted' : status);
  const changes = list(d.balanceChanges);
  return (
    <Card icon="clock" title={tr('交易详情')} sub={str(d.network, 40)} tone={tone} testid="transaction" tool="getTransaction">
      <div className="rc-hero">
        <div className="rc-flow"><b>{str(d.kind, 40)}</b>{str(d.amount) && <span>{amt(d.amount)}</span>}</div>
        <span className={`pill ${tone === 'ok' ? 'ok' : tone === 'bad' ? 'bad' : ''}`} data-testid="tx-status" data-status={status}>{str(d.statusText, 60) || status}</span>
      </div>
      {at >= 0 && (
        <div className="rc-steps" aria-hidden="true">
          {[tr('已签名'), tr('已广播'), tr('已上链'), tr('最终确认')].map((label, i) => <div key={i} className={i <= at ? 'on' : ''}><i />{label}</div>)}
        </div>
      )}
      {str(d.lastError) && d.pending === true && <Warn>{str(d.lastError, 160)}</Warn>}
      <Rows rows={[
        [tr('对方'), str(d.to) ? <Addr value={d.to} /> : null],
        [tr('被授权方'), str(d.spender) ? <Addr value={d.spender} /> : null],
        [tr('手续费'), amt(d.fee)],
        [tr('区块'), d.block === null || d.block === undefined ? null : <>{str(d.block)}{typeof d.confirmations === 'number' && <span className="muted"> · {tr('{n} 个确认', { n: d.confirmations })}</span>}</>],
        [tr('余额变化'), changes.length ? <span className="rc-tags">{changes.slice(0, 4).map((c, i) => <span key={i} className="mono">{amt(c.delta)} {str(c.symbol, 16)}</span>)}</span> : null],
        [tr('时间'), when(d.time)],
        [tr('编号'), <span className="mono">{str(d.id, 12)}</span>],
      ]} />
    </Card>
  );
}

function Token({ d }: { d: Obj }) {
  const warnings = Array.isArray(d.warnings) ? d.warnings.map((w) => str(w, 200)).filter(Boolean) : [];
  const saved = obj(d.savedAs);
  const notToken = d.isContract === false;
  return (
    <Card icon="layers" title={tr('代币核对')} sub={str(d.network, 40)} tone={notToken || warnings.length ? 'warn' : 'ok'} testid="token" tool="getTokenInfo">
      <div className="rc-hero">
        <span className="rc-big">{str(d.symbolOnChain, 20) || '—'}</span>
        <span className={`badge ${d.added === true ? 'ok' : 'test'}`}>{d.added === true ? tr('已添加到钱包') : tr('未添加')}</span>
      </div>
      {notToken && <Warn>{tr('这个地址上没有合约，不是代币')}</Warn>}
      {warnings.map((w, i) => <Warn key={i}>{w}</Warn>)}
      <Rows rows={[
        [tr('合约'), <Addr value={d.contract} />],
        [tr('精度'), d.decimals === null || d.decimals === undefined ? null : str(d.decimals)],
        [tr('钱包里保存的'), saved ? `${str(saved.symbol, 20)} · ${str(saved.decimals)}` : null],
      ]} />
      {!notToken && <div className="rc-foot muted">{tr('符号谁都能起，认代币只看合约地址')}</div>}
    </Card>
  );
}

function Balances({ d }: { d: Obj }) {
  const native = obj(d.native);
  const tokens = list(d.tokens);
  return (
    <Card icon="wallet" title={tr('余额')} sub={str(d.network, 40)} testid="balances" tool="getBalances">
      <div className="rc-hero"><span className="rc-big">{amt(native?.amount)} <small>{str(native?.symbol, 16)}</small></span></div>
      {tokens.length > 0 && (
        <div className="rc-list">
          {tokens.slice(0, 20).map((t, i) => (
            <div className="rc-item" key={i}><div className="rc-item-top"><span className="rc-sym">{str(t.symbol, 20)}</span><span className="rc-amount">{t.amount === null ? tr('读取失败') : amt(t.amount)}</span></div></div>
          ))}
        </div>
      )}
    </Card>
  );
}

function History({ rows }: { rows: Obj[] }) {
  return (
    <Card icon="activity" title={tr('交易记录')} testid="history" tool="getHistory">
      {rows.length === 0 ? <div className="rc-empty muted">{tr('还没有交易记录')}</div> : (
        <div className="rc-list">
          {rows.slice(0, 20).map((r, i) => {
            const status = str(r.status, 20);
            const rep = obj(r.report);
            const ch = list(rep?.changes)[0];
            return (
              <div className="rc-item" key={i}>
                <div className="rc-item-top">
                  <span className={`rc-dot ${TX_TONE[status] ?? ''}`} />
                  <span className="rc-sym mono">{str(r.counterparty, 40) || '—'}</span>
                  <span className="rc-amount">{ch ? `${amt(ch.delta)} ${str(ch.symbol, 16)}` : ''}</span>
                </div>
                <div className="rc-item-sub"><span>{when(r.time)}</span><span>{status}</span><span className="mono">{str(r.id, 12)}</span></div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

/** 有专门样式的工具结果返回卡片；其余返回 null，由通用卡片显示。 */
export function ResultCard({ name, result }: { name: string; result: unknown }): ReactNode {
  const d = obj(result);
  if (name === 'getHistory' && Array.isArray(result)) return <History rows={list(result)} />;
  if (!d) return null;
  switch (name) {
    case 'listApprovals': return Array.isArray(d.items) ? <Approvals d={d} /> : null;
    case 'simulateTransfer': return str(d.outcome) ? <Simulation d={d} /> : null;
    case 'getTransaction': return str(d.status) ? <Transaction d={d} /> : null;
    case 'getTokenInfo': return str(d.contract) ? <Token d={d} /> : null;
    case 'checkAddress': return str(d.address) ? <AddressCheck d={d} /> : null;
    case 'getBalances': return obj(d.native) ? <Balances d={d} /> : null;
    default: return null;
  }
}
