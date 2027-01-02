// Hydoria 账户管理：子账户、代理、多签各一个标签页，只放管理操作。只在完整钱包页面提供。
import { useId, useState } from 'react';
import { agentPossessionV1, secp256k1SignerV1 } from '@/vendor/hydoria-sdk/index.js';
import { call } from '@/lib/client';
import type { HydoriaNetwork, HydoriaTarget } from '@/lib/hydoria';
import { locale, tr } from '@/lib/i18n';
import { Address, ErrorText, useAsync, useLive } from '@/ui/components';
import { Icon } from '@/ui/icons';
import { Avatar, Callout, CopyButton, Modal, Skeleton, short, toast } from '@/ui/kit';
import { Panel, Requests, Setup, TextDialog, cosign, useRequests } from './HydoriaMultisig';
import { HydoriaAccountPicker, type HydoriaMultisig, type HydoriaSub } from './HydoriaView';

interface Agent { slot: number; name: string; address: string | null; approvedMs: number; expiresMs: number; state: 'live' | 'expired' | 'revoked' }

const DAY = 86_400_000;
const nameOk = (s: string) => !!s.trim() && new TextEncoder().encode(s.trim()).length <= 32;

type Section = 'subs' | 'agents' | 'multisig';
/** 去别的页面再回来时，停在上次的标签页。 */
let lastSection: Section = 'subs';

/** AI 助手请求新建代理时打开本页并填好表单。私钥仍由用户在这里生成和保存，AI 看不到。 */
export interface AgentDraft { account: number; sub?: number; name: string; days: number }

export function parseAgentDraft(hash: string): AgentDraft | undefined {
  if (!hash.startsWith('#haccounts?')) return undefined;
  const q = new URLSearchParams(hash.slice(11));
  const int = (k: string, max: number) => (/^\d{1,3}$/.test(q.get(k) ?? '') && Number(q.get(k)) <= max ? Number(q.get(k)) : undefined);
  const account = int('account', 19), days = int('days', 180), name = q.get('name') ?? '';
  return account === undefined || !days || !nameOk(name) ? undefined : { account, sub: int('sub', 31), name, days };
}

export function HydoriaAccounts({ account, main, address, label, sub, net, subs, multisigs, onPick, draft }: {
  account: number; main: { address: string; label: string }; address: string; label: string; sub?: HydoriaTarget; net: HydoriaNetwork;
  subs: { data?: HydoriaSub[]; error: unknown; reload: () => void };
  multisigs: { data?: HydoriaMultisig[]; error: unknown; reload: () => void };
  onPick: (target?: HydoriaTarget) => void;
  draft?: AgentDraft;
}) {
  const [section, setSection] = useState<Section>(draft ? 'agents' : lastSection);
  lastSection = section;
  const [prefill, setPrefill] = useState(draft);
  const [naming, setNaming] = useState<HydoriaSub | 'new'>();
  const [dialog, setDialog] = useState<'add' | 'import' | 'setup' | HydoriaMultisig>();
  const [err, setErr] = useState<unknown>();
  const requests = useRequests(net.id, multisigs.reload);
  useLive(subs.reload, 15000);
  useLive(multisigs.reload, 15000);
  const own = main.address.toLowerCase();
  const list = multisigs.data ?? [];
  const mainMultisig = list.find((m) => m.address === own);
  const hasSubs = !!subs.data?.length;
  /** 多签账户的操作会变成待签请求，发起后带用户去看 */
  const showRequests = (target?: HydoriaTarget) => { if (mainMultisig || typeof target === 'string') { requests.rows.reload(); setSection('multisig'); } };
  const pending = requests.rows.data?.length ?? 0;
  const pendingPanel = <Requests x={requests} onImport={() => setDialog('import')} />;
  const tabs: [Section, string][] = [['subs', tr('子账户')], ['agents', tr('代理##list')], ['multisig', tr('多签')]];
  const current = typeof dialog === 'object' ? dialog : undefined;

  const card = (m: HydoriaMultisig) => (
    <Panel key={m.address} data={{ 'data-ms': m.address }}
      title={<>{m.address === own ? tr('主账户') : m.label ?? tr('多签账户')}{' '}<span className="badge">{tr('{m}/{n} 多签', { m: m.threshold, n: m.members.length })}</span>{!m.member && <>{' '}<span className="badge exp">{tr('本钱包不是成员')}</span></>}</>}
      desc={<span className="row" style={{ gap: 2 }}><span className="mono" title={m.address}>{short(m.address, 6)}</span><CopyButton text={m.address} /></span>}
      actions={<>
        {!m.label && <button className="ghost small" onClick={() => cosign(net.id, 'forget', { address: m.address }).then(multisigs.reload, setErr)} data-testid="ms-forget">{tr('移除')}</button>}
        {m.member && <button className="small" onClick={() => setDialog(m)} data-testid="ms-setup">{tr('修改成员')}</button>}
      </>}>
      {m.members.map((x) => (
        <div className="list-row slim" key={x}><Avatar seed={x} size={24} /><span className="mono meta">{x}</span><CopyButton text={x} /></div>
      ))}
    </Panel>
  );
  return (
    <div data-testid="hydoria-accounts">
      <section className="list panel" data-testid="ha-main" style={{ marginBottom: 14 }}>
        <header>
          <Avatar seed={main.address} size={38} />
          <div className="meta">
            <h3>{main.label}{' '}{multisigs.data && <span className="badge">{mainMultisig ? tr('{m}/{n} 多签', { m: mainMultisig.threshold, n: mainMultisig.members.length }) : tr('单钥')}</span>}</h3>
            <div className="desc">{!multisigs.data ? (multisigs.error ? tr('无法核实账户状态') : tr('加载中…')) : mainMultisig ? tr('主账户，由多签成员共同控制。它的子账户和代理也由成员签名管理。') : tr('主账户，由你的一把钥匙控制，也用它管理下面的子账户和代理。')}</div>
          </div>
        </header>
      </section>
      <div className="tabs" role="tablist">
        {tabs.map(([k, text]) => (
          <button key={k} role="tab" aria-selected={section === k} className={section === k ? 'on' : ''} onClick={() => setSection(k)} data-testid={`ha-${k}`}>{text}{k === 'multisig' && pending > 0 && <span className="badge">{pending}</span>}</button>
        ))}
      </div>

      {section === 'subs' && (
        <Panel title={tr('子账户')} desc={tr('没有私钥，资金独立，由主账户签名。Gas 从子账户自己的 HYDO 扣，授权代理前先转入少量 HYDO。')}
          actions={<button className="small" disabled={!subs.data} onClick={() => setNaming('new')} data-testid="sub-new"><Icon name="plus" size={14} />{tr('新建子账户')}</button>}>
          <ErrorText error={subs.error} />
          {!subs.data ? !subs.error && <div className="panel-note"><Skeleton w="36%" /></div> : !hasSubs ? <div className="panel-note">{tr('还没有子账户')}</div> : subs.data.map((s) => (
            <div className="list-row" key={s.index} data-sub-row={s.index}>
              <Avatar seed={s.address} size={38} label={s.name} />
              <div className="meta">
                <div className="title">{s.name || tr('子账户 {index}', { index: s.index })}</div>
                <div className="sub row" style={{ gap: 2 }}><span className="mono" title={s.address}>{short(s.address, 6)}</span><CopyButton text={s.address} /></div>
              </div>
              <div className="row">
                <button className="ghost small" onClick={() => setNaming(s)} data-testid="sub-rename">{tr('改名')}</button>
                <button className="small" onClick={() => { onPick(s.index); setSection('agents'); }} data-testid="sub-agents">{tr('管理代理')}</button>
              </div>
            </div>
          ))}
        </Panel>
      )}

      {section === 'agents' && <>
        <HydoriaAccountPicker label={tr('所属账户')} subs={subs.data ?? []} multisigs={list} own={own} value={sub} onPick={onPick} />
        <Agents key={sub ?? 'main'} account={account} address={address} label={label} onManaged={showRequests} sub={sub} net={net} draft={prefill?.sub === sub ? prefill : undefined} onDraftDone={() => setPrefill(undefined)} />
      </>}

      {section === 'multisig' && (
        <div className="panels">
          {pending > 0 && pendingPanel}
          {multisigs.data && !mainMultisig && (
            <Panel title={<>{tr('主账户')}{' '}<span className="badge test">{main.label}</span></>} desc={tr('改为由多名成员共同控制，凑够签名才能操作。子账户和代理照常使用。')}
              actions={<button className="small" onClick={() => setDialog('setup')} data-testid="ms-setup">{tr('改为多签')}</button>} />
          )}
          {mainMultisig && card(mainMultisig)}
          <ErrorText error={err ?? multisigs.error} />
          <Panel title={tr('其他多签账户')} desc={tr('别人建好的多签，输入地址就能在这里管理。')} actions={<button className="small" onClick={() => setDialog('add')} data-testid="ms-add"><Icon name="plus" size={14} />{tr('添加已有多签')}</button>} />
          {list.filter((m) => m !== mainMultisig).map(card)}
          {!pending && pendingPanel}
        </div>
      )}

      {naming && <SubName sub={naming === 'new' ? undefined : naming} onClose={() => setNaming(undefined)}
        onSubmit={async (name) => { await call('hydoriaManage', { accountIndex: account, networkId: net.id, op: { kind: 'set-sub-account', index: naming === 'new' ? undefined : naming.index, name } }); showRequests(); }} />}
      {dialog === 'add' && <TextDialog title={tr('添加已有多签')} label={tr('多签账户地址')} onClose={() => setDialog(undefined)} onSubmit={async (v) => { await cosign(net.id, 'add', { address: v }); multisigs.reload(); setDialog(undefined); }} />}
      {/* 放在页面层：待签请求卡换位置时，对话框和已粘贴的文本不会丢 */}
      {dialog === 'import' && <TextDialog title={tr('导入待签请求')} label={tr('粘贴其他成员发来的文本')} area onClose={() => setDialog(undefined)} onSubmit={async (v) => { await requests.load(v); toast(tr('已导入，签名已核对')); setDialog(undefined); }} />}
      {(dialog === 'setup' || current) && <Setup account={account} networkId={net.id} own={own} current={current} onClose={() => setDialog(undefined)} onSubmit={async (threshold, members) => {
        await cosign(net.id, 'policy', { accountIndex: account, sub: current?.address, threshold, members });
        requests.rows.reload();
        setDialog(undefined);
        window.scrollTo({ top: 0 }); // 新请求显示在页面顶部
      }} />}
    </div>
  );
}

/** 换账户时整块重建，不会把上一个账户的代理显示在这个账户名下。 */
function Agents({ onManaged, account, address, label, sub, net, draft, onDraftDone }: { onManaged: (target?: HydoriaTarget) => void; account: number; address: string; label: string; sub?: HydoriaTarget; net: HydoriaNetwork; draft?: AgentDraft; onDraftDone: () => void }) {
  const [adding, setAdding] = useState(!!draft);
  const [err, setErr] = useState<unknown>();
  const list = useAsync<{ agents: Agent[]; freeSlot: number | null }>(() => call('hydoriaAgents', { accountIndex: account, sub, networkId: net.id }), [account, sub, net.id]);
  useLive(list.reload, 15000);
  const manage = async (op: object) => { await call('hydoriaManage', { accountIndex: account, networkId: net.id, sub, op }); onManaged(sub); };
  const attempt = async (f: () => Promise<unknown>) => {
    setErr(undefined);
    try { await f(); } catch (e) { setErr(e); }
  };
  const order = { live: 0, expired: 1, revoked: 2 };
  const agents = list.data && [...list.data.agents].sort((a, b) => order[a.state] - order[b.state] || a.slot - b.slot);
  const live = agents?.filter((a) => a.state === 'live') ?? [];
  return (
    <Panel title={<>{tr('代理##list')}{' '}<span className="badge test">{label}</span></>} desc={tr('给程序用的密钥，没有自己的资金，用的是这个账户的余额。可以在 Spot 交易，不能对外转账。')} actions={<>
      {live.length > 1 && <button className="ghost small" onClick={() => attempt(() => manage({ kind: 'revoke-all-agents' }))} data-testid="agent-revoke-all">{tr('撤销全部')}</button>}
      <button className="small" disabled={list.data?.freeSlot == null} onClick={() => setAdding(true)} data-testid="agent-new"><Icon name="plus" size={14} />{tr('新建代理')}</button>
    </>}>
      <ErrorText error={err ?? list.error} />
      {list.data?.freeSlot === null && <div className="panel-note warnc">{tr('代理槽位已用完。撤销的槽位 3 天后才能再用。')}</div>}
      {!agents ? !list.error && <div className="panel-note"><Skeleton w="36%" /></div> : !agents.length ? <div className="panel-note">{tr('还没有代理')}</div> : agents.map((a) => (
        <div className={`list-row ${a.state === 'live' ? '' : 'off'}`} key={a.slot} data-agent={a.slot} data-state={a.state}>
          <span className={`ic-circle ${a.state === 'live' ? 'accent' : ''}`}><Icon name="key" size={17} /></span>
          <div className="meta">
            <div className="title">{a.name || tr('槽位 {slot}', { slot: a.slot })}</div>
            <div className="sub">{a.address && <span className="mono" title={a.address}>{short(a.address, 6)}</span>}{a.state === 'live' && <> · {tr('有效期至')}{' '}{new Date(a.expiresMs).toLocaleDateString(locale())}</>}</div>
          </div>
          {a.state === 'live'
            ? <div className="row"><button className="ghost small" onClick={() => attempt(() => manage({ kind: 'revoke-agent', slot: a.slot }))} data-testid="agent-revoke">{tr('撤销')}</button></div>
            : <span className="badge test">{a.state === 'revoked' ? tr('已撤销') : tr('已过期')}</span>}
        </div>
      ))}
      {adding && list.data?.freeSlot != null && <NewAgent draft={draft} slot={list.data.freeSlot} address={address} chainDomain={net.chainDomain} onClose={() => { setAdding(false); onDraftDone(); }} onSubmit={manage} />}
    </Panel>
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
function NewAgent({ draft, slot: freeSlot, address, chainDomain, onClose, onSubmit }: {
  draft?: AgentDraft; slot: number; address: string; chainDomain: string; onClose: () => void; onSubmit: (op: object) => Promise<unknown>;
}) {
  const id = useId();
  const [slot] = useState(freeSlot);
  const [name, setName] = useState(draft?.name ?? '');
  const [days, setDays] = useState(draft?.days ?? 90);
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
            {[...new Set([7, 30, 90, 180, days])].sort((a, b) => a - b).map((d) => <option key={d} value={d}>{tr('{d} 天', { d })}</option>)}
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
