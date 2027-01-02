import { businessLabel, broadcastLabel } from '@/lib/business-label';
import { Fragment, useId, useState } from 'react';
import { call } from '@/lib/client';
import type { Account, DappConnection, Execution, Recipient } from '@/lib/types';
import { formatBalance, formatUnits } from '@/lib/units';
import { Address, ErrorText, describeError, useAsync, useLive } from '@/ui/components';
import { Icon, type IconName } from '@/ui/icons';
import { Avatar, Callout, CopyButton, Empty, Modal, NetDot, QrCode, Skeleton, SkeletonRows, TokenIcon, short, toast } from '@/ui/kit';
import type { WalletState } from './App';
import { locale, tr } from '@/lib/i18n';

export const fmtTime = (t: number) => {
  const d = new Date(t);
  const today = new Date();
  return d.toDateString() === today.toDateString() ? d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString(locale(), { month: 'numeric', day: 'numeric' }) + ' ' + d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
};

export function Assets({ account, state, logoId, hasVault, onVault, onNav, onChat }: { account: number; state: WalletState; logoId: string; hasVault?: boolean; onVault?: () => void; onNav: (t: string) => void; onChat: () => void }) {
  const { data, error, reload, loading } = useAsync(() => call('balances', { accountIndex: account }), [account, state.settings.networkId]);
  useLive(reload, 15_000);
  const [adding, setAdding] = useState(false);
  const acc = state.accounts.find((a) => a.index === account);
  const net = state.networks.find((n) => n.id === state.settings.networkId);
  return (
    <>
      <section className="hero">
        <div className="hero-top">
          {net && <NetDot name={net.name} networkId={logoId} size={30} />}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 620 }}>{acc?.label}</div>
            <div className="label">{net?.name}{net?.testnet ? tr(' · 测试网，无真实价值') : ''}</div>
          </div>
          <button className="icon-btn on-dark" onClick={reload} title={tr('刷新')} aria-label={tr('刷新')}><Icon name="refresh" size={17} className={loading ? 'spin' : ''} /></button>
        </div>
        <div className="hero-body">
          <div className="label">{tr('总余额')}</div>
          <div className="amount" data-testid="native-balance">
            {data ? <>{formatUnits(BigInt(data.native.balance), 18, 6)}{' '}<span className="sym">{data.native.symbol}</span></> : loading ? <Skeleton w={180} h={36} style={{ opacity: .35 }} /> : '—'}
          </div>
          {acc && (
            <button className="addr-chip" onClick={async () => { await navigator.clipboard.writeText(acc.address).catch(() => {}); toast(tr('地址已复制')); }} title={tr('复制完整地址')}>
              {short(acc.address, 6)} <Icon name="copy" size={13} />
            </button>
          )}
          {data?.native.crossCheck === 'inconsistent' && <div className="warn-line">{tr('多个 RPC 返回的余额不一致，显示较小值')}</div>}
        </div>
        <div className="quick-actions">
          <button className="qa" onClick={() => onNav('send')} data-testid="qa-send"><Icon name="send" />{tr('发送')}</button>
          <button className="qa" onClick={() => onNav('receive')} data-testid="qa-receive"><Icon name="receive" />{tr('收款')}</button>
          <button className="qa" onClick={() => onNav('history')}><Icon name="activity" />{tr('记录')}</button>
          <button className="qa" onClick={onChat}><Icon name="sparkles" />{tr('AI 助手')}</button>
        </div>
      </section>
      {error ? <Callout kind="bad" title={tr('读取余额失败')} action={<button className="small" onClick={reload}>{tr('重试')}</button>}>{describeError(error)}</Callout> : null}

      <div className="section-title">
        <h3>{tr('资产')}</h3>
        <span className="spacer" />
        <button className="ghost small" onClick={() => setAdding(true)} data-testid="open-add-token"><Icon name="plus" size={15} />{tr('添加代币')}</button>
      </div>
      {!data && loading ? <SkeletonRows n={2} /> : data && (
        <div className="list">
          <div className="list-row">
            <TokenIcon symbol={data.native.symbol} nativeNetwork={logoId} />
            <div className="meta"><div className="title">{data.native.symbol}</div><div className="sub">{tr('{name} 原生币', { name: net?.name })}</div></div>
            <div className="end"><div className="title">{formatUnits(BigInt(data.native.balance), 18, 6)}</div></div>
          </div>
          {data.tokens.map((t: any) => (
            <div className="list-row" key={t.address}>
              <TokenIcon symbol={t.symbol} seed={t.address} />
              <div className="meta"><div className="title">{t.symbol}</div><div className="sub mono">{short(t.address)}</div></div>
              <div className="end">
                {t.balance !== null ? <div className="title">{formatUnits(BigInt(t.balance), t.decimals, 6)}</div> : <span className="status bad" title={t.error}>{tr('读取失败')}</span>}
              </div>
              <button className="icon-btn" title={tr('移除代币')} onClick={async () => { await call('removeToken', { networkId: t.networkId, address: t.address }); toast(tr('已移除 {symbol}', { symbol: t.symbol })); reload(); }}><Icon name="trash" size={16} /></button>
            </div>
          ))}
        </div>
      )}
      {data && data.tokens.length === 0 && <p className="muted small" style={{ margin: '10px 4px' }}>{tr('只显示你添加过的代币。点“添加代币”输入合约地址。')}</p>}

      {onVault && !hasVault && (
        <div className="promo" data-testid="vault-hint">
          <div className="ic-circle accent"><Icon name="shieldCheck" size={20} /></div>
          <div className="meta">
            <strong>{tr('大额资产放进抗量子保险箱')}</strong>
            <div className="muted small">{tr('多人签名才能动用，抗量子算法 ML-DSA')}</div>
          </div>
          <button className="soft" onClick={onVault} data-testid="vault-hint-open">{tr('了解并创建')}<Icon name="chevronRight" size={15} /></button>
        </div>
      )}
      {adding && <AddToken onClose={() => setAdding(false)} onAdded={() => { setAdding(false); reload(); }} />}
    </>
  );
}

export function AddToken({ networkId, onClose, onAdded }: { networkId?: string; onClose: () => void; onAdded: () => void }) {
  const [addr, setAddr] = useState('');
  const [err, setErr] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const id = useId();
  return (
    <Modal title={tr('添加代币')} onClose={onClose}>
      <label htmlFor={id} style={{ marginTop: 0 }}>{tr('代币合约地址')}</label>
      <input id={id} placeholder="0x…" value={addr} onChange={(e) => setAddr(e.target.value)} data-testid="token-address" autoFocus spellCheck={false} />
      <p className="hint">{tr('名称可能被伪造，以合约地址为准。')}</p>
      <ErrorText error={err} />
      <div className="row" style={{ marginTop: 16, justifyContent: 'flex-end' }}>
        <button className="ghost" onClick={onClose}>{tr('取消')}</button>
        <button className="primary" disabled={!addr.trim() || busy} data-testid="add-token" onClick={async () => {
          setErr(undefined);
          setBusy(true);
          try {
            const t = await call<{ symbol: string }>('addToken', { address: addr.trim(), networkId });
            toast(tr('已添加 {symbol}', { symbol: t.symbol }));
            onAdded();
          } catch (e) {
            setErr(e);
          } finally {
            setBusy(false);
          }
        }}>{busy ? tr('正在读取…') : tr('添加')}</button>
      </div>
    </Modal>
  );
}

export function Receive({ account, state, hydoriaName, sub }: { account: Pick<Account, 'address' | 'label'>; state: WalletState; hydoriaName?: string; sub?: 'sub' | 'multisig' | 'unknown' }) {
  const net = state.networks.find((n) => n.id === state.settings.networkId);
  return (
    <div className={hydoriaName ? "card receive hyd-receive" : "card receive"}>
      {hydoriaName && <h3 style={{ textAlign: 'center' }}>{tr('收款')} · HYDO</h3>}
      <div className="row" style={{ justifyContent: 'center', gap: 10 }}>
        <Avatar seed={account.address} size={28} />
        <strong>{account.label}</strong>
        <span className="badge test">{hydoriaName ?? net?.name}</span>
      </div>
      <div className="receive-qr"><QrCode text={account.address} size={208} /></div>
      <div className="addr-box" data-testid="receive-address"><Address value={account.address} /></div>
      <div className="row" style={{ justifyContent: 'center', marginTop: 14 }}>
        <CopyButton text={account.address} label={tr('复制地址')} className="primary" testid="receive-copy" />
      </div>
      <p className="muted small" style={{ textAlign: 'center' }}>{sub === 'unknown' ? tr('无法核实账户状态') : sub === 'multisig' ? tr('只接收 Hydoria 上的 HYDO。在其他链上，这个地址不由多签控制。') : sub ? tr('只能从 Hydoria 转入 HYDO。不要从其他链向子账户地址转账，资产取不回来。') : hydoriaName ? tr('Hydoria Native 和 EVM 共用此地址，请确认收款网络和资金域。') : tr('仅限 EVM 网络资产，不要从比特币等链转入')}</p>
    </div>
  );
}

export const isAddr = (s: string) => /^0x[0-9a-fA-F]{40}$/.test(s.trim());

/** 收款地址输入：格式检查、已保存收款人提示与快捷选择（EVM 与 Hydoria 共用）。 */
export function RecipientInput({ id, value, onChange, disabled, testid }: { id: string; value: string; onChange: (v: string) => void; disabled?: boolean; testid: string }) {
  const { data: recipients } = useAsync<Recipient[]>(() => call('recipients').catch(() => []), []);
  const known = recipients?.find((r) => r.address.toLowerCase() === value.trim().toLowerCase());
  return (
    <>
      <input id={id} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} placeholder="0x…" data-testid={testid} autoComplete="off" spellCheck={false} className="mono-input" />
      {value && (isAddr(value) ? (
        known ? <div className="field-note ok"><Icon name="check" size={14} />{tr('已保存的收款人：{label}', { label: known.label })}</div>
          : <div className="field-note warn"><Icon name="alert" size={14} />{tr('新地址：确认窗口会要求核对尾号')}</div>
      ) : <div className="field-note bad"><Icon name="x" size={14} />{tr('地址应为 0x 开头的 40 位十六进制')}</div>)}
      {recipients && recipients.length > 0 && (
        <div className="chips">
          {recipients.map((r) => (
            <button key={r.address} className={`chip ${known?.address === r.address ? 'on' : ''}`} disabled={disabled} onClick={() => onChange(r.address)}>
              <Avatar seed={r.address} size={18} />{r.label}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

export function Send({ account, state, onNav }: { account: number; state: WalletState; onNav: (t: string) => void }) {
  const balances = useAsync(() => call('balances', { accountIndex: account }), [account, state.settings.networkId]);
  const data = balances.error ? undefined : balances.data;
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [token, setToken] = useState('');
  const [err, setErr] = useState<unknown>();
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const asset = token ? data?.tokens.find((t: any) => t.address === token) : data?.native;
  const bal = asset && asset.balance !== null ? formatBalance(asset.balance, asset.decimals ?? 18) : undefined;
  const looksAddr = isAddr(to);
  const id = useId();
  return (
    <div className="card form-card">
      <ErrorText error={balances.error} />
      <label htmlFor={id + 'asset'} style={{ marginTop: 0 }}>{tr('资产##field')}</label>
      <select id={id + 'asset'} value={token} disabled={busy} onChange={(e) => { setToken(e.target.value); setAmount(''); setErr(undefined); setSent(false); }} data-testid="send-asset">
        <option value="">{data?.native.symbol ?? tr('原生币')}</option>
        {data?.tokens.map((t: any) => <option key={t.address} value={t.address}>{t.symbol} · {short(t.address)}</option>)}
      </select>

      <label htmlFor={id + 'to'}>{tr('收款地址')}</label>
      <RecipientInput id={id + 'to'} value={to} disabled={busy} testid="send-to" onChange={(v) => { setTo(v); setErr(undefined); setSent(false); }} />

      <label htmlFor={id + 'amount'}>{tr('金额')}</label>
      <div className="input-wrap">
        <input id={id + 'amount'} value={amount} disabled={busy} onChange={(e) => { setAmount(e.target.value); setErr(undefined); setSent(false); }} placeholder="0.0" data-testid="send-amount" inputMode="decimal" className="amount-input" />
        <span className="addon muted">{asset?.symbol ?? ''}</span>
      </div>
      {bal !== undefined && <div className="hint">{tr('可用：')}<span>{bal} {asset?.symbol}</span> <button className="link-btn" data-testid="send-max" disabled={busy || !asset || (!token && !looksAddr)} onClick={async () => {
        setBusy(true); setErr(undefined); setSent(false);
        try {
          const value = token ? formatUnits(BigInt(asset.balance), asset.decimals) : (await call<{ amount: string }>('maxTransfer', { accountIndex: account, to: to.trim(), networkId: state.settings.networkId })).amount;
          setAmount(value);
        } catch (e) { setErr(e); } finally { setBusy(false); }
      }}>{tr('全部')}</button>{tr('（原生币需留出手续费）')}</div>}

      <button className="primary large block" style={{ marginTop: 20 }} disabled={busy || !looksAddr || !amount.trim()} data-testid="send-submit" onClick={async () => {
        setBusy(true);
        setErr(undefined);
        setSent(false);
        try {
          await call('proposeTransfer', { accountIndex: account, to: to.trim(), amount: amount.trim(), token: token || undefined, networkId: state.settings.networkId });
          setSent(true);
        } catch (e) {
          setErr(e);
        } finally {
          setBusy(false);
        }
      }}>{busy ? tr('正在准备…') : tr('在确认窗口核对')}</button>
      <ErrorText error={err} />
      {sent && (
        <Callout kind="ok" title={tr('确认窗口已打开')} action={<button className="small" onClick={() => onNav('history')}>{tr('查看记录')}</button>}>
        </Callout>
      )}
      <p className="hint" style={{ marginTop: 14 }}><Icon name="shield" size={13} />{' '}{tr('不从交易历史自动补全地址，避免地址投毒。')}</p>
    </div>
  );
}

const STATUS: Record<string, [string, string]> = {
  signed: [tr('已签名'), 'pending'], submitted: [tr('已提交'), 'pending'], unknown: [tr('核对中'), 'pending warn'], included: [tr('已上链'), 'ok'], finalized: [tr('已确认'), 'ok'], failed: [tr('失败'), 'bad'], dropped: [tr('已作废'), 'bad'],
};

/** 一笔 EVM 或比特币交易。place 替换网络名；move 给出时表示自己资金域之间的划转。 */
export function ExecutionRow({ e, state, reload, place, move }: { e: Execution; state: WalletState; reload: () => void; place?: string; move?: string }) {
  const [open, setOpen] = useState(false);
  const net = state.networks.find((n) => n.id === e.networkId);
  const [label, cls] = STATUS[e.status] ?? [e.status, ''];
  // ERC-20 报告中的原生币变化包含手续费，不能作为代币转出金额。
  const changes = e.report?.balanceChanges;
  const token = changes?.find(c => c.asset !== 'native');
  const amount = token ? (token.delta.startsWith('-') ? token : undefined) : changes?.[0];
  const pending = !e.report && e.payment;
  const ic: IconName = e.status === 'failed' || e.status === 'dropped' ? 'x' : move ? 'swap' : 'send';
  return (
    <Fragment>
      <button className="list-row" data-testid="history-row" data-status={e.status} aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className={`ic-circle ${cls.includes('bad') ? 'bad' : cls.includes('ok') ? 'ok' : 'accent'}`}><Icon name={ic} size={17} /></span>
        <div className="meta">
          <div className="title">{move ?? <>{tr('发送')}{(e.paymentRecipient || e.counterparty) ? tr(' 至 {0}', { 0: short(e.paymentRecipient || e.counterparty!) }) : ''}</>}</div>
          <div className="sub">{fmtTime(e.createdAt)} · {e.chain === 'btc' ? tr('比特币 {0}', { 0: e.networkId.slice(4) }) : place ?? net?.name}{e.lastError ? ` · ${describeError(new Error(e.lastError))}` : ''}</div>
        </div>
        <div className="end">
          {amount && <div className="title mono">{formatUnits(BigInt(amount.delta), amount.decimals, 6)} {amount.symbol}</div>}
          {pending && <div className="title mono" data-testid="pending-amount">{formatUnits(-BigInt(pending.amount), pending.decimals, 6)} {pending.symbol}</div>}
          {e.chain === 'btc' && e.btcAmount && !amount && <div className="title mono">-{formatUnits(BigInt(e.btcAmount), 8, 8)} BTC</div>}
          <span className={`status ${cls}`}>{businessLabel(e.business) ?? broadcastLabel(e.status, e.broadcast?.phase) ?? label}</span>
        </div>
        <span className="chev" data-testid={e.report ? 'show-report' : undefined}><Icon name={open ? 'chevronDown' : 'chevronRight'} size={16} /></span>
      </button>
      {e.receiptConflict && <div className="small">
        {tr('回执冲突，请核对交易哈希并配置独立节点。')} <span className="mono">{e.txHash}</span>
        <button className="small" onClick={() => call('reviewConflict', { planId: e.planId }).then(reload, reload)}>{tr('重新核对回执')}</button>
      </div>}
      {open && <div className="list-detail">{e.report ? <Report e={e} explorer={net?.explorerUrl} /> : (
        <dl className="kv" data-testid="pending-detail">
          <dt>{tr('状态')}</dt><dd>{label}{e.lastError ? ` · ${describeError(new Error(e.lastError))}` : ''}</dd>
          {(e.paymentRecipient || e.counterparty) && <><dt>{tr('收款地址')}</dt><dd className="mono">{e.paymentRecipient || e.counterparty}</dd></>}
          <dt>{tr('交易哈希')}</dt><dd className="mono"><TxHash e={e} explorer={net?.explorerUrl} /></dd>
        </dl>
      )}</div>}
    </Fragment>
  );
}

export function History({ state, chain, networkId, address }: { state: WalletState; chain: 'evm' | 'btc'; networkId?: string; address: string }) {
  const all = useAsync<Execution[]>(() => call('history'), []);
  const reload = all.reload;
  const data = all.data?.filter(e => (e.chain ?? 'evm') === chain &&
    e.networkId === (networkId ?? state.settings.networkId) && e.from.toLowerCase() === address.toLowerCase());
  useLive(reload);
  if (!data) return <SkeletonRows n={4} />;
  if (data.length === 0) return <div className="card"><Empty icon="activity" title={tr('还没有交易')} /></div>;
  return (
    <div className="list">
      {data.map((e) => <ExecutionRow key={e.planId} e={e} state={state} reload={reload} />)}
    </div>
  );
}

function TxHash({ e, explorer }: { e: Execution; explorer?: string }) {
  const text = short(e.txHash, 8);
  return <>{explorer && e.chain !== 'btc' ? <a href={`${explorer}/tx/${e.txHash}`} target="_blank" rel="noreferrer noopener">{text} <Icon name="external" size={12} /></a> : text} <CopyButton text={e.txHash} /></>;
}

function Report({ e, explorer }: { e: Execution; explorer?: string }) {
  const r = e.report!;
  return (
    <div data-testid="report">
      <div className="row" style={{ marginBottom: 8 }}>
        <span className="muted small">{tr('交易后总结（钱包根据链上数据计算）')}</span>
        <span className="spacer" />
        <span className="mono small"><TxHash e={e} explorer={explorer} /></span>
      </div>
      <table>
        <thead><tr><th>{tr('资产##field')}</th><th>{tr('交易前')}</th><th>{tr('交易后')}</th><th>{tr('变化')}</th></tr></thead>
        <tbody>
          {r.balanceChanges.map((c) => (
            <tr key={c.asset}>
              <td>{c.symbol}</td>
              <td data-label={tr('交易前')} className="mono">{formatUnits(BigInt(c.before), c.decimals, 8)}</td>
              <td data-label={tr('交易后')} className="mono">{formatUnits(BigInt(c.after), c.decimals, 8)}</td>
              <td data-label={tr('变化')} className="mono" data-testid="report-delta">{formatUnits(BigInt(c.delta), c.decimals, 8)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="small">{tr('实际手续费：')}<span className="mono" data-testid="report-fee">{formatUnits(BigInt(r.feeWei), r.feeDecimals ?? 18, 10)} {r.nativeSymbol}</span></p>
      {r.allowanceChanges.map((a) => (
        <p key={a.spender} className="small">{tr('授权变化：')}<Address value={a.spender} full={false} /> {a.before} → {a.after}</p>
      ))}
      {r.narrative && (
        <Callout icon="sparkles" title={tr('AI 叙述（不引入新数字，不构成投资建议）')}>
          <span data-testid="narrative">{r.narrative}</span>
        </Callout>
      )}
    </div>
  );
}

export function Recipients() {
  const { data, reload } = useAsync<Recipient[]>(() => call('recipients'), []);
  useLive(reload);
  const [addr, setAddr] = useState('');
  const [label, setLabel] = useState('');
  const [err, setErr] = useState<unknown>();
  return (
    <>
      <div className="card">
        <h3>{tr('添加收款人')}</h3>
        <div className="row wrap">
          <input placeholder={tr('名称，例如 小王')} value={label} onChange={(e) => setLabel(e.target.value)} style={{ maxWidth: 180 }} data-testid="recipient-label" />
          <input placeholder="0x…" value={addr} onChange={(e) => setAddr(e.target.value)} data-testid="recipient-address" style={{ flex: 1, minWidth: 240 }} spellCheck={false} />
          <button className="primary" disabled={!addr.trim() || !label.trim()} onClick={async () => {
            setErr(undefined);
            try {
              await call('addRecipient', { address: addr.trim(), label });
              toast(tr('已保存 {label}', { label }));
              setAddr('');
              setLabel('');
              reload();
            } catch (e) {
              setErr(e);
            }
          }} data-testid="add-recipient"><Icon name="plus" size={15} />{tr('保存')}</button>
        </div>
        <ErrorText error={err} />
      </div>
      {data && data.length === 0 && <div className="card"><Empty icon="contacts" title={tr('还没有收款人')} /></div>}
      {data && data.length > 0 && (
        <div className="list">
          {data.map((r) => (
            <div className="list-row" key={r.address}>
              <Avatar seed={r.address} size={36} />
              <div className="meta"><div className="title">{r.label}</div><div className="sub"><Address value={r.address} /></div></div>
              <div className="end muted small">{r.uses ? tr('付款 {uses} 次', { uses: r.uses }) : tr('尚未付款')}</div>
              <CopyButton text={r.address} />
              <button className="icon-btn" title={tr('删除')} onClick={async () => { await call('removeRecipient', { address: r.address }); toast(tr('已删除')); reload(); }}><Icon name="trash" size={16} /></button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

const faviconOf = (origin: string) => origin.replace(/^https?:\/\//, '').slice(0, 1).toUpperCase();

export function Connections({ state }: { state: WalletState }) {
  const { data, reload } = useAsync<DappConnection[]>(() => call('connections'), []);
  useLive(reload);
  const safe = useAsync<{ vaults: { address: string; label: string; networkId: string; threshold: number; members: unknown[] }[] }>(() => call('safeList'), []);
  useLive(safe.reload);
  const vaults = safe.data?.vaults ?? [];
  const [err, setErr] = useState<unknown>();
  return (
    <>
      <ErrorText error={err} />
      {data && data.length === 0 && <div className="card"><Empty icon="link" title={tr('没有已连接的网站')} /></div>}
      {data && data.length > 0 && (
        <div className="list">
          {data.map((c) => {
            const address = c.accounts[0] ?? '';
            const here = vaults.filter(v => v.networkId === c.networkId);
            const vault = here.find(v => v.address.toLowerCase() === address.toLowerCase());
            const acc = state.accounts.find(a => a.address.toLowerCase() === address.toLowerCase());
            const value = vault ? `v:${vault.address}` : acc ? `a:${acc.index}` : '';
            return <div className="list-row connection-row" key={c.origin}>
              <span className="site-ic">{faviconOf(c.origin)}</span>
              <div className="meta">
                <div className="title mono">{c.origin.replace(/^https:\/\//, '')}</div>
                <div className="sub">{tr('{0} · {1} 连接', { 0: state.networks.find((n) => n.id === c.networkId)?.name ?? c.networkId, 1: fmtTime(c.connectedAt) })}</div>
                {!value && !safe.loading && <div className="warnc small" data-testid="connection-unavailable">
                  {tr('原授权地址在本机不可用，请重新选择。')}<br /><Address value={address} />
                </div>}
              </div>
              <select
                value={value}
                onChange={async (e) => {
                  const x = e.target.value;
                  setErr(undefined);
                  try {
                    await call('switchConnection', x.startsWith('v:') ? { origin: c.origin, vault: x.slice(2) } : { origin: c.origin, accountIndex: Number(x.slice(2)) });
                    toast(tr('已更新该网站的授权地址'));
                    reload();
                  } catch (er) { setErr(er); }
                }}
                style={{ width: 'auto', maxWidth: 260 }}
                data-testid="connection-address"
              >
                {!value && <option disabled value="">{tr('请选择地址')}</option>}
                <optgroup label={tr('普通账户')}>
                  {state.accounts.map((a) => <option key={a.index} value={`a:${a.index}`}>{a.label} · {short(a.address)}</option>)}
                </optgroup>
                {here.length > 0 && (
                  <optgroup label={tr('抗量子保险箱')}>
                    {here.map((v) => <option key={v.address} value={`v:${v.address}`}>{v.label} · {v.threshold}/{v.members.length}</option>)}
                  </optgroup>
                )}
              </select>
              <select
                value={c.networkId}
                aria-label={tr('网络')}
                onChange={async (e) => {
                  setErr(undefined);
                  try {
                    await call('switchConnectionNetwork', { origin: c.origin, networkId: e.target.value });
                    toast(tr('已更新该网站的授权网络'));
                    reload();
                  } catch (er) { setErr(er); }
                }}
                style={{ width: 'auto', maxWidth: 200 }}
                data-testid="connection-network"
              >
                {state.networks.filter((n) => !n.testnet || state.settings.showTestnets || n.id === c.networkId).map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
              </select>
              <button className="small" onClick={async () => { await call('revokeConnection', { origin: c.origin }); toast(tr('已断开')); reload(); }} data-testid="revoke">{tr('断开')}</button>
            </div>;
          })}
        </div>
      )}
    </>
  );
}

const ACTIONS: Record<string, string> = {
  createWallet: tr('创建钱包'), importWallet: tr('导入钱包'), unlock: tr('解锁'), lock: tr('锁定'), connect: tr('网站连接'), connectRejected: tr('拒绝连接'),
  revokeConnection: tr('断开网站'), switchConnection: tr('切换网站地址'), proposeTx: tr('发起交易'), proposeMessage: tr('请求签名'), approve: tr('批准'), reject: tr('拒绝'),
  setAiConfig: tr('修改 AI 设置'), createPqCredential: tr('生成后量子凭证'), forbidden: tr('越权请求被拒'), approveMessage: tr('批准签名'),
  addNetwork: tr('添加网络'), btcBroadcast: tr('比特币广播'), btcTxidMismatch: tr('比特币交易号不一致'), changePassword: tr('修改密码'),
  clearConversations: tr('清除 AI 对话'), dropped: tr('交易作废'), exportBackup: tr('导出备份'), exportMnemonic: tr('查看助记词'), exportPsbt: tr('导出 PSBT'),
  hashMismatch: tr('哈希不一致'), importBackup: tr('导入备份'), pageAction: tr('AI 页面操作'), pageSave: tr('保存 AI 页面'), registerAuthenticator: tr('启用系统验证'),
  reportFailed: tr('交易总结失败'), setBtcConfig: tr('修改比特币设置'), approveSafe: tr('保险箱签名'), safeDeployStopped: tr('保险箱部署中止'),
  safeDeployed: tr('保险箱已部署'), safeExport: tr('导出待签包'), safeForget: tr('移除保险箱'), safeImport: tr('导入待签包'), safeExportVault: tr('导出保险箱信息'), safeMemberChanged: tr('保险箱成员变更'),
  safeMemberExport: tr('导出成员公钥'), safePrepare: tr('准备保险箱'), safePropose: tr('发起保险箱提案'), safeRecoveryMember: tr('生成恢复成员'),
  safeThresholdSynced: tr('同步保险箱门限'),
};
const RISKY = new Set(['forbidden', 'hashMismatch', 'btcTxidMismatch', 'exportMnemonic', 'connectRejected', 'reject', 'safeDeployStopped']);
const GOOD = new Set(['approve', 'approveMessage', 'approveSafe', 'registerAuthenticator', 'safeDeployed']);
function actorLabel(a: string) {
  if (a.startsWith('dapp:')) return tr('网站 {0}', { 0: a.slice(5) });
  if (a.startsWith('wallet-ui')) return tr('钱包页面');
  if (a.startsWith('ai')) return tr('AI 助手');
  return a;
}

export function Audit() {
  const { data, reload } = useAsync<any[]>(() => call('audit'), []);
  useLive(reload);
  const [q, setQ] = useState('');
  const shown = data?.filter((a) => !q || `${ACTIONS[a.action] ?? a.action} ${actorLabel(a.actor)} ${a.detail}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <div className="row" style={{ marginBottom: 14 }}>
        <p className="muted" style={{ flex: 1, margin: 0 }}>{tr('只记录在本机，不含秘密。')}</p>
        <div className="search-box"><Icon name="search" size={15} /><input placeholder={tr('筛选')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </div>
      {!shown ? <SkeletonRows n={5} /> : shown.length === 0 ? <div className="card"><Empty icon="log" title={tr('没有记录')} /></div> : (
        <div className="list">
          {shown.map((a) => (
            <div className="list-row compact" key={a.id}>
              <span className={`ic-circle sm ${RISKY.has(a.action) ? 'bad' : GOOD.has(a.action) ? 'ok' : ''}`}><Icon name={RISKY.has(a.action) ? 'alert' : GOOD.has(a.action) ? 'check' : 'info'} size={14} /></span>
              <div className="meta">
                <div className="title" title={a.action}>{ACTIONS[a.action] ?? a.action}</div>
                <div className="sub">{actorLabel(a.actor)}{a.detail ? <> · <span className="mono">{a.detail}</span></> : null}</div>
              </div>
              <div className="end muted small">{fmtTime(a.at)}</div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
