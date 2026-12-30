// Hydoria 账户管理：子账户（开立、改名、切换）与代理（新建、撤销）。只在完整钱包页面提供。
import { useId, useState } from 'react';
import { agentPossessionV1, secp256k1SignerV1 } from '@/vendor/hydoria-sdk/index.js';
import { call } from '@/lib/client';
import type { HydoriaNetwork, HydoriaTarget } from '@/lib/hydoria';
import { locale, tr } from '@/lib/i18n';
import { Address, ErrorText, useAsync, useLive } from '@/ui/components';
import { Icon } from '@/ui/icons';
import { Avatar, Callout, CopyButton, Empty, Modal, SkeletonRows, short } from '@/ui/kit';
import { HydoriaMultisigs } from './HydoriaMultisig';
import type { HydoriaMultisig, HydoriaSub } from './HydoriaView';

interface Agent { slot: number; name: string; address: string; approvedMs: number; expiresMs: number; state: 'live' | 'expired' | 'revoked' }

const DAY = 86_400_000;
const nameOk = (s: string) => !!s.trim() && new TextEncoder().encode(s.trim()).length <= 32;

export function HydoriaAccounts({ account, address, label, sub, net, subs, multisigs, onPick, onFund }: {
  account: number; address: string; label: string; sub?: HydoriaTarget; net: HydoriaNetwork;
  subs: { data?: HydoriaSub[]; error: unknown; reload: () => void };
  multisigs: { data?: HydoriaMultisig[]; error: unknown; reload: () => void };
  onPick: (target?: HydoriaTarget) => void;
  onFund: (to: string) => void;
}) {
  const [naming, setNaming] = useState<HydoriaSub | 'new'>();
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState<unknown>();
  const list = useAsync<{ agents: Agent[]; freeSlot: number | null }>(() => call('hydoriaAgents', { accountIndex: account, sub, networkId: net.id }), [account, sub, net.id]);
  useLive(list.reload, 15000);
  useLive(subs.reload, 15000);
  const manage = (op: object, target = sub) => call('hydoriaManage', { accountIndex: account, networkId: net.id, sub: target, op });
  const revoke = async (op: object) => {
    setErr(undefined);
    try { await manage(op); } catch (e) { setErr(e); }
  };
  const agents = list.data?.agents;
  const live = agents?.filter((a) => a.state === 'live') ?? [];

  return (
    <div data-testid="hydoria-accounts">
      <div className="section-title" style={{ marginTop: 0 }}>
        <h3>{tr('子账户')}</h3><span className="spacer" />
        <button className="small" disabled={!subs.data} onClick={() => setNaming('new')} data-testid="sub-new"><Icon name="plus" size={14} />{tr('新建子账户')}</button>
      </div>
      <p className="hint">{tr('子账户资金独立，由主账户签名。它的操作从自己的 Native HYDO 扣 Gas，开立后请先转入少量 HYDO。')}</p>
      <ErrorText error={subs.error} />
      {!subs.data ? !subs.error && <SkeletonRows n={1} /> : subs.data.length === 0 ? <Empty icon="user" title={tr('还没有子账户')} /> : (
        <div className="list" data-testid="sub-list">
          {subs.data.map((s) => (
            <div className="list-row" key={s.index} data-sub-row={s.index}>
              <Avatar seed={s.address} size={36} label={s.name} />
              <div className="meta">
                <div className="title">{s.name || tr('子账户 {index}', { index: s.index })}{s.index === sub && <>{' '}<span className="badge">{tr('当前')}</span></>}</div>
                <div className="sub mono" title={s.address}>{short(s.address, 6)}</div>
              </div>
              <div className="row">
                <button className="ghost small" onClick={() => onFund(s.address)} data-testid="sub-fund">{tr('转入 HYDO')}</button>
                <button className="ghost small" onClick={() => setNaming(s)} data-testid="sub-rename">{tr('改名')}</button>
                <button className="small" disabled={s.index === sub} onClick={() => onPick(s.index)} data-testid="sub-switch">{tr('切换')}</button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="section-title">
        <h3>{tr('{label} 的代理', { label })}</h3><span className="spacer" />
        {live.length > 1 && <button className="ghost small" onClick={() => revoke({ kind: 'revoke-all-agents' })} data-testid="agent-revoke-all">{tr('撤销全部')}</button>}
        {typeof sub !== 'string' && <button className="small" disabled={list.data?.freeSlot == null} onClick={() => setAdding(true)} data-testid="agent-new"><Icon name="plus" size={14} />{tr('新建代理')}</button>}
      </div>
      <p className="hint">{tr('代理是一把给程序用的密钥，能在 Spot 交易，也能在本账户的资金域之间移动部分资产，不能对外转账。用于 Perp 前，要先在交易 Portal 设置权限范围。')}</p>
      {list.data && list.data.freeSlot === null && <Callout kind="warn">{tr('代理槽位已用完。撤销的槽位 3 天后才能再用。')}</Callout>}
      <ErrorText error={err ?? list.error} />
      {!agents ? !list.error && <SkeletonRows n={1} /> : agents.length === 0 ? <Empty icon="key" title={tr('还没有代理')} /> : (
        <div className="list" data-testid="agent-list">
          {agents.map((a) => (
            <div className="list-row" key={a.slot} data-agent={a.slot} data-state={a.state}>
              <div className="meta">
                <div className="title">{a.name || tr('槽位 {slot}', { slot: a.slot })}{' '}
                  <span className={`badge ${a.state === 'live' ? 'ok' : 'test'}`}>{a.state === 'live' ? tr('有效') : a.state === 'revoked' ? tr('已撤销') : tr('已过期')}</span>
                </div>
                <div className="sub"><span className="mono" title={a.address}>{short(a.address, 6)}</span>{a.state === 'live' && <> · {tr('有效期至')}{' '}{new Date(a.expiresMs).toLocaleString(locale())}</>}</div>
              </div>
              {a.state === 'live' && <button className="ghost small" onClick={() => revoke({ kind: 'revoke-agent', slot: a.slot })} data-testid="agent-revoke">{tr('撤销')}</button>}
            </div>
          ))}
        </div>
      )}

      <HydoriaMultisigs account={account} address={address} sub={sub} net={net} list={multisigs} hasSubs={!!subs.data?.length} onPick={onPick} />

      {naming && <SubName sub={naming === 'new' ? undefined : naming} onClose={() => setNaming(undefined)}
        onSubmit={async (name) => { await call('hydoriaManage', { accountIndex: account, networkId: net.id, op: { kind: 'set-sub-account', index: naming === 'new' ? undefined : naming.index, name } }); }} />}
      {adding && list.data?.freeSlot != null && <NewAgent slot={list.data.freeSlot} address={address} chainDomain={net.chainDomain} onClose={() => setAdding(false)} onSubmit={manage} />}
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
