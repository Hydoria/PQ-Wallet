// Hydoria 公链：资产（四个资金域）、转账与跨域移动、记录、开发者（网络配置、链身份、接入说明）。
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { gatewayAccess } from '@/lib/gateway-access';
import { call } from '@/lib/client';
import { DOMAIN_SHORT, HYDO_DECIMALS, isCoreReturn, isFundsOp, sumDomains, type HydoriaDomain, type HydoriaNetwork, type HydoriaTarget } from '@/lib/hydoria';
import { NATIVE_REJECT_TEXT } from '@/lib/hydoria-text';
import type { Execution, HydoriaAction } from '@/lib/types';
import { decodeSignedEip1559 } from '@/lib/signed-evm';
import { formatBalance, formatUnits, parseUnits } from '@/lib/units';
import { ErrorText, describeError, useAsync, useLive } from '@/ui/components';
import { Icon } from '@/ui/icons';
import { CopyButton, Callout, Empty, Skeleton, SkeletonRows, TokenIcon, short, toast } from '@/ui/kit';
import type { WalletState } from './App';
import { Panel } from './HydoriaMultisig';
import { AddToken, ExecutionRow, RecipientInput, fmtTime, isAddr } from './views';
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
  /** 由多签成员联合签名 */
  joint: boolean;
  network: HydoriaNetwork;
  address: string;
  height: number;
  timeMs: number;
  balances: Record<'native' | 'spot' | 'perp' | 'evm', string | null>;
  errors: Record<string, string>;
  tokens: { address: string; symbol: string; decimals: number; balance: string | null }[];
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

/** 没读到的余额按 0 显示。 */
const fmt = (v: string | bigint | null | undefined, decimals = HYDO_DECIMALS) => formatBalance(v ?? 0n, decimals);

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
  /** 只列这种资产支持的资金域；没读到的（null）按 0 处理 */
  balances: Partial<Record<HydoriaDomain, string | null>>;
  /** EVM 代币的合约地址。名称可以伪造，所以总是显示地址 */
  address?: string;
}

/** 一种资产一行：右侧是合计，下方只列有余额的资金域。 */
function AssetRow({ asset, onRemove }: { asset: AssetBalances; onRemove?: () => void }) {
  const domains = (Object.entries(asset.balances) as [HydoriaDomain, string | null][]).filter(([, v]) => BigInt(v ?? 0) !== 0n);
  return (
    <div className="list-row" data-asset={asset.address ?? asset.symbol}>
      <TokenIcon symbol={asset.symbol} seed={asset.address} />
      <div className="meta">
        <div className="asset-line">
          <div className="title">{asset.symbol}</div>
          <div className="title" data-testid={`hydoria-total-${asset.address ?? asset.symbol}`}>{fmt(sumDomains(asset.balances), asset.decimals)}</div>
        </div>
        {(domains.length > 0 || asset.address) && <div className="sub domain-note">
          {domains.map(([d, v]) => (
            <span key={d} data-domain={d}>{DOMAIN_SHORT[d]}{' '}
              <b data-testid={`hydoria-bal-${asset.address ? `${asset.address}-` : ''}${d}`}>{fmt(v, asset.decimals)}</b>
            </span>
          ))}
          {asset.address && <span className="mono">{short(asset.address)}</span>}
        </div>}
      </div>
      {onRemove && <button className="icon-btn" title={tr('移除代币')} onClick={onRemove}><Icon name="trash" size={16} /></button>}
    </div>
  );
}

export function HydoriaAssets({ address, account, sub, net, retryAccounts, onNav }: { address: string; account: number; sub?: HydoriaTarget; net?: HydoriaNetwork; retryAccounts?: () => void; onNav: (t: string, preset?: Partial<SendPreset>) => void }) {
  const ov = useAsync<Overview | undefined>(() => net ? call('hydoriaOverview', { accountIndex: account, sub, networkId: net.id }) : Promise.resolve(undefined), [account, sub, net?.id]);
  useLive(ov.reload, 15000);
  // 读取失败后不沿用旧数据
  const info = ov.error ? undefined : ov.data;
  // 手动刷新、网关重试和自动刷新共用此处。正常读取时不重复查询子账户和多签账户。
  useEffect(() => { if (info) retryAccounts?.(); }, [info, retryAccounts]);
  const [adding, setAdding] = useState(false);
  const starting = !!net && ov.loading && !ov.data && !ov.error;
  const assets: AssetBalances[] = [
    { symbol: 'HYDO', decimals: HYDO_DECIMALS, balances: info?.balances ?? {} },
    ...(info?.tokens ?? []).map((t) => ({ symbol: t.symbol, decimals: t.decimals, address: t.address, balances: { evm: t.balance } })),
  ];
  const unreachable = String((ov.error as Error)?.message ?? '').startsWith('HYDORIA_UNREACHABLE');
  return (
    <>
      <section className="hero hyd">
        <div className="hero-top">
          <span className="token-ic" style={{ width: 30, height: 30, background: 'rgba(255,255,255,.18)', fontSize: 11 }}>H</span>
          <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 620 }}>{net ? (/^Hydoria\b/i.test(net.name) ? net.name : 'Hydoria · ' + net.name) : 'Hydoria'}</div>{net && <div className="label">{net.kind === 'mainnet' ? tr('主网') : net.kind === 'local' ? tr('本地链') : tr('测试网，无真实价值')}{info ? tr(' · 区块 {height}', { height: info.height }) : ''}</div>}</div>
          {net && <button className="icon-btn on-dark" onClick={ov.reload} title={tr('刷新')} aria-label={tr('刷新')}><Icon name="refresh" size={17} className={ov.loading ? 'spin' : ''} /></button>}
        </div>
        <div className="hero-body">
          <div className="label">{tr('总余额')}</div>
          <div className="amount" data-testid="hydoria-total">{starting ? <Skeleton w={160} h={34} style={{ opacity: .35 }} /> : <>{fmt(sumDomains(info?.balances ?? {}))}{' '}<span className="sym">HYDO</span></>}</div>
          <button className="addr-chip" data-testid="hydoria-address" title={address} onClick={async () => { try { await navigator.clipboard.writeText(address); toast(tr('地址已复制')); } catch { toast(tr('复制失败，请手动复制')); } }}><span style={{ display: 'none' }}>{address}</span>{short(address, 6)} <Icon name="copy" size={13} /></button>
        </div>
        {info && info.mode !== 'single' && <div data-testid="hydoria-mode">{modes[info.mode]}</div>}
        <div className="quick-actions" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
          <button className="qa" disabled={!!net && info?.mode !== 'single'} onClick={() => onNav('hsend', { op: 'transfer' })} data-testid="hydoria-go-transfer"><Icon name="send" />{tr('发送')}</button>
          <button className="qa" onClick={() => onNav('hreceive')} data-testid="hydoria-receive"><Icon name="receive" />{tr('收款')}</button>
          <button className="qa" disabled={!!net && info?.mode !== 'single'} onClick={() => onNav('hsend', { op: 'move' })} data-testid="hydoria-move"><Icon name="swap" />{tr('划转')}</button>
        </div>
      </section>
      {ov.error && !unreachable ? <Callout kind="bad" title={tr('读取失败')} action={<button className="small" onClick={ov.reload}>{tr('重试')}</button>}><span role="alert">{describeError(ov.error)}</span></Callout> : null}
      {net && unreachable && <GatewayAccess key={net.gateway} url={net.gateway} retry={ov.reload} />}
      <div className="section-title">
        <h3>{tr('资产')}</h3>
        <span className="spacer" />
        {net?.evmNetworkId && sub === undefined && <button className="ghost small" onClick={() => setAdding(true)} data-testid="hydoria-add-token"><Icon name="plus" size={15} />{tr('添加代币')}</button>}
      </div>
      {starting ? <SkeletonRows n={1} /> : (
        <div className="list" data-testid="hydoria-balances">
          {assets.map((a) => <AssetRow key={a.address ?? a.symbol} asset={a} onRemove={a.address ? async () => {
            await call('removeToken', { networkId: net!.evmNetworkId, address: a.address });
            toast(tr('已移除 {symbol}', { symbol: a.symbol }));
            ov.reload();
          } : undefined} />)}
        </div>
      )}
      {adding && net?.evmNetworkId && <AddToken networkId={net.evmNetworkId} onClose={() => setAdding(false)} onAdded={() => { setAdding(false); ov.reload(); }} />}
    </>
  );
}

export interface HydoriaSub { index: number; name: string; address: string }

export interface HydoriaMultisig { address: string; threshold: number; members: string[]; member: boolean; label?: string }

/** 选择要操作的账户：自己的主账户和子账户一组，参与的多签账户另一组。只有主账户时不显示。 */
export function HydoriaAccountPicker({ label, subs, multisigs, own, value, onPick }: { label: string; own?: string; subs: HydoriaSub[]; multisigs: HydoriaMultisig[]; value?: HydoriaTarget; onPick: (target?: HydoriaTarget) => void }) {
  const id = useId();
  const mine = multisigs.filter((m) => m.member && m.address !== own);
  if (!subs.length && !mine.length) return null;
  return (
    <div className="acct-picker">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value ?? 'main'} data-testid="hydoria-picker" onChange={(e) => onPick(e.target.value === 'main' ? undefined : e.target.value.startsWith('0x') ? e.target.value : Number(e.target.value))}>
        <optgroup label={tr('我的账户')}>
          <option value="main">{tr('主账户')}{own && ` · ${short(own)}`}</option>
          {subs.map((s) => <option key={s.index} value={s.index}>{tr('子账户##one')} · {s.name || s.index} · {short(s.address)}</option>)}
        </optgroup>
        {mine.length > 0 && <optgroup label={tr('我参与的多签')}>
          {mine.map((m) => <option key={m.address} value={m.address}>{m.label ?? tr('多签账户')} · {short(m.address)}</option>)}
        </optgroup>}
      </select>
    </div>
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

/** 单选按钮组：方向键切换选项，Tab 只停在当前选项上。 */
function radioKeys(e: KeyboardEvent<HTMLElement>) {
  const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
  if (!step) return;
  e.preventDefault();
  const all = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]:not(:disabled)')];
  const next = all[(all.indexOf(document.activeElement as HTMLButtonElement) + step + all.length) % all.length];
  next?.focus();
  next?.click();
}

export function HydoriaSend({ account, sub, address, net, preset, onDraft, onNav }: {
  account: number; sub?: HydoriaTarget; address: string; net?: HydoriaNetwork; preset?: Partial<HydoriaDraft>;
  onDraft: (draft: HydoriaDraft | undefined) => void;
  onNav: (t: string) => void;
}) {
  const [from, setFrom] = useState<HydoriaDraft['from']>(preset?.from ?? 'native');
  const [op, setOp] = useState<SendPreset['op']>(preset?.op ?? 'transfer');
  const [domain, setDomain] = useState<SendPreset['domain']>(preset?.domain ?? 'spot');
  const [to, setTo] = useState(preset?.to ?? '');
  const [amount, setAmount] = useState(preset?.amount ?? '');
  const [tokenAddr, setTokenAddr] = useState('');
  useEffect(() => {
    if (!net) onDraft(to || amount || op === 'move' ? { account, address, from, op, domain, to, amount } : undefined);
  }, [net, account, address, from, op, domain, to, amount, onDraft]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>();
  const [sent, setSent] = useState(false);
  const ov = useAsync<Overview | undefined>(() => net ? call('hydoriaOverview', { accountIndex: account, sub, networkId: net.id }) : Promise.resolve(undefined), [account, sub, net?.id]);
  useLive(ov.reload, 15000);
  // 读取失败后不沿用旧数据
  const info = ov.error ? undefined : ov.data;
  const transfer = op === 'transfer';
  // 子账户和多签账户不能发普通 EVM 交易
  const evm = sub === undefined && !info?.joint;
  const id = useId();
  const token = transfer ? info?.tokens.find((t) => t.address === tokenAddr) : undefined;
  // 选中的代币已被移除时不能悄悄改成转 HYDO
  const tokenGone = transfer && !!tokenAddr && !token;
  const source: HydoriaDomain = tokenAddr && transfer ? 'evm' : from;
  const symbol = token?.symbol ?? 'HYDO';
  const decimals = token?.decimals ?? HYDO_DECIMALS;
  const balance = token ? token.balance : info?.balances[source];
  const evmTransfer = transfer && source === 'evm';
  const missingRpc = source === 'evm' && !!net && !net.evmNetworkId;
  const blocked = !!ov.error || info?.mode !== 'single' || (source === 'native' && !info.maxGas);
  const edited = () => { setErr(undefined); setSent(false); };
  const reset = () => { setAmount(''); setTo(''); edited(); };
  const switchOp = (next: SendPreset['op']) => { setOp(next); setFrom('native'); setTokenAddr(''); reset(); };
  const pickSource = (d: HydoriaDomain) => { setFrom(d); setAmount(''); edited(); };

  async function fillMax() {
    edited();
    if (evmTransfer && !token) {
      setBusy(true);
      try {
        setAmount((await call<{ amount: string }>('maxTransfer', { accountIndex: account, to: to.trim(), networkId: net!.evmNetworkId, hydoriaId: net!.id })).amount);
      } catch (e) { setErr(e); } finally { setBusy(false); }
      return;
    }
    const left = BigInt(balance ?? 0) - (source === 'native' ? BigInt(info!.maxGas!) : 0n);
    setAmount(formatUnits(left > 0n ? left : 0n, decimals));
  }
  // EVM 划回 Native 的手续费要到确认窗口才能算准，不提供“全部”
  const canMax = !!balance && (source !== 'native' || !!info?.maxGas) && (transfer || source !== 'evm');

  async function submit() {
    if (!net) return;
    setBusy(true);
    edited();
    try {
      // 手续费在确认窗口核对；余额没读到时交给确认窗口判断
      if (source === 'evm' && balance != null && parseUnits(amount, decimals) > BigInt(balance)) throw new Error('INSUFFICIENT_BALANCE');
      if (evmTransfer) await call('proposeTransfer', { accountIndex: account, to: to.trim(), amount: amount.trim(), token: token?.address, networkId: net.evmNetworkId, hydoriaId: net.id });
      else await call('hydoriaPropose', { accountIndex: account, networkId: net.id, sub, op, fromDomain: source, domain: !transfer && source === 'native' ? domain : undefined, to: transfer ? to.trim() : undefined, amount: amount.trim() });
      setSent(true);
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="hyd-send">
      <div className="segmented full" role="radiogroup" aria-label={tr('操作')} onKeyDown={radioKeys}>
        <button role="radio" aria-checked={transfer} tabIndex={transfer ? 0 : -1} className={transfer ? 'on' : ''} disabled={busy} onClick={() => switchOp('transfer')} data-testid="hydoria-op-transfer">{tr('发送')}</button>
        <button role="radio" aria-checked={!transfer} tabIndex={transfer ? -1 : 0} className={transfer ? '' : 'on'} disabled={busy} onClick={() => switchOp('move')} data-testid="hydoria-op-move">{tr('划转')}</button>
      </div>
      <div className="card form-card">
        <ErrorText error={ov.error} />
        {info && info.mode !== 'single' && <p role="alert" className="warnc small">{modes[info.mode]}</p>}
        {transfer ? (
          <>
            <label htmlFor={id + 'asset'} style={{ marginTop: 0 }}>{tr('资产##field')}</label>
            <select id={id + 'asset'} value={tokenAddr} disabled={busy} data-testid="hydoria-asset" onChange={(e) => { setTokenAddr(e.target.value); setFrom('native'); setAmount(''); edited(); }}>
              <option value="">HYDO</option>
              {info?.tokens.map((t) => <option key={t.address} value={t.address}>{t.symbol} · {short(t.address)}</option>)}
              {tokenGone && <option value={tokenAddr}>{short(tokenAddr)}</option>}
            </select>
            {!tokenAddr && net?.evmNetworkId && evm && (
              <>
                <label id={id + 'src'}>{tr('转出位置')}</label>
                <div className="pick" role="radiogroup" aria-labelledby={id + 'src'} onKeyDown={radioKeys}>
                  {(['native', 'evm'] as const).map((d) => (
                    <button key={d} role="radio" aria-checked={from === d} tabIndex={from === d ? 0 : -1} className={from === d ? 'on' : ''} disabled={busy} data-testid={`hydoria-src-${d}`} onClick={() => pickSource(d)}>{DOMAIN_SHORT[d]}<span>{fmt(info?.balances[d])}</span></button>
                  ))}
                </div>
              </>
            )}
            <label htmlFor={id + 'to'}>{tr('收款地址')}</label>
            <RecipientInput id={id + 'to'} value={to} disabled={busy} testid="hydoria-to" onChange={(v) => { setTo(v); edited(); }} />
          </>
        ) : (
          <div className="from-to">
            <div>
              <label htmlFor={id + 'from'}>{tr('从')}</label>
              <select id={id + 'from'} data-testid="hydoria-from" value={from} disabled={busy} onChange={(e) => pickSource(e.target.value as HydoriaDomain)}>
                {(['native', 'spot', 'perp'] as const).map((d) => <option value={d} key={d}>{DOMAIN_SHORT[d]}</option>)}
                {evm && (!net || net.evmNetworkId || from === 'evm') && <option value="evm" disabled={missingRpc}>EVM</option>}
              </select>
            </div>
            <Icon name="chevronRight" size={18} />
            <div>
              <label htmlFor={id + 'domain'}>{tr('到')}</label>
              <select id={id + 'domain'} data-testid="hydoria-domain" value={from === 'native' ? domain : 'native'} disabled={busy || from !== 'native'} onChange={(e) => { setDomain(e.target.value as SendPreset['domain']); edited(); }}>
                {(from === 'native' ? (evm ? ['spot', 'perp', 'evm'] as const : ['spot', 'perp'] as const) : ['native'] as const).map((d) => <option value={d} key={d}>{DOMAIN_SHORT[d]}</option>)}
              </select>
            </div>
          </div>
        )}

        <label htmlFor={id + 'amount'}>{tr('金额')}</label>
        <div className="input-wrap">
          <input id={id + 'amount'} value={amount} disabled={busy} onChange={(e) => { setAmount(e.target.value); edited(); }} placeholder="0.0" inputMode="decimal" className="amount-input" data-testid="hydoria-amount" />
          <span className="addon muted">{symbol}</span>
        </div>
        <div className="hint">{tr('可用：')}<span data-testid="hydoria-available">{fmt(balance, decimals)} {symbol}</span>{canMax && <> <button className="link-btn" data-testid="hydoria-max" disabled={busy || (evmTransfer && !token && !isAddr(to))} onClick={fillMax}>{tr('全部')}</button></>}</div>
        {missingRpc && <div className="field-note bad">{tr('未配置 EVM RPC')}</div>}

        <button className="primary large block" style={{ marginTop: 20 }} disabled={!net || missingRpc || tokenGone || busy || blocked || !amount.trim() || (transfer && !isAddr(to))} data-testid="hydoria-submit" onClick={submit}>{busy ? tr('正在准备…') : tr('在确认窗口核对')}</button>
        {source === 'native' && info && <p className="hint" style={{ textAlign: 'center' }} data-testid="native-gas">{info.maxGas ? tr('最高手续费') + ' ' + formatUnits(BigInt(info.maxGas), 18) + ' HYDO' : tr('Native Gas 策略不可用、已变化或超出钱包上限，请刷新后重试')}</p>}
        <ErrorText error={err} />
        {sent && <Callout kind="ok" testid="hydoria-msg" title={tr('确认窗口已打开')} action={info?.joint ? <button className="small" onClick={() => onNav('haccounts')}>{tr('查看待签请求')}</button> : <button className="small" onClick={() => onNav('hhistory')}>{tr('查看记录')}</button>}>{info?.joint && tr('签名后还要把请求发给其他成员，凑够签名才能提交。')}</Callout>}
      </div>
    </div>
  );
}

/** Native、Spot、Perp 上的一笔操作，样式与 EVM 交易记录相同。 */
function ActionRow({ a, place }: { a: HydoriaAction; place?: string }) {
  const [open, setOpen] = useState(false);
  const bad = a.state === 'refused' || a.state === 'expired' || !!a.rejected;
  const done = a.state === 'executed' && !bad;
  const op = a.operation;
  const target = op?.kind === 'ledger-transfer' ? op.recipient : op?.kind === 'domain-move' && op.to === 'evm' ? op.destination : undefined;
  const outgoing = !!target && target.toLowerCase() !== a.account.toLowerCase();
  const title = !op || !isFundsOp(op) ? a.summary
    : outgoing ? tr('发送') + tr(' 至 {0}', { 0: short(target) })
    : `${tr('划转')} ${op.kind === 'return' ? DOMAIN_SHORT[op.from] : 'Native'} → ${op.kind === 'ledger-transfer' ? 'Native' : DOMAIN_SHORT[op.to]}`;
  const detail = a.state === 'executed' && a.rejected
    ? tr('执行时被拒绝：{0}，可能已扣除 Gas', { 0: NATIVE_REJECT_TEXT[a.rejected] ?? tr('代码 {rejected}', { rejected: a.rejected }) })
    : STATE_TEXT[a.state];
  const label = done ? tr('已执行') : a.state === 'expired' ? tr('已过期') : bad ? tr('被拒绝') : a.state === 'pending' ? tr('已提交') : tr('处理中');
  return (
    <>
      <button className="list-row" data-testid="hydoria-row" data-state={a.state} aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className={`ic-circle ${bad ? 'bad' : done ? 'ok' : 'accent'}`}><Icon name={bad ? 'x' : op && !isFundsOp(op) ? 'user' : outgoing ? 'send' : 'swap'} size={17} /></span>
        <div className="meta">
          <div className="title">{title}</div>
          <div className="sub">{fmtTime(a.createdAt)}{outgoing ? ' · Native' : ''}{place ? ` · ${place}` : ''}{a.error ? ` · ${a.error}` : ''}</div>
        </div>
        <div className="end">
          {op && isFundsOp(op) && <div className="title mono">{outgoing ? '-' : ''}{fmt(op.amount)} HYDO</div>}
          <span className={`status ${bad ? 'bad' : done ? 'ok' : 'pending'}`}>{label}</span>
        </div>
        <span className="chev"><Icon name={open ? 'chevronDown' : 'chevronRight'} size={16} /></span>
      </button>
      {open && (
        <div className="list-detail" data-testid="hydoria-detail">
          <dl className="kv">
            <dt>{tr('状态')}</dt><dd data-testid="hydoria-state">{detail}{a.error ? ` · ${a.error}` : ''}</dd>
            {outgoing && <><dt>{tr('收款地址')}</dt><dd className="mono">{target}</dd></>}
            {a.height ? <><dt>{tr('区块高度')}</dt><dd>{a.height}</dd></> : null}
            <dt>{tr('请求 ID')}</dt><dd className="mono" title={tr('请求 ID（可在网关 /v3/actions/{id} 查询）')}>{short(a.actionId, 10)} <CopyButton text={a.actionId} /></dd>
          </dl>
        </div>
      )}
    </>
  );
}

/** EVM 划回 Native 的交易：执行记录里没有收款人，从已签交易识别。 */
const isEvmReturn = (e: Execution) => {
  const tx = decodeSignedEip1559(e.raw);
  return !!tx && e.requestedBy.kind === 'wallet-ui' && isCoreReturn(e.from, tx);
};

/** Native 账本操作与 Hydoria EVM 交易合成一个列表，按时间倒序。 */
export function HydoriaHistory({ net, address, state }: { address: string; net?: HydoriaNetwork; state: WalletState }) {
  const own = address.toLowerCase();
  const h = useAsync<HydoriaAction[]>(async () => (await call<HydoriaAction[]>('hydoriaHistory', { networkId: net?.id })).filter(a => (!net || a.networkId === net.id) && a.account.toLowerCase() === own), [net?.id, address]);
  const x = useAsync<Execution[]>(async () => !net?.evmNetworkId ? [] : (await call<Execution[]>('history')).filter(e => (e.chain ?? 'evm') === 'evm' && e.networkId === net.evmNetworkId && e.from.toLowerCase() === own), [net?.evmNetworkId, address]);
  useLive(h.reload);
  useLive(x.reload);
  const error = h.error ?? x.error;
  if (!error && (!h.data || !x.data)) return <SkeletonRows n={4} />;
  const rows = [
    ...(h.data ?? []).map((a) => ({ at: a.createdAt, node: <ActionRow key={a.actionId} a={a} place={net ? undefined : a.networkId} /> })),
    ...(x.data ?? []).map((e) => ({ at: e.createdAt, node: <ExecutionRow key={e.planId} e={e} state={state} reload={x.reload} place="EVM" move={isEvmReturn(e) ? `${tr('划转')} EVM → Native` : undefined} /> })),
  ].sort((p, q) => q.at - p.at);
  return (
    <>
      <ErrorText error={error} />
      {rows.length > 0 ? <div className="list" data-testid="hydoria-history">{rows.map((r) => r.node)}</div>
        : !error && <div className="card"><Empty icon="activity" title={tr('还没有交易')} /></div>}
    </>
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
function HydoriaAddNetwork({ onAdded }: { onAdded: (n: HydoriaNetwork) => void }) {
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
    <div className="net-form" data-testid="hydoria-add">
      <textarea rows={10} className="mono" aria-label={tr('网络配置 JSON')} disabled={busy} value={text} onChange={(e) => edit(e.target.value)} placeholder={JSON.stringify(LOCAL_TEMPLATE, null, 2)} data-testid="hydoria-config" />
      {parsed === null && text.trim() && <p className="err small">{tr('不是有效的 JSON')}</p>}
      {probe && <p className="warnc small" data-testid="hydoria-probe-result">{tr('{probe} 仅供核对；nativeAsset 须从官方配置填写。', { probe })}</p>}
      {failure && <GatewayAccess key={failure.url} url={failure.url} retry={failure.retry} />}
      <ErrorText error={err} />
      <div className="row wrap">
        <button className="ghost small" disabled={busy} onClick={() => edit(JSON.stringify(LOCAL_TEMPLATE, null, 2))}>{tr('填入本地链模板')}</button>
        <button className="ghost small" disabled={busy || !gatewayOf(parsed)} data-testid="hydoria-probe" onClick={() => run(async () => {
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
        <button className="primary" disabled={busy || !parsed} data-testid="hydoria-save" onClick={() => run(async () => {
          const n = await call<HydoriaNetwork>('hydoriaAddNetwork', { config: parsed });
          setText('');
          setProbe(undefined);
          onAdded(n);
        })}>{busy ? tr('正在连接并核对…') : tr('连接、核对并添加')}</button>
      </div>
    </div>
  );
}

/** 一行网络参数：名称、完整的值、复制 */
function Fact({ k, v, testid }: { k: string; v?: string | number; testid?: string }) {
  return <div className="fact"><dt>{k}</dt><dd className={v === undefined ? 'muted' : 'mono'} data-testid={testid}>{v ?? tr('未配置')}</dd>{v !== undefined && <CopyButton text={String(v)} />}</div>;
}

export function HydoriaDev({ data, adding, setAdding, onChanged, onAdded }: { data: HydoriaNetworksData; adding: boolean; setAdding: (v: boolean) => void; onChanged: () => void; onAdded: (n: HydoriaNetwork) => void }) {
  const [err, setErr] = useState<unknown>();
  const pickId = useId();
  const n = data.networks.find((x) => x.id === data.selected) ?? (data.networks.length === 1 ? data.networks[0] : undefined);
  const open = adding || !data.networks.length;
  const exportJson = n && JSON.stringify({ name: n.name, kind: n.kind, gateway: n.gateway, evmRpc: n.evmRpc, evmExplorer: n.evmExplorer, evmChainId: n.evmChainId, chainDomain: n.chainDomain, protocolDomain: n.protocolDomain, nativeAsset: n.nativeAsset }, null, 2);
  return (
    <div className="panels">
      {data.networks.length > 1 && <div className="acct-picker">
        <label htmlFor={pickId}>{tr('当前网络')}</label>
        <select id={pickId} value={data.selected ?? ''} onChange={(e) => {
          setErr(undefined);
          call('hydoriaSelect', { id: e.target.value }).then(onChanged, setErr);
        }}>
          {data.networks.map((x) => <option key={x.id} value={x.id}>{x.name} · {x.evmChainId}</option>)}
        </select>
      </div>}
      <ErrorText error={err} />
      {n && <Panel testid="hydoria-network" title={<>{n.name}{' '}<span className="badge test">{n.kind === 'mainnet' ? tr('主网') : n.kind === 'local' ? tr('本地链') : tr('测试网')}</span></>}
        desc={tr('钱包连接的地址和这条链的身份。身份值可与官方渠道核对。')} actions={<>
          <button className="ghost small" onClick={() => confirm(tr('删除网络“{name}”？已提交的记录保留。', { name: n.name })) && call('hydoriaRemoveNetwork', { id: n.id }).then(onChanged, setErr)}>{tr('删除')}</button>
          <button className="small" onClick={() => navigator.clipboard.writeText(exportJson!).then(() => toast(tr('已复制')))}><Icon name="copy" size={14} />{tr('复制配置 JSON')}</button>
        </>}>
        <dl className="facts">
          <Fact k={tr('网关')} v={n.gateway} />
          <Fact k="EVM RPC" v={n.evmRpc} />
          <Fact k={tr('EVM 链 ID')} v={n.evmChainId} />
        </dl>
        <dl className="facts">
          <Fact k="chainDomain" v={n.chainDomain} testid="pin-chainDomain" />
          <Fact k="protocolDomain" v={n.protocolDomain} />
          <Fact k="nativeAsset" v={n.nativeAsset} />
        </dl>
      </Panel>}
      <Panel title={tr('添加 Hydoria 网络')} desc={tr('粘贴官方网络配置 JSON。只用官方渠道的值。')}
        actions={data.networks.length > 0 && <button className="small" aria-expanded={open} onClick={() => setAdding(!adding)} data-testid="hydoria-add-toggle">{open ? tr('收起') : <><Icon name="plus" size={14} />{tr('添加网络##action')}</>}</button>}>
        {open && <HydoriaAddNetwork onAdded={(x) => { setAdding(false); onChanged(); onAdded(x); }} />}
      </Panel>
      <details className="list panel dev-guide">
        <summary>{tr('开发者接入')}<Icon name="chevronDown" size={16} /></summary>
        <section>
          <h4>{tr('EVM 域')}</h4>
          <p>{tr('DApp 用标准 EIP-1193 接口（window.ethereum）接入，和其他 EVM 链一样。只支持 EIP-1559（type 2）交易。配置了 EVM RPC 时，钱包会自动加入对应的 EVM 网络。')}</p>
        </section>
        <section>
          <h4>{tr('Native 账本')}</h4>
          <p>{tr('钱包用 EIP-712 签名 Hydoria Action，提交到网关，再按编号查询状态。')}</p>
          <dl className="facts">
            <div className="fact"><dt>{tr('签名域')}</dt><dd className="mono">{'{name:"Hydoria", version:"1", chainId, salt: chainDomain}'}</dd></div>
            <div className="fact"><dt>{tr('提交')}</dt><dd className="mono">/v3/lanes/native/actions</dd></div>
            <div className="fact"><dt>{tr('查询状态')}</dt><dd className="mono">{'/v3/actions/{id}'}</dd></div>
          </dl>
        </section>
        <section>
          <h4>{tr('编码')}</h4>
          <p>{tr('使用钱包内置的官方 TypeScript SDK。钱包会自己复算签名摘要，并在确认窗口独立解码。')}</p>
          <p className="muted">{tr('完整说明见仓库')}{' '}<span className="mono">{tr('docs/hydoria/接入指南.md')}</span></p>
        </section>
      </details>
    </div>
  );
}
