// Hydoria 公链：资产（四个资金域）、转账与跨域移动、记录、开发者（网络配置、链身份、接入说明）。
import { useEffect, useRef, useState } from 'react';
import { gatewayAccess } from '@/lib/gateway-access';
import { call } from '@/lib/client';
import { DOMAIN_LABEL, DOMAIN_SHORT, HYDO_DECIMALS, sumDomains, type HydoriaDomain, type HydoriaNetwork } from '@/lib/hydoria';
import { NATIVE_REJECT_TEXT } from '@/lib/hydoria-text';
import type { HydoriaAction } from '@/lib/types';
import { formatUnits } from '@/lib/units';
import { Address, ErrorText, describeError, useAsync, useLive } from '@/ui/components';
import { Icon } from '@/ui/icons';
import { CopyButton, Callout, Skeleton, TokenIcon, short, toast } from '@/ui/kit';
import { locale, tr, lazyTr, trKey } from '@/lib/i18n';

export interface HydoriaNetworksData {
  networks: HydoriaNetwork[];
  selected: string | null;
}

const modes = lazyTr({
  single: trKey('单钥账户，无需注册'), frozen: trKey('账户已冻结'), sub: trKey('子账户，需主账户签名'),
  multisig: trKey('多签账户，需联合签名'), unknown: trKey('无法核实账户状态'),
});

interface Overview {
  maxGas?: string;
  mode: keyof typeof modes;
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

const fmt = (v: string | bigint | null | undefined, decimals = HYDO_DECIMALS) => (v === null || v === undefined ? '—' : trim(formatUnits(BigInt(v), decimals)));
function trim(s: string) {
  const [i, f] = s.split('.');
  if (i === '0' && f && /^0{6}/.test(f) && /[1-9]/.test(f)) return '<0.000001';
  return f ? `${i}.${f.slice(0, 6).replace(/0+$/, '') || '0'}` : s;
}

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
  /** 只列这种资产支持的资金域；null 表示没有读到 */
  balances: Partial<Record<HydoriaDomain, string | null>>;
}

const excludes = (missing: HydoriaDomain[]) => tr('不含 {domains}', { domains: missing.map((d) => DOMAIN_SHORT[d]).join(' / ') });

/** 一种资产一行：右侧是各资金域合计，下方备注每个域的余额。未连接网络时（ready=false）全部显示“—”。 */
function AssetRow({ asset, ready, errors, noEvmRpc }: { asset: AssetBalances; ready: boolean; errors: Record<string, string>; noEvmRpc: boolean }) {
  const { total, missing } = sumDomains(asset.balances);
  const domains = Object.entries(asset.balances) as [HydoriaDomain, string | null][];
  return (
    <div className="list-row" data-asset={asset.symbol}>
      <TokenIcon symbol={asset.symbol} />
      <div className="meta">
        <div className="asset-line">
          <div className="title">{asset.symbol}</div>
          <div className="title" data-testid={`hydoria-total-${asset.symbol}`}>{fmt(total, asset.decimals)}{total !== null && missing.length > 0 && <span className="warnc partial">{excludes(missing)}</span>}</div>
        </div>
        <div className="sub domain-note">
          {domains.map(([d, v]) => (
            <span key={d} data-domain={d}>{DOMAIN_SHORT[d]}{' '}
              <b className={errors[d] ? 'err' : v && v !== '0' ? 'has' : ''} data-testid={`hydoria-bal-${d}`}>{!ready || v !== null ? fmt(v, asset.decimals) : errors[d] ? tr('读取失败') : d === 'evm' && noEvmRpc ? tr('未配置') : '—'}</b>
            </span>
          ))}
        </div>
        {domains.map(([d]) => errors[d] && <div className="err small" key={d}>{DOMAIN_SHORT[d]} · {errors[d]}</div>)}
      </div>
    </div>
  );
}

export function HydoriaAssets({ address, account, net, onNav }: { address: string; account: number; net?: HydoriaNetwork; onNav: (t: string, preset?: Partial<SendPreset>) => void }) {
  const ov = useAsync<Overview | undefined>(() => net ? call('hydoriaOverview', { accountIndex: account, networkId: net.id }) : Promise.resolve(undefined), [account, net?.id]);
  useLive(ov.reload, 15000);
  // 网关目前只能按资产 ID 查余额，网络配置里只有 HYDO 的 ID；有了其他资产的 ID 后在这里加行即可。
  const hydo: AssetBalances = { symbol: 'HYDO', decimals: HYDO_DECIMALS, balances: ov.data?.balances ?? { native: null, spot: null, perp: null, evm: null } };
  const assets = [hydo];
  const sum = sumDomains(hydo.balances);
  const unreachable = String((ov.error as Error)?.message ?? '').startsWith('HYDORIA_UNREACHABLE');
  return (
    <>
      <section className="hero hyd">
        <div className="hero-top">
          <span className="token-ic" style={{ width: 30, height: 30, background: 'rgba(255,255,255,.18)', fontSize: 11 }}>H</span>
          <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 620 }}>{net ? 'Hydoria · ' + net.name : 'Hydoria'}</div><div className="label">{!net ? tr('未连接网络') : net.kind === 'mainnet' ? tr('主网') : net.kind === 'local' ? tr('本地链') : tr('测试网，无真实价值')}{ov.data ? tr(' · 区块 {height}', { height: ov.data.height }) : ''}</div></div>
          <button className="icon-btn on-dark" hidden={!net} onClick={ov.reload} title={tr('刷新')}><Icon name="refresh" size={17} className={ov.loading ? 'spin' : ''} /></button>
        </div>
        <div className="hero-body">
          <div className="label">{tr('总余额')}{sum.total !== null && sum.missing.length > 0 ? ' · ' + excludes(sum.missing) : ''}</div>
          <div className="amount" data-testid="hydoria-total">{ov.data ? <>{fmt(sum.total)}{' '}<span className="sym">HYDO</span></> : ov.loading ? <Skeleton w={160} h={34} style={{ opacity: .35 }} /> : '—'}</div>
          <button className="addr-chip" data-testid="hydoria-address" title={address} onClick={async () => { try { await navigator.clipboard.writeText(address); toast(tr('地址已复制')); } catch { toast(tr('复制失败，请手动复制')); } }}><span style={{ display: 'none' }}>{address}</span>{short(address, 6)} <Icon name="copy" size={13} /></button>
        </div>
        {ov.data && <div data-testid="hydoria-mode">{modes[ov.data.mode]}</div>}
        <div className="quick-actions" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
          <button className="qa" disabled={!!net && ov.data?.mode !== 'single'} onClick={() => onNav('hsend', { op: 'transfer' })} data-testid="hydoria-go-transfer"><Icon name="send" />{tr('发送')}</button>
          <button className="qa" onClick={() => onNav('hreceive')} data-testid="hydoria-receive"><Icon name="receive" />{tr('收款')}</button>
          <button className="qa" disabled={!!net && ov.data?.mode !== 'single'} onClick={() => onNav('hsend', { op: 'move' })} data-testid="hydoria-move"><Icon name="swap" />{tr('划转')}</button>
        </div>
      </section>
      {ov.error && !unreachable ? <Callout kind="bad" title={tr('读取失败')} action={<button className="small" onClick={ov.reload}>{tr('重试')}</button>}><span role="alert">{describeError(ov.error)}</span></Callout> : null}
      {net && unreachable && <GatewayAccess key={net.gateway} url={net.gateway} retry={ov.reload} />}
      {(!net || ov.data) && (
        <>
          <div className="section-title"><h3>{tr('资产')}</h3></div>
          <div className="list" data-testid="hydoria-balances">
            {assets.map((a) => <AssetRow key={a.symbol} asset={a} ready={!!ov.data} errors={ov.data?.errors ?? {}} noEvmRpc={!!net && !net.evmRpc} />)}
          </div>
          <p className="muted small" style={{ margin: '12px 4px' }}>{tr('Native 与 EVM 共用这个收款地址。Spot 和 Perp 可划回 Native。')}</p>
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

export function HydoriaSend({ account, address, net, preset, onDraft }: {
  account: number; address: string; net?: HydoriaNetwork; preset?: Partial<HydoriaDraft>;
  onDraft: (draft: HydoriaDraft | undefined) => void;
}) {
  const [from, setFrom] = useState<HydoriaDraft['from']>(preset?.from ?? 'native');
  const [op, setOp] = useState<SendPreset['op']>(preset?.op ?? 'transfer');
  const source = op === 'transfer' ? 'native' : from;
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
  useLive(ov.reload);
  return (
    <div className="card">
      <h3>{tr('转账与移动')}</h3>
      <ErrorText error={ov.error} />
      {ov.data && ov.data.mode !== 'single' && <p role="alert">{modes[ov.data.mode]}</p>}
      <div className="row wrap">
        <label className="row"><input type="radio" style={{ width: 'auto' }} checked={op === 'transfer'} onChange={() => { setOp('transfer'); resetFields(); }} data-testid="hydoria-op-transfer" />{' '}{tr('转给别人（Native 账本）')}</label>
        <label className="row"><input type="radio" style={{ width: 'auto' }} checked={op === 'move'} onChange={() => { setOp('move'); resetFields(); }} data-testid="hydoria-op-move" />{' '}{tr('在自己的资金域之间移动')}</label>
      </div>
      {op === 'transfer' ? (
        <>
          <label>{tr('收款地址')}</label>
          <input value={to} onChange={(e) => setTo(e.target.value.trim())} placeholder={tr('0x…（20 字节地址）')} data-testid="hydoria-to" />
        </>
      ) : (
        <>
          <label>{tr('资金来源')}</label>
          <select data-testid="hydoria-from" value={from} onChange={e => { setFrom(e.target.value as typeof from); resetFields(); }}>
            {(['native', 'spot', 'perp'] as const).map(d => <option value={d} key={d}>{DOMAIN_LABEL[d]}</option>)}
            {(!net || net.evmRpc || from === 'evm') && <option value="evm" disabled={!!net && !net.evmRpc}>EVM</option>}
          </select>
          {from !== 'native' ? <p>{DOMAIN_LABEL[from]} → {DOMAIN_LABEL.native}</p> : <>
          <label>{tr('从 Native 移到##label')}</label>
          <select value={domain} onChange={(e) => { setDomain(e.target.value as SendPreset['domain']); resetFields(); }} data-testid="hydoria-domain">
            <option value="spot">{DOMAIN_LABEL.spot}</option>
            <option value="perp">{DOMAIN_LABEL.perp}</option>
            <option value="evm">{DOMAIN_LABEL.evm}</option>
          </select>
          {domain === 'evm' && (
            <>
              <label>{tr('EVM 收款地址（留空为本账户自己的 EVM 地址）')}</label>
              <input value={to} onChange={(e) => setTo(e.target.value.trim())} placeholder={tr('留空 = 自己')} data-testid="hydoria-to" />
            </>
          )}
          </>}
        </>
      )}
      <label>{tr('金额（HYDO）')}{ov.data && <span className="muted small">{' '}{DOMAIN_LABEL[source] + ' · ' + fmt(ov.data.balances[source])}</span>}</label>
      <div className="row">
        <input value={amount} onChange={(e) => setAmount(e.target.value.trim())} placeholder="0.0" data-testid="hydoria-amount" />
        {source !== 'evm' && (source !== 'native' || ov.data?.maxGas) && ov.data?.balances[source] && <button className="small" onClick={() => {
          const available = BigInt(ov.data!.balances[source]!) - (source === 'native' ? BigInt(ov.data!.maxGas!) : 0n);
          setAmount(formatUnits(available > 0n ? available : 0n, HYDO_DECIMALS));
        }}>{tr('全部')}</button>}
      </div>
      <p className="muted small">{missingRpc ? tr('未配置 EVM RPC') : !net ? tr('可先填写金额和地址，连接网络后才能确认交易。') : source === 'evm' ? tr('需支付 EVM gas，请在 EVM 网络查看交易记录。') : tr('提交到 {gateway}。', { gateway: net.gateway })}</p>
      {source === 'native' && ov.data && <p className="small" data-testid="native-gas">{ov.data.maxGas ? tr('最高手续费') + ' · ' + formatUnits(BigInt(ov.data.maxGas), 18) + ' HYDO' : tr('Native Gas 策略不可用、已变化或超出钱包上限，请刷新后重试')}</p>}
      <div className="row">
        <button className="primary" disabled={!net || missingRpc || busy || !!ov.error || ov.data?.mode !== 'single' || (source === 'native' && !ov.data.maxGas) || !amount || (op === 'transfer' && !to)} data-testid="hydoria-submit" onClick={async () => {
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
        }}>{busy ? tr('正在准备…') : tr('下一步：确认')}</button>
      </div>
      {msg && <p className="okc small" data-testid="hydoria-msg">{msg}</p>}
      <ErrorText error={err} />
    </div>
  );
}

export function HydoriaHistory({ net, address }: { address: string; net?: HydoriaNetwork }) {
  const h = useAsync<HydoriaAction[]>(async () => (await call<HydoriaAction[]>('hydoriaHistory', { networkId: net?.id })).filter(a => (!net || a.networkId === net.id) && a.account.toLowerCase() === address.toLowerCase()), [net?.id, address]);
  useLive(h.reload);
  return (
    <div className="card">
      <h3>{tr('Hydoria 记录')}</h3>
      <ErrorText error={h.error} />
      {h.data && h.data.length === 0 && <p className="muted">{tr('还没有记录。')}</p>}
      {h.data && h.data.length > 0 && (
        <table data-testid="hydoria-history"><tbody>
          {h.data.map((a) => (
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
  );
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
      {data.networks.map((n) => {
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
              {n.id !== data.selected && <button onClick={() => call('hydoriaSelect', { id: n.id }).then(onChanged, setErr)}>{tr('设为当前')}</button>}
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
