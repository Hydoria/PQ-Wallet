// Hydoria 账户管理：子账户（开立、改名、切换）与代理（新建、撤销）。只在完整钱包页面提供。
import { useId, useState, type ReactNode } from 'react';
import { agentPossessionV1, secp256k1SignerV1 } from '@/vendor/hydoria-sdk/index.js';
import { call } from '@/lib/client';
import type { HydoriaNetwork, HydoriaTarget } from '@/lib/hydoria';
import { locale, tr } from '@/lib/i18n';
import { Address, ErrorText, useAsync, useLive } from '@/ui/components';
import { Icon } from '@/ui/icons';
import { Avatar, Callout, CopyButton, Modal, Skeleton, short, toast } from '@/ui/kit';
import { Panel, Requests, Setup, TextDialog, cosign, useRequests } from './HydoriaMultisig';
import type { HydoriaMultisig, HydoriaSub } from './HydoriaView';

interface Agent { slot: number; name: string; address: string; approvedMs: number; expiresMs: number; state: 'live' | 'expired' | 'revoked' }

const DAY = 86_400_000;
const nameOk = (s: string) => !!s.trim() && new TextEncoder().encode(s.trim()).length <= 32;

export function HydoriaAccounts({ account, main, address, label, sub, net, subs, multisigs, onPick, onFund }: {
  account: number; main: { address: string; label: string }; address: string; label: string; sub?: HydoriaTarget; net: HydoriaNetwork;
  subs: { data?: HydoriaSub[]; error: unknown; reload: () => void };
  multisigs: { data?: HydoriaMultisig[]; error: unknown; reload: () => void };
  onPick: (target?: HydoriaTarget) => void;
  onFund: (to: string) => void;
}) {
  const [naming, setNaming] = useState<HydoriaSub | 'new'>();
  const [dialog, setDialog] = useState<'add' | 'import' | 'setup'>();
  const [err, setErr] = useState<unknown>();
  const requests = useRequests(net.id, multisigs.reload);
  useLive(subs.reload, 15000);
  useLive(multisigs.reload, 15000);
  const mainAddress = main.address.toLowerCase();
  // 当前操作的多签账户，或当前账户自己已是多签
  const current = multisigs.data?.find((m) => m.address === address.toLowerCase());
  const hasSubs = !!subs.data?.length;
  const pending = !!requests.rows.data?.length;
  const pendingPanel = <Requests x={requests} onImport={() => setDialog('import')} />;

  return (
    <div data-testid="hydoria-accounts" className="panels">
      {pending && pendingPanel}

      <Panel title={tr('账户')} desc={tr('子账户资金独立，由主账户签名，Gas 从它自己的 HYDO 扣。')} actions={<>
        <button className="ghost small" onClick={() => setDialog('add')} data-testid="ms-add">{tr('添加已有多签')}</button>
        <button className="small" disabled={!subs.data} onClick={() => setNaming('new')} data-testid="sub-new"><Icon name="plus" size={14} />{tr('新建子账户')}</button>
      </>}>
        <ErrorText error={err ?? subs.error ?? multisigs.error} />
        {/* 主账户自己已是多签时，只列多签那一行 */}
        {!multisigs.data?.some((m) => m.address === mainAddress && m.member) && (
          <AccountRow address={main.address} name={main.label} kind={tr('主账户')} on={sub === undefined} onPick={() => onPick(undefined)} testid="main-switch" />
        )}
        {subs.data?.map((s) => (
          <AccountRow key={s.index} data={{ 'data-sub-row': s.index }} address={s.address} name={s.name || tr('子账户 {index}', { index: s.index })} kind={tr('子账户##one')} on={s.index === sub} onPick={() => onPick(s.index)} testid="sub-switch">
            <button className="ghost small" onClick={() => onFund(s.address)} data-testid="sub-fund">{tr('转入 HYDO')}</button>
            <button className="ghost small" onClick={() => setNaming(s)} data-testid="sub-rename">{tr('改名')}</button>
          </AccountRow>
        ))}
        {multisigs.data?.map((m) => (
          <AccountRow key={m.address} data={{ 'data-ms': m.address }} address={m.address} name={m.address === mainAddress ? main.label : tr('多签账户')} kind={tr('{m}/{n} 多签', { m: m.threshold, n: m.members.length })}
            on={m.address === sub} disabled={!m.member} note={m.member ? undefined : tr('本钱包不是成员')} onPick={() => onPick(m.address)} testid="ms-switch">
            {m.address !== mainAddress && <button className="ghost small" onClick={() => cosign(net.id, 'forget', { address: m.address }).then(multisigs.reload, setErr)} data-testid="ms-forget">{tr('移除')}</button>}
          </AccountRow>
        ))}
        {!subs.data && !subs.error && <div className="panel-note"><Skeleton w="36%" /></div>}
      </Panel>

      <Agents key={sub ?? 'main'} account={account} address={address} label={current?.address === mainAddress ? main.label : label} sub={sub} net={net} />

      {typeof sub !== 'number' && multisigs.data && (
        <Panel title={current ? tr('{m}/{n} 多签', { m: current.threshold, n: current.members.length }) : tr('多签')}
          desc={current ? tr('{n} 名成员中需 {m} 人签名', { m: current.threshold, n: current.members.length }) : hasSubs ? tr('这个账户有子账户，暂时不能改为多签') : tr('改为由多名成员共同控制，凑够签名才能操作。')}
          actions={(!current || sub !== undefined) && <button className="small" disabled={!current && hasSubs} onClick={() => setDialog('setup')} data-testid="ms-setup">{current ? tr('修改成员') : tr('改为多签')}</button>}>
          {current?.members.map((m) => (
            <div className="list-row slim" key={m}><Avatar seed={m} size={24} /><span className="mono meta">{m}</span><CopyButton text={m} /></div>
          ))}
        </Panel>
      )}

      {!pending && pendingPanel}

      {naming && <SubName sub={naming === 'new' ? undefined : naming} onClose={() => setNaming(undefined)}
        onSubmit={async (name) => { await call('hydoriaManage', { accountIndex: account, networkId: net.id, op: { kind: 'set-sub-account', index: naming === 'new' ? undefined : naming.index, name } }); }} />}
      {dialog === 'add' && <TextDialog title={tr('添加已有多签')} label={tr('多签账户地址')} onClose={() => setDialog(undefined)} onSubmit={async (v) => { await cosign(net.id, 'add', { address: v }); multisigs.reload(); setDialog(undefined); }} />}
      {/* 放在页面层：待签请求卡换位置时，对话框和已粘贴的文本不会丢 */}
      {dialog === 'import' && <TextDialog title={tr('导入待签请求')} label={tr('粘贴其他成员发来的文本')} area onClose={() => setDialog(undefined)} onSubmit={async (v) => { await requests.load(v); toast(tr('已导入，签名已核对')); setDialog(undefined); }} />}
      {dialog === 'setup' && <Setup current={current} onClose={() => setDialog(undefined)} onSubmit={async (threshold, members) => {
        await cosign(net.id, 'policy', { accountIndex: account, sub, threshold, members });
        requests.rows.reload();
        setDialog(undefined);
        window.scrollTo({ top: 0 }); // 新请求显示在页面顶部
      }} />}
    </div>
  );
}

/** 换账户时整块重建，不会把上一个账户的代理显示在这个账户名下。 */
function Agents({ account, address, label, sub, net }: { account: number; address: string; label: string; sub?: HydoriaTarget; net: HydoriaNetwork }) {
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState<unknown>();
  const list = useAsync<{ agents: Agent[]; freeSlot: number | null }>(() => call('hydoriaAgents', { accountIndex: account, sub, networkId: net.id }), [account, sub, net.id]);
  useLive(list.reload, 15000);
  const manage = (op: object) => call('hydoriaManage', { accountIndex: account, networkId: net.id, sub, op });
  const attempt = async (f: () => Promise<unknown>) => {
    setErr(undefined);
    try { await f(); } catch (e) { setErr(e); }
  };
  const order = { live: 0, expired: 1, revoked: 2 };
  const agents = list.data && [...list.data.agents].sort((a, b) => order[a.state] - order[b.state] || a.slot - b.slot);
  const live = agents?.filter((a) => a.state === 'live') ?? [];
  return (
    <Panel title={<>{tr('代理##list')}{' '}<span className="badge test">{label}</span></>} desc={tr('给程序用的密钥，可以在 Spot 交易，不能对外转账。')} actions={<>
      {live.length > 1 && <button className="ghost small" onClick={() => attempt(() => manage({ kind: 'revoke-all-agents' }))} data-testid="agent-revoke-all">{tr('撤销全部')}</button>}
      {typeof sub !== 'string' && <button className="small" disabled={list.data?.freeSlot == null} onClick={() => setAdding(true)} data-testid="agent-new"><Icon name="plus" size={14} />{tr('新建代理')}</button>}
    </>}>
      <ErrorText error={err ?? list.error} />
      {list.data?.freeSlot === null && <div className="panel-note warnc">{tr('代理槽位已用完。撤销的槽位 3 天后才能再用。')}</div>}
      {!agents ? !list.error && <div className="panel-note"><Skeleton w="36%" /></div> : !agents.length ? <div className="panel-note">{tr('还没有代理')}</div> : agents.map((a) => (
        <div className={`list-row ${a.state === 'live' ? '' : 'off'}`} key={a.slot} data-agent={a.slot} data-state={a.state}>
          <span className={`ic-circle ${a.state === 'live' ? 'accent' : ''}`}><Icon name="key" size={17} /></span>
          <div className="meta">
            <div className="title">{a.name || tr('槽位 {slot}', { slot: a.slot })}</div>
            <div className="sub"><span className="mono" title={a.address}>{short(a.address, 6)}</span>{a.state === 'live' && <> · {tr('有效期至')}{' '}{new Date(a.expiresMs).toLocaleDateString(locale())}</>}</div>
          </div>
          {a.state === 'live'
            ? <div className="row"><button className="ghost small" onClick={() => attempt(() => manage({ kind: 'revoke-agent', slot: a.slot }))} data-testid="agent-revoke">{tr('撤销')}</button></div>
            : <span className="badge test">{a.state === 'revoked' ? tr('已撤销') : tr('已过期')}</span>}
        </div>
      ))}
      {adding && list.data?.freeSlot != null && <NewAgent slot={list.data.freeSlot} address={address} chainDomain={net.chainDomain} onClose={() => setAdding(false)} onSubmit={manage} />}
    </Panel>
  );
}

function AccountRow({ address, name, kind, note, on, disabled, onPick, testid, data, children }: {
  address: string; name: string; kind: string; note?: string; on: boolean; disabled?: boolean; onPick: () => void; testid: string; data?: Record<string, string | number>; children?: ReactNode;
}) {
  return (
    <div className={`list-row ${on ? 'on' : ''}`} {...data}>
      <Avatar seed={address} size={38} label={name} />
      <div className="meta">
        <div className="title">{name}{' '}<span className="badge test">{kind}</span>{note && <>{' '}<span className="badge exp">{note}</span></>}</div>
        <div className="sub row" style={{ gap: 2 }}><span className="mono" title={address}>{short(address, 6)}</span><CopyButton text={address} /></div>
      </div>
      <div className="row">
        {children}
        {on ? <span className="status ok">{tr('当前')}</span> : <button className="small" disabled={disabled} onClick={onPick} data-testid={testid}>{tr('切换')}</button>}
      </div>
    </div>
  );
}

function SubName({ sub, onClose, onSubmit }: { sub?: HydoriaSub; onClose: () => void; onSubmit: (name: string) => Promise<void> }) {
  const id = useId();
  const [name, setName] = useState(sub?.name ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>();
  return (
    <Modal title={sub ? tr('修改子账户名称') : tr('新建子账户')} onClose={onClose} testid="sub-dialog">
      <label htmlFor={id} style={{ marginTop: 0 }}>{tr('名称')}</label>
      <input id={id} value={name} onChange={(e) => setName(e.target.value)} data-testid="sub-name" autoFocus />
      <p className="hint">{tr('最长 32 字节，约 10 个汉字。名称在链上公开，Gas 由主账户支付。')}</p>
      <ErrorText error={err} />
      <div className="row" style={{ marginTop: 16, justifyContent: 'flex-end' }}>
        <button className="ghost" onClick={onClose}>{tr('取消')}</button>
        <button className="primary" disabled={busy || !nameOk(name) || name.trim() === sub?.name} data-testid="sub-submit" onClick={async () => {
          setBusy(true);
          setErr(undefined);
          try { await onSubmit(name.trim()); onClose(); } catch (e) { setErr(e); setBusy(false); }
        }}>{tr('下一步')}</button>
      </div>
    </Modal>
  );
}

/** 代理私钥只在这个对话框里存在：不发给后台、不落盘，关闭后无法找回。 */
function NewAgent({ slot: freeSlot, address, chainDomain, onClose, onSubmit }: {
  slot: number; address: string; chainDomain: string; onClose: () => void; onSubmit: (op: object) => Promise<unknown>;
}) {
  const id = useId();
  const [slot] = useState(freeSlot);
  const [name, setName] = useState('');
  const [days, setDays] = useState(90);
  const [secret, setSecret] = useState<Uint8Array>();
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>();
  const signer = secret && secp256k1SignerV1(secret);
  const hex = secret && '0x' + Array.from(secret, (b) => b.toString(16).padStart(2, '0')).join('');

  async function submit() {
    setBusy(true);
    setErr(undefined);
    try {
      // 链上最长 180 天，留 1 小时余量避开本机与链上的时间差
      const expiresMs = BigInt(Date.now() + days * DAY - 3_600_000);
      const approval = { slot, name: name.trim(), key: signer!.key, expiresMs };
      const possession = await agentPossessionV1(signer!, chainDomain, address.toLowerCase(), approval);
      await onSubmit({ kind: 'approve-agent', slot, name: approval.name, key: signer!.key.key, expiresMs: expiresMs.toString(), possession });
      onClose();
    } catch (e) { setErr(e); setBusy(false); }
  }

  return (
    <Modal title={tr('新建代理')} onClose={onClose} testid="agent-dialog">
      {!signer ? (
        <>
          <p className="hint" style={{ margin: '0 0 14px' }}>{tr('代理是一把给程序用的密钥，能在 Spot 交易，也能在本账户的资金域之间移动部分资产，不能对外转账。用于 Perp 前，要先在交易 Portal 设置权限范围。')}</p>
          <label htmlFor={id + 'n'} style={{ marginTop: 0 }}>{tr('名称')}</label>
          <input id={id + 'n'} value={name} onChange={(e) => setName(e.target.value)} data-testid="agent-name" autoFocus />
          <p className="hint">{tr('最长 32 字节，约 10 个汉字。名称在链上公开。')}</p>
          <label htmlFor={id + 'd'}>{tr('有效期')}</label>
          <select id={id + 'd'} value={days} onChange={(e) => setDays(Number(e.target.value))} data-testid="agent-days">
            {[7, 30, 90, 180].map((d) => <option key={d} value={d}>{tr('{d} 天', { d })}</option>)}
          </select>
          <div className="row" style={{ marginTop: 16, justifyContent: 'flex-end' }}>
            <button className="ghost" onClick={onClose}>{tr('取消')}</button>
            <button className="primary" disabled={!nameOk(name)} onClick={() => setSecret(crypto.getRandomValues(new Uint8Array(32)))} data-testid="agent-generate">{tr('生成密钥')}</button>
          </div>
        </>
      ) : (
        <>
          <Callout kind="warn" title={tr('私钥只显示这一次')}>{tr('请现在存到运行程序的地方。钱包不保存它，备份里也没有。')}</Callout>
          <label>{tr('代理地址')}</label>
          <Address value={signer.address} />
          <label>{tr('代理私钥')}</label>
          <div className="row"><span className="mono" style={{ overflowWrap: 'anywhere', minWidth: 0, flex: 1 }} data-testid="agent-secret">{hex}</span><CopyButton text={hex!} testid="agent-copy" /></div>
          <label className="row" style={{ marginTop: 14 }}><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} data-testid="agent-saved" style={{ width: 'auto' }} />{tr('我已保存私钥')}</label>
          <ErrorText error={err} />
          <div className="row" style={{ marginTop: 16, justifyContent: 'flex-end' }}>
            <button className="ghost" onClick={onClose}>{tr('取消')}</button>
            <button className="primary" disabled={!saved || busy} onClick={submit} data-testid="agent-submit">{tr('下一步')}</button>
          </div>
        </>
      )}
    </Modal>
  );
}
