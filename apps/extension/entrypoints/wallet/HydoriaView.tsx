// Hydoria 公链：资产（四个资金域）、转账与跨域移动、记录、开发者（网络配置、链身份、接入说明）。
import { useState } from 'react';
import { call } from '@/lib/client';
import { DOMAIN_LABEL, HYDO_DECIMALS, type HydoriaNetwork } from '@/lib/hydoria';
import { NATIVE_REJECT_TEXT } from '@/lib/hydoria-text';
import type { HydoriaAction } from '@/lib/types';
import { formatUnits } from '@/lib/units';
import { Address, ErrorText, describeError, useAsync, useLive } from '@/ui/components';
import { Icon } from '@/ui/icons';
import { Callout, Skeleton, short, toast } from '@/ui/kit';
import { locale, tr } from '@/lib/i18n';

export interface HydoriaNetworksData {
  networks: HydoriaNetwork[];
  selected: string | null;
}

interface Overview {
  network: HydoriaNetwork;
  address: string;
  height: number;
  timeMs: number;
  balances: Record<'native' | 'spot' | 'perp' | 'evm', string | null>;
  errors: Record<string, string>;
}

const DOMAIN_NOTE: Record<string, string> = {
  native: tr('链上账本。转账、移动都从这里出发，不收 gas。'),
  spot: tr('现货交易所里的可用余额。'),
  perp: tr('合约交易所里的保证金余额。'),
  evm: tr('同一地址在 Hydoria EVM 上的余额，可用于合约和 DApp，转账需要 gas。'),
};

const STATE_TEXT: Record<HydoriaAction['state'], string> = {
  pending: tr('已提交，等待网关接收'),
  accepted: tr('网关已接收'),
  certified: tr('验证者已认证'),
  ordered: tr('已排序，等待执行'),
  executed: tr('已执行'),
  expired: tr('已过期（未执行，资产未变化）'),
  refused: tr('被网关拒绝'),
};

const fmt = (v: string | null | undefined) => (v === null || v === undefined ? '—' : trim(formatUnits(BigInt(v), HYDO_DECIMALS)));
function trim(s: string) {
  const [i, f] = s.split('.');
  return f ? `${i}.${f.slice(0, 6).replace(/0+$/, '') || '0'}` : s;
}

/** 钱包访问网关需要用户授权对应的网站权限（网关不发 CORS 头）。必须在点击事件里同步调用。 */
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

function GrantAccess({ urls, onGranted }: { urls: (string | undefined)[]; onGranted: () => void }) {
  const origins = originsOf(...urls);
  const [err, setErr] = useState<string>();
  if (!origins.length) return null;
  return (
    <div className="card hint-card" data-testid="hydoria-grant">
      <div>
        <strong>{tr('授权钱包访问网关')}</strong>
        <div className="muted small">{tr('需要授权访问')}{' '}{origins.map((o) => o.replace('/*', '')).join(tr('、'))}{tr('。')}</div>
      </div>
      <button className="primary" data-testid="hydoria-grant-btn" onClick={() => {
        chrome.permissions.request({ origins }).then((ok) => (ok ? onGranted() : setErr(tr('未授权，钱包无法连接网关'))), (e) => setErr(describeError(e)));
      }}>{tr('授权访问')}</button>
      {err && <p className="err small">{err}</p>}
    </div>
  );
}

export function HydoriaAssets({ account, net, onNav }: { account: number; net: HydoriaNetwork; onNav: (t: string, preset?: Partial<SendPreset>) => void }) {
  const ov = useAsync<Overview>(() => call('hydoriaOverview', { accountIndex: account }), [account, net.id]);
  useLive(ov.reload, 15000);
  const unreachable = String((ov.error as Error)?.message ?? '').startsWith('HYDORIA_UNREACHABLE');
  return (
    <>
      <section className="hero hyd">
        <div className="hero-top">
          <span className="token-ic" style={{ width: 30, height: 30, background: 'rgba(255,255,255,.18)', fontSize: 11 }}>H</span>
          <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 620 }}>Hydoria · {net.name}</div><div className="label">{net.kind === 'mainnet' ? tr('主网') : net.kind === 'local' ? tr('本地链') : tr('测试网，无真实价值')}{ov.data ? tr(' · 区块 {height}', { height: ov.data.height }) : ''}</div></div>
          <button className="icon-btn on-dark" onClick={ov.reload} title={tr('刷新')}><Icon name="refresh" size={17} className={ov.loading ? 'spin' : ''} /></button>
        </div>
        <div className="hero-body">
          <div className="label">{tr('Native 余额')}</div>
          <div className="amount">{ov.data ? <>{fmt(ov.data.balances.native)}{' '}<span className="sym">HYDO</span></> : ov.loading ? <Skeleton w={160} h={34} style={{ opacity: .35 }} /> : '—'}</div>
          {ov.data && <button className="addr-chip" data-testid="hydoria-address" title={ov.data.address} onClick={async () => { await navigator.clipboard.writeText(ov.data!.address).catch(() => {}); toast(tr('地址已复制')); }}><span style={{ display: 'none' }}>{ov.data.address}</span>{short(ov.data.address, 6)} <Icon name="copy" size={13} /></button>}
        </div>
        {ov.data && (
          <div className="quick-actions">
            <button className="qa" onClick={() => onNav('hsend', { op: 'transfer' })} data-testid="hydoria-go-transfer"><Icon name="send" />{tr('转账')}</button>
            <button className="qa" onClick={() => onNav('hsend', { op: 'move', domain: 'spot' })}><Icon name="swap" />{tr('移到 Spot')}</button>
            <button className="qa" onClick={() => onNav('hsend', { op: 'move', domain: 'perp' })}><Icon name="swap" />{tr('移到 Perp')}</button>
            <button className="qa" disabled={!net.evmRpc} onClick={() => onNav('hsend', { op: 'move', domain: 'evm' })}><Icon name="layers" />{tr('移到 EVM')}</button>
          </div>
        )}
      </section>
      {ov.error ? <Callout kind="bad" title={tr('读取失败')} action={<button className="small" onClick={ov.reload}>{tr('重试')}</button>}><span role="alert">{describeError(ov.error)}</span></Callout> : null}
      {unreachable && <GrantAccess urls={[net.gateway, net.evmRpc]} onGranted={ov.reload} />}
      {ov.data && (
        <>
          <div className="section-title"><h3>{tr('资金域')}</h3><span className="muted small">{tr('同一地址，四个余额')}</span></div>
          <div className="list" data-testid="hydoria-balances">
            {(['native', 'spot', 'perp', 'evm'] as const).map((d) => { const data = ov.data!; return (
              <div className="list-row" key={d} data-domain={d}>
                <span className={`ic-circle ${d === 'native' ? 'accent' : ''}`}><Icon name={d === 'evm' ? 'layers' : d === 'native' ? 'wallet' : 'activity'} size={17} /></span>
                <div className="meta"><div className="title">{DOMAIN_LABEL[d]}</div><div className="sub">{DOMAIN_NOTE[d]}</div></div>
                <div className="end">
                  <div className="title mono" data-testid={`hydoria-bal-${d}`}>{d === 'evm' && !net.evmRpc ? <span className="muted small">{tr('未配置 EVM RPC')}</span> : <>{fmt(data.balances[d])} HYDO</>}</div>
                  {data.errors[d] && <div className="err small">{data.errors[d]}</div>}
                </div>
              </div>
            ); })}
          </div>
          <p className="muted small" style={{ margin: '12px 4px' }}>{tr('Native 与 EVM 共用这个收款地址。Spot、Perp 移回 Native 需在交易所操作。')}</p>
        </>
      )}
    </>
  );
}

export interface SendPreset {
  op: 'transfer' | 'move';
  domain: 'spot' | 'perp' | 'evm';
}

export function HydoriaSend({ account, net, preset }: { account: number; net: HydoriaNetwork; preset?: Partial<SendPreset> }) {
  const [op, setOp] = useState<SendPreset['op']>(preset?.op ?? 'transfer');
  const [domain, setDomain] = useState<SendPreset['domain']>(preset?.domain ?? 'spot');
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>();
  const [msg, setMsg] = useState('');
  const ov = useAsync<Overview>(() => call('hydoriaOverview', { accountIndex: account }), [account, net.id]);
  useLive(ov.reload);
  return (
    <div className="card">
      <h3>{tr('转账与移动')}</h3>
      <div className="row wrap">
        <label className="row"><input type="radio" style={{ width: 'auto' }} checked={op === 'transfer'} onChange={() => setOp('transfer')} data-testid="hydoria-op-transfer" />{' '}{tr('转给别人（Native 账本）')}</label>
        <label className="row"><input type="radio" style={{ width: 'auto' }} checked={op === 'move'} onChange={() => setOp('move')} data-testid="hydoria-op-move" />{' '}{tr('在自己的资金域之间移动')}</label>
      </div>
      {op === 'transfer' ? (
        <>
          <label>{tr('收款地址')}</label>
          <input value={to} onChange={(e) => setTo(e.target.value.trim())} placeholder={tr('0x…（20 字节地址）')} data-testid="hydoria-to" />
        </>
      ) : (
        <>
          <label>{tr('从 Native 移到##label')}</label>
          <select value={domain} onChange={(e) => setDomain(e.target.value as SendPreset['domain'])} data-testid="hydoria-domain">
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
        </>
      )}
      <label>{tr('金额（HYDO）')}{ov.data && <span className="muted small">{' '}{tr('· Native 可用 {0}', { 0: fmt(ov.data.balances.native) })}</span>}</label>
      <div className="row">
        <input value={amount} onChange={(e) => setAmount(e.target.value.trim())} placeholder="0.0" data-testid="hydoria-amount" />
        {ov.data?.balances.native && <button className="small" onClick={() => setAmount(formatUnits(BigInt(ov.data!.balances.native!), HYDO_DECIMALS))}>{tr('全部')}</button>}
      </div>
      <p className="muted small">{tr('不收 gas，提交到 {gateway}。', { gateway: net.gateway })}</p>
      <div className="row">
        <button className="primary" disabled={busy || !amount || (op === 'transfer' && !to)} data-testid="hydoria-submit" onClick={async () => {
          setBusy(true);
          setErr(undefined);
          setMsg('');
          try {
            await call('hydoriaPropose', { accountIndex: account, op, domain: op === 'move' ? domain : undefined, to: to || undefined, amount });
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

export function HydoriaHistory({ net }: { net: HydoriaNetwork }) {
  const h = useAsync<HydoriaAction[]>(() => call('hydoriaHistory'), [net.id]);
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
              <td className="small">{a.summary}</td>
              <td className="small">
                <span className={a.state === 'executed' && !a.rejected ? 'okc' : a.state === 'refused' || a.state === 'expired' || a.rejected ? 'err' : 'warnc'} data-testid="hydoria-state">
                  {a.state === 'executed' && a.rejected ? tr('执行时被拒绝：{0}，资产未变化', { 0: NATIVE_REJECT_TEXT[a.rejected] ?? tr('代码 {rejected}', { rejected: a.rejected }) }) : STATE_TEXT[a.state]}
                </span>
                {a.height ? <span className="muted">{' '}{tr('· 高度 {height}', { height: a.height })}</span> : null}
                {a.error && <div className="muted">{a.error}</div>}
                <div className="mono muted" title={tr('请求 ID（可在网关 /v3/actions/{id} 查询）')}>{a.actionId.slice(0, 18)}…</div>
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
  const [needGrant, setNeedGrant] = useState<(string | undefined)[] | null>(null);
  const parsed = (() => {
    try {
      return JSON.parse(text) as Record<string, any>;
    } catch {
      return null;
    }
  })();
  const gatewayOf = (o: Record<string, any> | null) => o?.gateway ?? (Array.isArray(o?.chain?.gateways) ? o!.chain.gateways.find((g: string) => /^https?:/.test(g)) : undefined);
  const rpcOf = (o: Record<string, any> | null) => o?.evmRpc ?? o?.chain?.evm?.rpc;
  async function run<T>(fn: () => Promise<T>): Promise<T | undefined> {
    setBusy(true);
    setErr(undefined);
    setNeedGrant(null);
    try {
      return await fn();
    } catch (e) {
      setErr(e);
      if (String((e as Error)?.message).startsWith('HYDORIA_UNREACHABLE') || String((e as Error)?.message).startsWith('RPC_NETWORK')) setNeedGrant([gatewayOf(parsed), rpcOf(parsed)]);
      return undefined;
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="card" data-testid="hydoria-add">
      <h3>{tr('添加 Hydoria 网络')}</h3>
      <p className="small muted">{tr('粘贴官方网络配置 JSON。只用官方渠道的值。')}</p>
      <textarea rows={10} className="mono small" value={text} onChange={(e) => setText(e.target.value)} placeholder={JSON.stringify(LOCAL_TEMPLATE, null, 2)} data-testid="hydoria-config" />
      <div className="row wrap">
        <button className="small" onClick={() => setText(JSON.stringify(LOCAL_TEMPLATE, null, 2))}>{tr('填入本地链模板')}</button>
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
      {needGrant && <GrantAccess urls={needGrant} onGranted={() => setNeedGrant(null)} />}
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

export function HydoriaDev({ data, onChanged, onAdded }: { data: HydoriaNetworksData; onChanged: () => void; onAdded: () => void }) {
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
      <HydoriaAddNetwork onAdded={() => { onChanged(); onAdded(); }} />
      <details className="card small">
        <summary><b>{tr('开发者接入')}</b></summary>
        <ul>
          <li><b>{tr('EVM 域')}</b>{tr('：添加网络时自动加入“')}{tr('<名称>')}{' '}{tr('EVM”网络。DApp 用标准 EIP-1193（')}<span className="mono">window.ethereum</span>{tr('，')}<span className="mono">eth_requestAccounts</span>{tr('、')}<span className="mono">eth_sendTransaction</span>{tr('、')}<span className="mono">eth_signTypedData_v4</span>{tr('）即可，确认窗口与其他 EVM 链一致。只支持 EIP-1559（type 2）交易。')}</li>
          <li><b>{tr('Native 账本')}</b>{tr('：钱包对 Hydoria Action（EIP-712，域')}{' '}<span className="mono">{'{name:"Hydoria", version:"1", chainId, salt: chainDomain}'}</span>{tr('）签名，组装成 NUP7 帧提交到')}{' '}<span className="mono">/v3/lanes/native/actions</span>{tr('，状态从')}{' '}<span className="mono">/v3/actions/{'{id}'}</span>{' '}{tr('跟踪。目前支持 HYDO 转账和 Native → Spot / Perp / EVM 移动。')}</li>
          <li>{tr('编码全部来自官方 TypeScript SDK（随钱包内置，版本见')}{' '}<span className="mono">vendor/hydoria-sdk/README.md</span>{tr('）；钱包用自己的 EIP-712 实现复算摘要，并在确认窗口独立解码意图。')}</li>
          <li>{tr('完整说明见仓库')}{' '}<span className="mono">{tr('docs/hydoria/接入指南.md')}</span>{tr('。')}</li>
        </ul>
      </details>
    </>
  );
}
