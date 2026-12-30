// Hydoria 公链：资产（四个资金域）、转账与跨域移动、记录、开发者（网络配置、链身份、接入说明）。
import { useEffect, useRef, useState } from 'react';
import { gatewayAccess } from '@/lib/gateway-access';
import { Send, ExecutionRow } from './views';
import type { WalletState } from './App';
import { isEvmAddress } from '@/lib/address-safety';
import { call } from '@/lib/client';
import { DOMAIN_LABEL, DOMAIN_SHORT, HYDO_DECIMALS, isCoreReturn, sumDomains, type HydoriaDomain, type HydoriaNetwork } from '@/lib/hydoria';
import { NATIVE_REJECT_TEXT } from '@/lib/hydoria-text';
import { decodeSignedEip1559 } from '@/lib/signed-evm';
import type { Execution, HydoriaAction } from '@/lib/types';
import { formatBalance as fmt, formatUnits } from '@/lib/units';
import { Address, ErrorText, describeError, useAsync, useLive } from '@/ui/components';
import { Icon } from '@/ui/icons';
import { CopyButton, Callout, Skeleton, TokenIcon, short, toast } from '@/ui/kit';
import { locale, tr, lazyTr, trKey } from '@/lib/i18n';

export interface HydoriaNetworksData {
  networks: HydoriaNetwork[];
  selected: string | null;
}

/** 只有不能直接操作的账户才需要说明；普通单钥账户不提示。 */
const modes = lazyTr({
  frozen: trKey('账户已冻结'), sub: trKey('子账户，需主账户签名'),
  multisig: trKey('多签账户，需联合签名'), unknown: trKey('无法核实账户状态'),
});

interface Overview {
  maxGas?: string;
  mode: 'single' | keyof typeof modes;
  network: HydoriaNetwork;
  address: string;
  height: number;
  timeMs: number;
  balances: Record<'native' | 'spot' | 'perp' | 'evm', string | null>;
  errors: Record<string, string>;
}

const STATE_TEXT: Record<HydoriaAction['state'], string> = lazyTr({
  pending: trKey('已提交，等待网关接收'),
  accepted: trKey('网关已接收'),
  certified: trKey('验证者已认证'),
  ordered: trKey('已排序，等待执行'),
  executed: trKey('已执行'),
  expired: trKey('已过期（未执行，资产未变化）'),
  refused: trKey('被网关拒绝'),
});

/** 保留比特币索引服务原有的主机权限格式。 */
export function originsOf(...urls: (string | undefined)[]): string[] {
  const out = new Set<string>();
  for (const u of urls) {
    if (!u) continue;
    try {
      const x = new URL(u);
      out.add(`${x.protocol}//${x.hostname}/*`);
    } catch {
      /* 地址格式错误由后台报告 */
    }
  }
  return [...out];
}

function GatewayAccess({ url, retry }: { url: string; retry: () => void }) {
  const { data, error } = useAsync(() => gatewayAccess(url), [url]);
  const [err, setErr] = useState<unknown>();
  const [pending, setPending] = useState(false);
  const grantButton = useRef<HTMLButtonElement>(null);
  if (!data) return <ErrorText error={error} />;
  const { origin, address, origins, needsGrant } = data;
  async function grant() {
    setPending(true);
    try {
      // Keep request in the original click handler, before the first await.
      const granted = await chrome.permissions.request({ origins });
      if (!grantButton.current) return; // 地址已编辑或已离开页面
      if (granted) retry();
      else setErr(new Error(tr('未授权，钱包无法连接网关')));
    } catch (e) {
      setErr(e);
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="card hint-card" data-testid={needsGrant ? 'hydoria-grant' : 'hydoria-down'}>
      <div style={{ overflowWrap: 'anywhere' }}>
        <strong>{needsGrant ? tr('授权钱包访问网关') : tr('服务未响应')}</strong>
        <div className="muted small">{needsGrant ? tr('需要授权访问') + ' ' + origin : address}</div>
        {err ? <p className="err small">{describeError(err)}</p> : null}
      </div>
      {needsGrant
        ? <button ref={grantButton} className="primary" disabled={pending} data-testid="hydoria-grant-btn" onClick={grant}>{tr('授权访问')}</button>
        : <button className="small" data-testid="hydoria-retry" onClick={retry}>{tr('重试')}</button>}
    </div>
  );
}

interface AssetBalances {
  symbol: string;
  decimals: number;
  total: string;
  /** 只列这种资产支持的资金域；没读到的（null）按 0 处理。未连接网络时整体为 undefined */
  balances?: Partial<Record<HydoriaDomain, string | null>>;
}

/** 一种资产一行：右侧是合计，下方只列有余额的资金域。 */
function AssetRow({ asset }: { asset: AssetBalances }) {
  const domains = (Object.entries(asset.balances ?? {}) as [HydoriaDomain, string | null][]).filter(([, v]) => v === null || BigInt(v) !== 0n);
  return (
    <div className="list-row" data-asset={asset.symbol}>
      <TokenIcon symbol={asset.symbol} />
      <div className="meta">
        <div className="asset-line">
          <div className="title">{asset.symbol}</div>
          <div className="title" data-testid={`hydoria-total-${asset.symbol}`}>{asset.total}</div>
        </div>
        {domains.length > 0 && <div className="sub domain-note">
          {domains.map(([d, v]) => (
            <span key={d} data-domain={d}>{DOMAIN_SHORT[d]}{' '}
              <b data-testid={`hydoria-bal-${d}`}>{fmt(v, asset.decimals)}</b>
            </span>
          ))}
        </div>}
      </div>
    </div>
  );
}

export function HydoriaAssets({ address, account, net, onNav, onConfigure }: { onConfigure: () => void; address: string; account: number; net?: HydoriaNetwork; onNav: (t: string, preset?: Partial<SendPreset>) => void }) {
  const ov = useAsync<Overview | undefined>(() => net ? call('hydoriaOverview', { accountIndex: account, networkId: net.id }) : Promise.resolve(undefined), [account, net?.id]);
  useLive(ov.reload, 15000);
  // 网关目前只能按资产 ID 查余额，网络配置里只有 HYDO 的 ID；有了其他资产的 ID 后在这里加行即可。
  const overview = ov.error ? undefined : ov.data;
  const partial = overview && Object.keys(overview.errors).length > 0;
  const balances: AssetBalances['balances'] = overview && { ...overview.balances };
  if (balances && !net?.evmRpc) delete balances.evm;
  const hydo: AssetBalances = {
    symbol: 'HYDO', decimals: HYDO_DECIMALS, balances,
    total: balances && Object.values(balances).some(v => v !== null) ? fmt(sumDomains(balances)) : '—',
  };
  const unreachable = String((ov.error as Error)?.message ?? '').startsWith('HYDORIA_UNREACHABLE');
  return (
    <>
      <section className="hero hyd">
        <div className="hero-top">
          <span className="token-ic" style={{ width: 30, height: 30, background: 'rgba(255,255,255,.18)', fontSize: 11 }}>H</span>
          <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 620 }}>{net ? (/^Hydoria\b/i.test(net.name) ? net.name : 'Hydoria · ' + net.name) : 'Hydoria'}</div><div className="label">{!net ? tr('未连接网络') : net.kind === 'mainnet' ? tr('主网') : net.kind === 'local' ? tr('本地链') : tr('测试网，无真实价值')}{overview ? tr(' · 区块 {height}', { height: overview.height }) : ''}</div></div>
          {net ? <button className="icon-btn on-dark" onClick={ov.reload} title={tr('刷新')}><Icon name="refresh" size={17} className={ov.loading ? 'spin' : ''} /></button>
            : <button className="small hyd-add" data-testid="hydoria-configure" onClick={onConfigure}>{tr('添加 Hydoria 网络')}</button>}
        </div>
        <div className="hero-body">
          <div className="label">{partial || (overview && !net?.evmRpc) ? tr('已查询余额') : tr('总余额')}</div>
          {partial && <div role="status" data-testid="partial-balance">{tr('部分余额暂不可用')}{' '}
            <button className="small" disabled={ov.loading} onClick={ov.reload}>{tr('重试')}</button>
          </div>}
          <div className="amount" data-testid="hydoria-total">{overview ? <>{hydo.total}{' '}<span className="sym">HYDO</span></> : ov.loading ? <Skeleton w={160} h={34} style={{ opacity: .35 }} /> : '—'}</div>
          <button className="addr-chip" data-testid="hydoria-address" title={address} onClick={async () => { try { await navigator.clipboard.writeText(address); toast(tr('地址已复制')); } catch { toast(tr('复制失败，请手动复制')); } }}><span style={{ display: 'none' }}>{address}</span>{short(address, 6)} <Icon name="copy" size={13} /></button>
        </div>
        {overview && overview.mode !== 'single' && <div data-testid="hydoria-mode">{modes[overview.mode]}</div>}
        <div className="quick-actions" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
          <button className="qa" disabled={!!net && overview?.mode !== 'single'} onClick={() => onNav('hsend', { op: 'transfer' })} data-testid="hydoria-go-transfer"><Icon name="send" />{tr('发送')}</button>
          <button className="qa" onClick={() => onNav('hreceive')} data-testid="hydoria-receive"><Icon name="receive" />{tr('收款')}</button>
          <button className="qa" disabled={!!net && overview?.mode !== 'single'} onClick={() => onNav('hsend', { op: 'move' })} data-testid="hydoria-move"><Icon name="swap" />{tr('划转')}</button>
        </div>
      </section>
      {ov.error && !unreachable ? <Callout kind="bad" title={tr('读取失败')} action={<button className="small" onClick={ov.reload}>{tr('重试')}</button>}><span role="alert">{describeError(ov.error)}</span></Callout> : null}
      {net && unreachable && <GatewayAccess key={net.gateway} url={net.gateway} retry={ov.reload} />}
      {(!net || overview) && (
        <>
          <div className="section-title"><h3>{tr('资产')}</h3></div>
          <div className="list" data-testid="hydoria-balances">
            <AssetRow asset={hydo} />
          </div>
        </>
      )}
    </>
  );
}

export interface SendPreset {
  op: 'transfer' | 'move';
  domain: 'spot' | 'perp' | 'evm';
}

export interface HydoriaDraft extends SendPreset {
  account: number;
  address: string;
  from: 'native' | 'spot' | 'perp' | 'evm';
  to: string;
  amount: string;
}

export function HydoriaSend({ account, address, net, preset, onDraft, state, onNav }: {
  state: WalletState; onNav: (tab: string) => void;
  account: number; address: string; net?: HydoriaNetwork; preset?: Partial<HydoriaDraft>;
  onDraft: (draft: HydoriaDraft | undefined) => void;
}) {
  const [from, setFrom] = useState<HydoriaDraft['from']>(preset?.from ?? 'native');
  const [op, setOp] = useState<SendPreset['op']>(preset?.op ?? 'transfer');
  const source = from;
  const evmSend = op === 'transfer' && from === 'evm';
  const [domain, setDomain] = useState<SendPreset['domain']>(preset?.domain ?? 'spot');
  const [to, setTo] = useState(preset?.to ?? '');
  const [amount, setAmount] = useState(preset?.amount ?? '');
  useEffect(() => {
    if (!net) onDraft(to || amount || op === 'move' ? { account, address, from, op, domain, to, amount } : undefined);
  }, [net, account, address, from, op, domain, to, amount, onDraft]);
  const missingRpc = source === 'evm' && !!net && !net.evmRpc;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>();
  const [msg, setMsg] = useState('');
  function resetFields() {
    setAmount('');
    setTo('');
    setErr(undefined);
    setMsg('');
  }
  const ov = useAsync<Overview | undefined>(() => net ? call('hydoriaOverview', { accountIndex: account, networkId: net.id }) : Promise.resolve(undefined), [account, net?.id]);
  useLive(ov.reload, 15000);
  const info = ov.error ? undefined : ov.data;
  const label = (d: HydoriaDomain) => DOMAIN_SHORT[d] + (info ? ' · ' + fmt(info.balances[d]) + ' HYDO' : '');
  const needsAddress = op === 'transfer' || (source === 'native' && domain === 'evm' && !!to);
  const invalidAddress = needsAddress && !isEvmAddress(to);
  const sources: HydoriaDomain[] = op === 'transfer' ? ['native', 'evm'] : ['native', 'spot', 'perp', 'evm'];
  return (
    <div className="card form-card hyd-form">
      <div className="hyd-tabs">
        {(['transfer', 'move'] as const).map(kind => (
          <label key={kind}>
            <input type="radio" name="hyd-op" checked={op === kind} disabled={busy} data-testid={'hydoria-op-' + kind}
              onChange={() => { setOp(kind); setFrom('native'); setDomain('spot'); resetFields(); }} />
            {kind === 'transfer' ? tr('转账') : tr('划转')}
          </label>
        ))}
      </div>
      <ErrorText error={ov.error} />
      {info && info.mode !== 'single' && <p role="alert">{modes[info.mode]}</p>}
      <label htmlFor="hyd-from">{tr('资金来源')}</label>
      <select id="hyd-from" data-testid="hydoria-from" value={from} disabled={busy} onChange={e => {
        setFrom(e.target.value as HydoriaDomain); setDomain('spot'); resetFields();
      }}>
        {sources.map(d => <option key={d} value={d} disabled={d === 'evm' && (op === 'transfer' ? !net?.evmNetworkId || !net.evmRpc : !!net && !net.evmRpc)}>
          {label(d)}{d === 'evm' && !net?.evmRpc ? ' · ' + tr('未配置 EVM RPC') : ''}
        </option>)}
      </select>
      {evmSend && net ? <Send key={net.evmNetworkId} account={account} state={state} hydoria={net} onBusy={setBusy}
        blocked={info?.mode !== 'single' || !net.evmNetworkId || !net.evmRpc} onNav={onNav} /> : <>
      {op === 'move' && <>
        <label htmlFor="hyd-to-domain">{tr('资金去向')}</label>
        <select id="hyd-to-domain" data-testid="hydoria-domain" value={from === 'native' ? domain : 'native'}
          disabled={busy || from !== 'native'} onChange={e => { setDomain(e.target.value as SendPreset['domain']); resetFields(); }}>
          {from === 'native' ? (['spot', 'perp', 'evm'] as const).map(d => <option key={d} value={d}>{label(d)}</option>)
            : <option value="native">{label('native')}</option>}
        </select>
      </>}
      {(op === 'transfer' || (from === 'native' && domain === 'evm')) && <>
        <label htmlFor="hyd-recipient">{op === 'transfer' ? tr('收款地址') : tr('EVM 收款地址（留空为本账户自己的 EVM 地址）')}</label>
        <input id="hyd-recipient" value={to} disabled={busy} autoComplete="off" spellCheck={false} className="mono-input"
          onChange={e => { setTo(e.target.value.trim()); setErr(undefined); setMsg(''); }}
          placeholder={op === 'transfer' ? '0x…' : tr('留空 = 自己')} data-testid="hydoria-to" />
        {to && invalidAddress && <div className="field-note bad">{tr('地址应为 0x 开头的 40 位十六进制')}</div>}
      </>}
      <label htmlFor="hyd-amount">{tr('金额')}</label>
      <div className="input-wrap">
        <input id="hyd-amount" className="amount-input" inputMode="decimal" disabled={busy} value={amount}
          onChange={e => { setAmount(e.target.value.trim()); setErr(undefined); setMsg(''); }} placeholder="0.0" data-testid="hydoria-amount" />
        <span className="addon muted">HYDO</span>
        {source !== 'evm' && info?.balances[source] && (source !== 'native' || info.maxGas) && <button className="small" disabled={busy} onClick={() => {
          const available = BigInt(info.balances[source]!) - (source === 'native' ? BigInt(info.maxGas!) : 0n);
          setAmount(formatUnits(available > 0n ? available : 0n, HYDO_DECIMALS));
          setErr(undefined); setMsg('');
        }}>{tr('全部')}</button>}
      </div>
      <p className="muted small">{missingRpc ? tr('未配置 EVM RPC') : !net ? tr('可先填写金额和地址，连接网络后才能确认交易。') : source === 'evm' ? tr('需支付 EVM gas，请在 EVM 网络查看交易记录。') : tr('提交到 {gateway}。', { gateway: net.gateway })}</p>
      {source === 'native' && info && <p className="small" data-testid="native-gas">{info.maxGas ? tr('最高手续费') + ' · ' + formatUnits(BigInt(info.maxGas), 18) + ' HYDO' : tr('Native Gas 策略不可用、已变化或超出钱包上限，请刷新后重试')}</p>}
      <div className="row">
        <button className="primary large block" disabled={!net || missingRpc || busy || !!ov.error || info?.mode !== 'single' || (source === 'native' && !info.maxGas) || !amount || invalidAddress} data-testid="hydoria-submit" onClick={async () => {
          if (!net || missingRpc) return;
          setBusy(true);
          setErr(undefined);
          setMsg('');
          try {
            await call('hydoriaPropose', { accountIndex: account, networkId: net.id, op, fromDomain: source, domain: op === 'move' && source === 'native' ? domain : undefined, to: op === 'transfer' || (source === 'native' && domain === 'evm') ? to || undefined : undefined, amount });
            setMsg(tr('已打开确认窗口，请核对后批准。'));
          } catch (e) {
            setErr(e);
          } finally {
            setBusy(false);
          }
        }}>{busy ? tr('正在准备…') : op === 'transfer' ? tr('核对转账') : tr('核对划转')}</button>
      </div>
      {msg && <p className="okc small" data-testid="hydoria-msg">{msg}</p>}
      <ErrorText error={err} />
      </>}
    </div>
  );
}

export function HydoriaHistory({ net, address, state }: { state: WalletState; address: string; net?: HydoriaNetwork }) {
  const h = useAsync<HydoriaAction[]>(async () => (await call<HydoriaAction[]>('hydoriaHistory', { networkId: net?.id })).filter(a => (!net || a.networkId === net.id) && a.account.toLowerCase() === address.toLowerCase()), [net?.id, address]);
  useLive(h.reload);
  const [filter, setFilter] = useState('all');
  const [open, setOpen] = useState<string>();
  const evm = useAsync<Execution[]>(async () => {
    if (!net?.evmNetworkId) return [];
    return (await call<Execution[]>('history')).filter(e => (e.chain ?? 'evm') === 'evm' &&
      e.networkId === net.evmNetworkId && e.from.toLowerCase() === address.toLowerCase());
  }, [net?.evmNetworkId, address]);
  useLive(evm.reload);
  const nativeRows = (h.data ?? []).filter(a => filter === 'all' ||
    (filter === 'transfer' && a.operation?.kind === 'ledger-transfer') ||
    (filter === 'move' && (a.operation?.kind === 'return' || a.operation?.kind === 'domain-move')));
  const evmRows = (evm.data ?? []).flatMap(e => {
    const tx = decodeSignedEip1559(e.raw);
    const move = tx && e.requestedBy.kind === 'wallet-ui' && isCoreReturn(e.from, tx);
    if (filter !== 'all' && filter !== (move ? 'move' : 'evm')) return [];
    return [{ e, createdAt: e.createdAt, title: move ? 'EVM → Native' : undefined }];
  });
  const rows = [...nativeRows, ...evmRows].sort((a, b) => b.createdAt - a.createdAt);
  return (<>
    <div className="card">
      <div className="hyd-history-head">
        <h3>{tr('记录')}</h3>
        <select aria-label={tr('交易类型')} data-testid="hydoria-filter" value={filter} onChange={e => setFilter(e.target.value)}>
          <option value="all">{tr('全部记录')}</option>
          <option value="transfer">{tr('Native 转账')}</option>
          <option value="move">{tr('划转')}</option>
          {net?.evmNetworkId && <option value="evm">EVM</option>}
        </select>
      </div>
      <ErrorText error={h.error ?? evm.error} />
      {h.data && evm.data && !rows.length && <p className="muted">{tr('还没有记录。')}</p>}
      {rows.length > 0 && (
        <table data-testid="hydoria-history"><tbody>
          {rows.map(a => 'e' in a ? (
            <tr key={a.e.planId}><td colSpan={3}>
              <ExecutionRow e={a.e} state={state} title={a.title} reload={evm.reload} open={open} setOpen={setOpen} />
            </td></tr>
          ) : (
            <tr key={a.actionId} data-state={a.state}>
              <td className="small">{new Date(a.createdAt).toLocaleString(locale())}</td>
              <td className="small">{!net && <div>{a.networkId}</div>}{a.summary}</td>
              <td className="small">
                <span className={a.state === 'executed' && !a.rejected ? 'okc' : a.state === 'refused' || a.state === 'expired' || a.rejected ? 'err' : 'warnc'} data-testid="hydoria-state">
                  {a.state === 'executed' && a.rejected ? tr('执行时被拒绝：{0}，可能已扣除 Gas', { 0: NATIVE_REJECT_TEXT[a.rejected] ?? tr('代码 {rejected}', { rejected: a.rejected }) }) : STATE_TEXT[a.state]}
                </span>
                {a.height ? <span className="muted">{' '}{tr('· 高度 {height}', { height: a.height })}</span> : null}
                {a.error && <div className="muted">{a.error}</div>}
                <div className="mono muted" title={tr('请求 ID（可在网关 /v3/actions/{id} 查询）')}>{a.actionId.slice(0, 18)}…<CopyButton text={a.actionId} label={tr('复制请求 ID')} className="small" /></div>
              </td>
            </tr>
          ))}
        </tbody></table>
      )}
    </div>
  </>);
}

const LOCAL_TEMPLATE = {
  name: tr('本地 Hydoria'),
  kind: 'local',
  gateway: 'http://127.0.0.1:49179',
  evmRpc: 'http://127.0.0.1:49180',
  evmChainId: 0,
  chainDomain: '',
  protocolDomain: '',
  nativeAsset: '',
};

/** 添加网络：粘贴官方发布的网络配置（钱包格式或 Portal 格式），或填写网关后“从网关读取”。 */
export function HydoriaAddNetwork({ onAdded }: { onAdded: (n: HydoriaNetwork) => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>();
  const [probe, setProbe] = useState<string>();
  const [failure, setFailure] = useState<{ url: string; retry: () => void }>();
  function edit(value: string) {
    setText(value);
    setFailure(undefined);
    setErr(undefined);
    setProbe(undefined);
  }
  const parsed = (() => {
    try {
      return JSON.parse(text) as Record<string, any>;
    } catch {
      return null;
    }
  })();
  const gatewayOf = (o: Record<string, any> | null) => o?.gateway ?? (Array.isArray(o?.chain?.gateways) ? o!.chain.gateways.find((g: string) => /^https?:/.test(g)) : undefined);
  const rpcOf = (o: Record<string, any> | null) => o?.evmRpc ?? o?.chain?.evm?.rpc;
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setErr(undefined);
    setFailure(undefined);
    try {
      await fn();
    } catch (e) {
      const code = String((e as Error)?.message).split(':')[0];
      const url = code === 'HYDORIA_UNREACHABLE' ? gatewayOf(parsed)
        : code === 'RPC_NETWORK' || code === 'RPC_TIMEOUT' ? rpcOf(parsed) : undefined;
      if (url) setFailure({ url, retry: () => run(fn) });
      else setErr(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="card" data-testid="hydoria-add">
      <h3>{tr('添加 Hydoria 网络')}</h3>
      <p className="small muted">{tr('粘贴官方网络配置 JSON。只用官方渠道的值。')}</p>
      <textarea rows={10} className="mono small" disabled={busy} value={text} onChange={(e) => edit(e.target.value)} placeholder={JSON.stringify(LOCAL_TEMPLATE, null, 2)} data-testid="hydoria-config" />
      <div className="row wrap">
        <button className="small" disabled={busy} onClick={() => edit(JSON.stringify(LOCAL_TEMPLATE, null, 2))}>{tr('填入本地链模板')}</button>
        <button className="small" disabled={busy || !gatewayOf(parsed)} data-testid="hydoria-probe" onClick={() => run(async () => {
          const r = await call<{ chainDomain: string; protocolDomain: string; evmChainId: number; height: number }>('hydoriaProbe', { gateway: gatewayOf(parsed) });
          setProbe(tr('网关当前报告：chainDomain {chainDomain}，protocolDomain {protocolDomain}，EVM 链 ID {evmChainId}，高度 {height}。', { chainDomain: r.chainDomain, protocolDomain: r.protocolDomain, evmChainId: r.evmChainId, height: r.height }));
          const next = { ...(parsed ?? {}) };
          if (!next.chain) {
            next.chainDomain ||= r.chainDomain;
            next.protocolDomain ||= r.protocolDomain;
            if (!next.evmChainId) next.evmChainId = r.evmChainId;
          }
          setText(JSON.stringify(next, null, 2));
        })}>{tr('从网关读取链身份')}</button>
      </div>
      {probe && <p className="warnc small" data-testid="hydoria-probe-result">{tr('{probe} 仅供核对；nativeAsset 须从官方配置填写。', { probe })}</p>}
      {failure && <GatewayAccess key={failure.url} url={failure.url} retry={failure.retry} />}
      <div className="row">
        <button className="primary" disabled={busy || !parsed} data-testid="hydoria-save" onClick={() => run(async () => {
          const n = await call<HydoriaNetwork>('hydoriaAddNetwork', { config: parsed });
          setText('');
          setProbe(undefined);
          onAdded(n);
        })}>{busy ? tr('正在连接并核对…') : tr('连接、核对并添加')}</button>
      </div>
      {parsed === null && text.trim() && <p className="err small">{tr('不是有效的 JSON')}</p>}
      <ErrorText error={err} />
    </div>
  );
}

export function HydoriaDev({ data, onChanged, onAdded }: { data: HydoriaNetworksData; onChanged: () => void; onAdded: (n: HydoriaNetwork) => void }) {
  const [err, setErr] = useState<unknown>();
  const [copied, setCopied] = useState('');
  return (
    <>
      {data.networks.length > 1 && <div className="card form-card">
        <label htmlFor="hyd-network">{tr('当前网络')}</label>
        <select id="hyd-network" value={data.selected ?? ''} onChange={e => {
          setErr(undefined);
          call('hydoriaSelect', { id: e.target.value }).then(onChanged, setErr);
        }}>
          {data.networks.map(n => <option key={n.id} value={n.id}>{n.name} · {n.evmChainId}</option>)}
        </select>
      </div>}
      {data.networks.filter(n => n.id === data.selected || data.networks.length === 1).map((n) => {
        const exportJson = JSON.stringify({ name: n.name, kind: n.kind, gateway: n.gateway, evmRpc: n.evmRpc, evmExplorer: n.evmExplorer, evmChainId: n.evmChainId, chainDomain: n.chainDomain, protocolDomain: n.protocolDomain, nativeAsset: n.nativeAsset }, null, 2);
        return (
          <div className="card" key={n.id} data-testid="hydoria-network">
            <h3>{n.name} {n.id === data.selected && <span className="badge">{tr('当前')}</span>} <span className="badge test">{n.kind === 'mainnet' ? tr('主网') : n.kind === 'local' ? tr('本地链') : tr('测试网')}</span></h3>
            <dl className="details small">
              <dt>{tr('网关')}</dt><dd className="mono">{n.gateway}</dd>
              <dt>EVM RPC</dt><dd className="mono">{n.evmRpc ?? tr('未配置')}{n.evmNetworkId && <span className="muted">{tr('（已加为 EVM 网络 {evmNetworkId}）', { evmNetworkId: n.evmNetworkId })}</span>}</dd>
              <dt>{tr('EVM 链 ID')}</dt><dd className="mono">{n.evmChainId}</dd>
              <dt>chainDomain</dt><dd className="mono" data-testid="pin-chainDomain">{n.chainDomain}</dd>
              <dt>protocolDomain</dt><dd className="mono">{n.protocolDomain}</dd>
              <dt>nativeAsset</dt><dd className="mono">{n.nativeAsset}</dd>
            </dl>
            <div className="row wrap">
              <button onClick={() => navigator.clipboard.writeText(exportJson).then(() => setCopied(n.id))}>{copied === n.id ? tr('已复制') : tr('复制配置 JSON')}</button>
              <button className="danger" onClick={() => confirm(tr('删除网络“{name}”？已提交的记录保留。', { name: n.name })) && call('hydoriaRemoveNetwork', { id: n.id }).then(onChanged, setErr)}>{tr('删除')}</button>
            </div>
          </div>
        );
      })}
      <ErrorText error={err} />
      <HydoriaAddNetwork onAdded={(n) => { onChanged(); onAdded(n); }} />
      <details className="card small">
        <summary><b>{tr('开发者接入')}</b></summary>
        <ul>
          <li><b>{tr('EVM 域')}</b>{tr('：添加网络时自动加入“')}{tr('<名称>')}{' '}{tr('EVM”网络。DApp 用标准 EIP-1193（')}<span className="mono">window.ethereum</span>{tr('，')}<span className="mono">eth_requestAccounts</span>{tr('、')}<span className="mono">eth_sendTransaction</span>{tr('、')}<span className="mono">eth_signTypedData_v4</span>{tr('）即可，确认窗口与其他 EVM 链一致。只支持 EIP-1559（type 2）交易。')}</li>
          <li><b>{tr('Native 账本')}</b>{tr('：钱包对 Hydoria Action（EIP-712，域')}{' '}<span className="mono">{'{name:"Hydoria", version:"1", chainId, salt: chainDomain}'}</span>{tr('）签名，组装成 NUP7 帧提交到')}{' '}<span className="mono">/v3/lanes/native/actions</span>{tr('，状态从')}{' '}<span className="mono">/v3/actions/{'{id}'}</span>{' '}{tr('跟踪。支持 HYDO 转账及 Native 与 Spot、Perp、EVM 之间的双向划转。')}</li>
          <li>{tr('编码全部来自官方 TypeScript SDK（随钱包内置，版本见')}{' '}<span className="mono">vendor/hydoria-sdk/README.md</span>{tr('）；钱包用自己的 EIP-712 实现复算摘要，并在确认窗口独立解码意图。')}</li>
          <li>{tr('完整说明见仓库')}{' '}<span className="mono">{tr('docs/hydoria/接入指南.md')}</span>{tr('。')}</li>
        </ul>
      </details>
    </>
  );
}
