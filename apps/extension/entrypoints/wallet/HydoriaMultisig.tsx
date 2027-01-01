// Hydoria 多签：设置多签、添加已有多签、待签请求。成员之间复制文本交换签名。
import { useId, useState, type ReactNode } from 'react';
import { call } from '@/lib/client';
import { locale, tr } from '@/lib/i18n';
import { Address, ErrorText, describeError, useAsync, useLive } from '@/ui/components';
import { sanitizeText } from '@/lib/text-safety';
import { Icon } from '@/ui/icons';
import { formatBalance } from '@/lib/units';
import { Callout, CopyButton, Modal, short, toast } from '@/ui/kit';
import type { HydoriaMultisig } from './HydoriaView';
import type { CosignRow } from '@/background/hydoria-cosign';

export const cosign = (networkId: string, action: string, x: object = {}) => call<any>('hydoriaCosign', { action, networkId, ...x });

/** 待签请求列表与操作。放在页面层，便于有请求时把它提到最前。 */
export function useRequests(networkId: string, onChange: () => void) {
  const [err, setErr] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const rows = useAsync<CosignRow[]>(() => cosign(networkId, 'list'), [networkId]);
  useLive(rows.reload, 10000);
  const done = () => { rows.reload(); onChange(); };
  const act = async (action: string, id: string) => {
    setErr(undefined);
    setBusy(true);
    try { await cosign(networkId, action, { id }); done(); } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  const load = async (text: string) => { await cosign(networkId, 'import', { text }); done(); };
  return { rows, err, busy, act, load };
}

/** 一块内容：标题、一句说明和操作在上，列表在下。 */
export function Panel({ title, desc, actions, children, testid, data }: { data?: Record<string, string>; title: ReactNode; desc: ReactNode; actions?: ReactNode; children?: ReactNode; testid?: string }) {
  return (
    <section className="list panel" data-testid={testid} {...data}>
      <header><div className="meta"><h3>{title}</h3><div className="desc">{desc}</div></div>{actions && <div className="row">{actions}</div>}</header>
      {children}
    </section>
  );
}

export function Requests({ x: { rows, err, busy, act }, onImport }: { x: ReturnType<typeof useRequests>; onImport: () => void }) {
  return (
    <Panel testid="hydoria-multisig" title={<>{tr('待签请求')}{!!rows.data?.length && <>{' '}<span className="badge">{rows.data.length}</span></>}</>}
      desc={tr('签名后复制给其他成员，收到对方发回的文本再导入。')}
      actions={<button className="small" onClick={onImport} data-testid="cs-import"><Icon name="download" size={14} />{tr('导入')}</button>}>
      <ErrorText error={err ?? rows.error} />
      {rows.data?.map((r) => {
        const open = !r.error && !r.stale && !r.submitted;
        const remaining = r.threshold - r.signed.length;
        return (
          <div className="list-row" key={r.id} data-cs={r.id} data-kind={r.kind} data-signed={r.signed.length}>
            <span className={`ic-circle ${r.error || r.stale ? 'bad' : r.ready || r.submitted ? 'ok' : 'accent'}`}>{r.error ? <Icon name="alert" size={17} /> : <b className="small">{r.signed.length}/{r.threshold}</b>}</span>
            <div className="meta">
              <div className="title">{r.error ? describeError(new Error(r.error)) : r.summary}</div>
              {r.proposed && <details className="small" data-testid="cs-members">
                <summary>{tr('拟议多签 {m}/{n}', { m: r.proposed.threshold, n: r.proposed.members.length })} · {r.proposed.members.map((a) => short(a)).join(', ')}</summary>
                {r.proposed.members.map((a) => <div key={a} className="mono">{a}</div>)}
              </details>}
              {r.revokedAgent && <div className="small" data-testid="cs-agent">
                {sanitizeText(r.revokedAgent.name, 32)} · <Address value={r.revokedAgent.address} />
              </div>}
              {!r.error && <div className="sub">
                {tr('多签')} <span className="mono">{short(r.signer)}</span>{r.sub !== undefined && <> · {tr('子账户 {index}', { index: r.sub })}</>} · {r.stale ? <span className="err">{tr('已失效，请重新发起')}</span> : r.submitted ? tr('已提交') : remaining > 0 ? tr('还差 {n} 人签名', { n: remaining }) : r.ready ? tr('签名已够') : tr('签名已齐，请复制请求交给当前控制者')}
                {open && <> · {tr('{t} 前有效', { t: new Date(r.expiresAt).toLocaleString(locale(), { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) })}</>}
              </div>}
            </div>
            <div className="row">
              <button className="icon-btn" title={tr('删除')} aria-label={tr('删除')} onClick={() => act('remove', r.id).then(() => { if (r.kind === 'action' && r.signed.length) toast(tr('只从本机删除。已发给其他成员的签名在过期前仍然有效')); })} data-testid="cs-remove"><Icon name="trash" size={15} /></button>
              {open && <>
                <CopyButton text={r.text} label={tr('复制请求')} className="small" testid="cs-copy" />
                {r.canSign && <button className={r.ready ? 'small' : 'primary small'} disabled={busy} onClick={() => act('sign', r.id)} data-testid="cs-sign">{tr('签名')}</button>}
                {r.ready && <button className="primary small" disabled={busy} onClick={() => act(r.kind === 'policy' ? 'migrate' : 'submit', r.id)} data-testid="cs-submit">{r.kind === 'policy' ? tr('下一步') : tr('提交')}</button>}
              </>}
            </div>
          </div>
        );
      })}
    </Panel>
  );
}

export function TextDialog({ title, label, area, onClose, onSubmit }: { title: string; label: string; area?: boolean; onClose: () => void; onSubmit: (v: string) => Promise<void> }) {
  const id = useId();
  const [v, setV] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>();
  const field = { id, value: v, spellCheck: false, autoFocus: true, 'data-testid': 'ms-text' };
  return (
    <Modal title={title} onClose={onClose} testid="ms-dialog">
      <label htmlFor={id} style={{ marginTop: 0 }}>{label}</label>
      {area ? <textarea {...field} rows={6} className="mono" onChange={(e) => setV(e.target.value)} /> : <input {...field} placeholder="0x…" onChange={(e) => setV(e.target.value)} />}
      <ErrorText error={err} />
      <div className="row" style={{ marginTop: 16, justifyContent: 'flex-end' }}>
        <button className="ghost" onClick={onClose}>{tr('取消')}</button>
        <button className="primary" disabled={busy || !v.trim()} data-testid="ms-ok" onClick={async () => {
          setBusy(true);
          setErr(undefined);
          try { await onSubmit(v.trim()); } catch (e) { setErr(e); setBusy(false); }
        }}>{tr('确定')}</button>
      </div>
    </Modal>
  );
}

export function Setup({ account, networkId, own, current, onClose, onSubmit }: { account: number; networkId: string; own: string; current?: HydoriaMultisig; onClose: () => void; onSubmit: (threshold: number, members: string[]) => Promise<void> }) {
  const id = useId();
  const [text, setText] = useState(current?.members.join('\n') ?? own + '\n');
  const [threshold, setThreshold] = useState(current?.threshold ?? 2);
  const [ack, setAck] = useState(!!current);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>();
  // 改为多签后本钱包不能再从 EVM 域转出，先提醒还有多少资产在里面
  const evm = useAsync(async () => {
    if (current) return;
    const o = await call<{ balances: { evm: string | null }; errors: Record<string, string>; tokens: { symbol: string; decimals: number; balance: string | null }[] }>('hydoriaOverview', { accountIndex: account, networkId });
    const assets = [{ symbol: 'HYDO', decimals: 18, balance: o.balances.evm }, ...o.tokens];
    return {
      incomplete: !!o.errors.tokens || assets.some((t) => t.balance === null),
      held: assets.flatMap((t) => t.balance !== null && BigInt(t.balance) > 0n ? [`${formatBalance(t.balance, t.decimals)} ${t.symbol}`] : []),
    };
  }, [account, networkId, !!current]);
  const members = text.split(/[\s,，]+/).filter(Boolean);
  return (
    <Modal title={current ? tr('修改成员') : tr('改为多签')} onClose={onClose} testid="ms-dialog">
      <label htmlFor={id + 'm'} style={{ marginTop: 0 }}>{tr('成员地址，每行一个')}</label>
      <textarea id={id + 'm'} rows={5} className="mono" value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} autoFocus data-testid="ms-members" />
      <label htmlFor={id + 't'}>{tr('需要几人签名')}</label>
      <input id={id + 't'} type="number" min={1} max={Math.max(1, members.length)} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} data-testid="ms-threshold" />
      <p className="hint">{tr('可以包含自己的地址。新成员先签名同意，人数达到门限后，才能提交更改。')}</p>
      {!current && (
        <Callout kind="warn" title={tr('改为多签后不能变回单钥账户')}>
          {tr('子账户和代理照常使用，普通 EVM 交易会停用。请先把 EVM 域里的资产转出，否则本钱包动不了它们。同一地址在其他链上仍由原私钥控制。')}
          {evm.loading ? <p>{tr('正在核对 EVM 余额…')}</p> : (evm.error || evm.data?.incomplete) && (
            <p className="err" data-testid="ms-evm-unknown">{tr('未能完整核实 EVM 余额，请先自行核对。')}</p>
          )}
          {!!evm.data?.held.length && <p className="err" style={{ margin: '8px 0 0' }} data-testid="ms-evm">{tr('EVM 域里还有：{list}', { list: evm.data.held.join('、') })}</p>}
          <label className="row" style={{ marginTop: 8 }}><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} data-testid="ms-ack" style={{ width: 'auto' }} />{tr('我已了解')}</label>
        </Callout>
      )}
      <ErrorText error={err} />
      <div className="row" style={{ marginTop: 16, justifyContent: 'flex-end' }}>
        <button className="ghost" onClick={onClose}>{tr('取消')}</button>
        <button className="primary" disabled={busy || (!current && evm.loading) || !ack || !members.length || threshold < 1 || threshold > members.length} data-testid="ms-ok" onClick={async () => {
          setBusy(true);
          setErr(undefined);
          try { await onSubmit(threshold, members); } catch (e) { setErr(e); setBusy(false); }
        }}>{tr('建立同意请求')}</button>
      </div>
    </Modal>
  );
}
