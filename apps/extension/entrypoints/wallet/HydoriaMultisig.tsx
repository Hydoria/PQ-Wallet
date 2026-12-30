// Hydoria 多签：设置多签、添加已有多签、待签请求。成员之间复制文本交换签名。
import { useId, useState } from 'react';
import { call } from '@/lib/client';
import type { HydoriaNetwork, HydoriaTarget } from '@/lib/hydoria';
import { locale, tr } from '@/lib/i18n';
import { ErrorText, describeError, useAsync, useLive } from '@/ui/components';
import { Icon } from '@/ui/icons';
import { Callout, CopyButton, Modal, short, toast } from '@/ui/kit';
import type { HydoriaMultisig } from './HydoriaView';

interface Row {
  id: string; kind: 'action' | 'policy'; account: string; summary: string; threshold: number; members: string[]; signed: string[];
  expiresAt: number; canSign: boolean; ready: boolean; stale: boolean; submitted: boolean; error?: string; text: string;
}

export function HydoriaMultisigs({ account, address, sub, net, list, hasSubs, onPick }: {
  account: number; address: string; sub?: HydoriaTarget; net: HydoriaNetwork; hasSubs: boolean;
  list: { data?: HydoriaMultisig[]; error: unknown; reload: () => void };
  onPick: (target?: HydoriaTarget) => void;
}) {
  const [dialog, setDialog] = useState<'add' | 'import' | 'setup'>();
  const [err, setErr] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const run = (action: string, x: object = {}) => call<any>('hydoriaCosign', { action, networkId: net.id, ...x });
  const rows = useAsync<Row[]>(() => run('list'), [net.id]);
  useLive(rows.reload, 10000);
  useLive(list.reload, 15000);
  const act = async (action: string, x: object) => {
    setErr(undefined);
    setBusy(true);
    try { await run(action, x); rows.reload(); list.reload(); } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  // 当前操作的多签账户，或当前账户自己已是多签
  const current = list.data?.find((m) => m.address === (sub ?? address).toString().toLowerCase());
  const done = () => { setDialog(undefined); rows.reload(); list.reload(); };

  return (
    <div data-testid="hydoria-multisig">
      <div className="section-title">
        <h3>{tr('多签账户')}</h3><span className="spacer" />
        <button className="ghost small" onClick={() => setDialog('add')} data-testid="ms-add">{tr('添加已有多签')}</button>
        {typeof sub !== 'number' && list.data && (current ? sub !== undefined : true) &&
          <button className="small" disabled={!current && hasSubs} onClick={() => setDialog('setup')} data-testid="ms-setup">{current ? tr('修改成员') : tr('改为多签')}</button>}
      </div>
      <p className="hint">{!current && hasSubs ? tr('这个账户有子账户，暂时不能改为多签') : tr('多签账户由多名成员共同控制，凑够签名才能操作。')}</p>
      <ErrorText error={list.error} />
      {!!list.data?.length && (
        <div className="list" data-testid="ms-list">
          {list.data.map((m) => (
            <div className="list-row" key={m.address} data-ms={m.address}>
              <div className="meta">
                <div className="title">{tr('{m}/{n} 多签', { m: m.threshold, n: m.members.length })}{' '}{m.address === sub ? <span className="badge">{tr('当前')}</span> : !m.member && <span className="badge test">{tr('本钱包不是成员')}</span>}</div>
                <div className="sub mono" title={m.address}>{short(m.address, 6)}</div>
              </div>
              <div className="row">
                <CopyButton text={m.address} />
                <button className="ghost small" onClick={() => act('forget', { address: m.address })} data-testid="ms-forget">{tr('移除')}</button>
                <button className="small" disabled={!m.member || m.address === sub} onClick={() => onPick(m.address)} data-testid="ms-switch">{tr('切换')}</button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="section-title">
        <h3>{tr('待签请求')}</h3><span className="spacer" />
        <button className="small" onClick={() => setDialog('import')} data-testid="cs-import">{tr('导入')}</button>
      </div>
      <p className="hint">{tr('签名后复制请求发给其他成员，对方导入、签名，再把新文本发回来。请求 48 小时内有效。')}</p>
      <ErrorText error={err ?? rows.error} />
      {!!rows.data?.length && (
        <div className="list" data-testid="cs-list">
          {rows.data.map((r) => (
            <div className="list-row" key={r.id} data-cs={r.id} data-kind={r.kind} data-signed={r.signed.length} style={{ flexWrap: 'wrap' }}>
              <div className="meta" style={{ minWidth: 220 }}>
                <div className="title" style={{ overflowWrap: 'anywhere' }}>{r.error ? describeError(new Error(r.error)) : r.summary}</div>
                {!r.error && <div className="sub">
                  {tr('签名 {a}/{b}', { a: r.signed.length, b: r.threshold })} · {short(r.account)} · {r.stale ? <span className="err">{tr('已失效，请重新发起')}</span> : r.submitted ? tr('已提交') : tr('{t} 前有效', { t: new Date(r.expiresAt).toLocaleString(locale()) })}
                </div>}
              </div>
              <div className="row">
                <button className="ghost small" onClick={() => act('remove', { id: r.id })} data-testid="cs-remove">{tr('删除')}</button>
                {!r.error && !r.stale && !r.submitted && <>
                  <CopyButton text={r.text} label={tr('复制请求')} className="ghost small" testid="cs-copy" />
                  {r.canSign && <button className={r.ready ? 'ghost small' : 'small'} disabled={busy} onClick={() => act('sign', { id: r.id })} data-testid="cs-sign">{tr('签名')}</button>}
                  {r.ready && <button className="primary small" disabled={busy} onClick={() => act(r.kind === 'policy' ? 'migrate' : 'submit', { id: r.id })} data-testid="cs-submit">{r.kind === 'policy' ? tr('下一步') : tr('提交')}</button>}
                </>}
              </div>
            </div>
          ))}
        </div>
      )}

      {dialog === 'add' && <TextDialog title={tr('添加已有多签')} label={tr('多签账户地址')} onClose={() => setDialog(undefined)} onSubmit={async (v) => { await run('add', { address: v }); done(); }} />}
      {dialog === 'import' && <TextDialog title={tr('导入待签请求')} label={tr('粘贴其他成员发来的文本')} area onClose={() => setDialog(undefined)} onSubmit={async (v) => { await run('import', { text: v }); toast(tr('已导入，签名已核对')); done(); }} />}
      {dialog === 'setup' && <Setup current={current} onClose={() => setDialog(undefined)} onSubmit={async (threshold, members) => { await run('policy', { accountIndex: account, sub, threshold, members }); done(); }} />}
    </div>
  );
}

function TextDialog({ title, label, area, onClose, onSubmit }: { title: string; label: string; area?: boolean; onClose: () => void; onSubmit: (v: string) => Promise<void> }) {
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

function Setup({ current, onClose, onSubmit }: { current?: HydoriaMultisig; onClose: () => void; onSubmit: (threshold: number, members: string[]) => Promise<void> }) {
  const id = useId();
  const [text, setText] = useState(current?.members.join('\n') ?? '');
  const [threshold, setThreshold] = useState(current?.threshold ?? 2);
  const [ack, setAck] = useState(!!current);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>();
  const members = text.split(/[\s,，]+/).filter(Boolean);
  return (
    <Modal title={current ? tr('修改成员') : tr('改为多签')} onClose={onClose} testid="ms-dialog">
      <label htmlFor={id + 'm'} style={{ marginTop: 0 }}>{tr('成员地址，每行一个')}</label>
      <textarea id={id + 'm'} rows={5} className="mono" value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} autoFocus data-testid="ms-members" />
      <label htmlFor={id + 't'}>{tr('需要几人签名')}</label>
      <input id={id + 't'} type="number" min={1} max={Math.max(1, members.length)} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} data-testid="ms-threshold" />
      <p className="hint">{tr('成员不能是这个账户自己。新成员先签名同意，人数达到门限后，才能提交更改。')}</p>
      {!current && (
        <Callout kind="warn" title={tr('改为多签后不能变回单钥账户')}>
          {tr('普通 EVM 交易会停用，已有代理仍然有效。同一地址在其他链上仍由原私钥控制。')}
          <label className="row" style={{ marginTop: 8 }}><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} data-testid="ms-ack" style={{ width: 'auto' }} />{tr('我已了解')}</label>
        </Callout>
      )}
      <ErrorText error={err} />
      <div className="row" style={{ marginTop: 16, justifyContent: 'flex-end' }}>
        <button className="ghost" onClick={onClose}>{tr('取消')}</button>
        <button className="primary" disabled={busy || !ack || !members.length || threshold < 1 || threshold > members.length} data-testid="ms-ok" onClick={async () => {
          setBusy(true);
          setErr(undefined);
          try { await onSubmit(threshold, members); } catch (e) { setErr(e); setBusy(false); }
        }}>{tr('建立同意请求')}</button>
      </div>
    </Modal>
  );
}
