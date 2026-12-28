import { useEffect, useRef, useState } from 'react';
import { call, onEvent } from '@/lib/client';
import { formatUnits } from '@/lib/units';
import { ErrorText, useAsync } from '@/ui/components';
import { Icon } from '@/ui/icons';
import { CopyButton, QrCode, Skeleton, short } from '@/ui/kit';
import { originsOf } from './HydoriaView';
import { tr } from '@/lib/i18n';

const NETS = [
  ['bitcoin', tr('主网')],
  ['testnet', tr('测试网')],
  ['signet', 'Signet'],
  ['regtest', tr('Regtest（本地）')],
] as const;

interface Overview {
  config: { network: string; esploraUrl: string };
  balance: string;
  receive: { p2wpkh: string | null; p2tr: string | null };
  used: { address: string; kind: string; change: number; balance?: string }[];
}

export interface BtcConfig {
  network: string;
  esploraUrl: string;
}

export const BTC_NETS = NETS;

/** 账户菜单使用本机派生的链地址，不依赖索引服务。 */
export function BtcAccountAddress({ account }: { account: number }) {
  const r = useAsync<{ p2wpkh: string | null }>(() => call('btcReceive', { accountIndex: account }), [account]);
  useEffect(() => onEvent((e) => { if (e.event === 'btcAddresses') r.reload(); }), [r.reload]);
  return <span data-testid={`btc-account-address-${account}`} title={r.data?.p2wpkh ?? ''}>{r.data?.p2wpkh ? short(r.data.p2wpkh, 6) : '—'}</span>;
}

/**
 * 只在“可能是没有访问权限”时出现：请求根本没连上（不是索引服务回了 429、5xx 或超时），并且钱包没有该地址的访问权限。
 * 索引服务有回应就说明能访问，这时授权解决不了问题，不显示。
 */
function BtcAccess({ config, error: cause, reload }: { config: BtcConfig; error: unknown; reload: () => void }) {
  const [error, setError] = useState<unknown>();
  const origins = originsOf(config.esploraUrl);
  const granted = useAsync<boolean>(() => (origins.length ? chrome.permissions.contains({ origins }) : Promise.resolve(true)), [config.esploraUrl]);
  const unreachable = /Failed to fetch|NetworkError|Load failed/.test(String((cause as Error)?.message ?? cause));
  if (!unreachable || granted.data !== false) return null;
  return <div className="card" data-testid="btc-access">
    <p className="small muted">{tr('需要授权访问')}{' '}{new URL(config.esploraUrl).origin}</p>
    <button data-testid="btc-grant" onClick={() => {
      chrome.permissions.request({ origins }).then((ok) => { if (ok) { granted.reload(); reload(); } }, setError);
    }}>{tr('授权访问')}</button>
    <ErrorText error={error} />
  </div>;
}

/** 比特币资产（ADR-009：默认 P2WPKH；P2TR 标注量子暴露）。网络在顶部链选择器切换。 */
export function BtcAssets({ account, config, onConfig, compact }: { account: number; config: BtcConfig; onConfig: () => void; compact?: boolean }) {
  // 首次进入可用半分钟内的结果；之后的刷新（按钮、重试、授权后）都重新查
  const first = useRef(true);
  const ov = useAsync<Overview>(() => { const fresh = !first.current; first.current = false; return call('btcOverview', { accountIndex: account, fresh }); }, [account, config.network, config.esploraUrl]);
  const offline = useAsync<Record<string, string | null>>(() => call('btcReceive', { accountIndex: account }), [account, config.network]);
  const [esplora, setEsplora] = useState<string | null>(null);
  const [showTr, setShowTr] = useState(false);
  const [err, setErr] = useState<unknown>();
  return (
    <>
      <section className="hero btc">
        <div className="hero-top">
          <span className="token-ic" style={{ width: 30, height: 30, background: 'rgba(255,255,255,.2)' }}><Icon name="bitcoin" size={16} /></span>
          <div style={{ flex: 1 }}><div style={{ fontWeight: 620 }}>{tr('比特币 {0}', { 0: NETS.find(([k]) => k === config.network)?.[1] })}</div><div className="label">{tr('原生隔离见证 · BIP-84')}</div></div>
          <button className="icon-btn on-dark" onClick={ov.reload} title={tr('刷新')}><Icon name="refresh" size={17} className={ov.loading ? 'spin' : ''} /></button>
        </div>
        <div className="hero-body">
          <div className="label">{tr('余额')}</div>
          <div className="amount" data-testid="btc-balance">{ov.data ? <>{formatUnits(BigInt(ov.data.balance), 8)}{' '}<span className="sym">BTC</span></> : ov.loading ? <Skeleton w={160} h={34} style={{ opacity: .35 }} /> : '—'}</div>
          {ov.error ? <div className="warn-line">{tr('索引服务不可用，无法查询余额')}</div> : null}
        </div>
      </section>

      {!ov.data && offline.data?.p2wpkh && <div className="card">
        <h3>{tr('收款地址（本机推导，P2WPKH）')}</h3>
        <div className="receive-row">
          <QrCode text={offline.data.p2wpkh} size={compact ? 124 : 148} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="addr-box" style={{ textAlign: 'left', margin: '0 0 6px' }}><span className="mono" data-testid="btc-receive-offline">{offline.data.p2wpkh}</span></div>
            <div className="row"><CopyButton text={offline.data.p2wpkh} label={tr('复制')} className="small" /></div>
            <p className="warnc small">{tr('无法确认是否已用过，恢复连接后以刷新后的地址为准。')}</p>
          </div>
        </div>
      </div>}
      <ErrorText error={offline.error} />
      {ov.error ? <BtcAccess config={config} error={ov.error} reload={ov.reload} /> : null}
      {ov.error ? (
        <div className="card">
          <ErrorText error={ov.error} />
          <div className="small muted" data-testid="btc-index-hint">
            {/^ESPLORA_/.test(String((ov.error as Error)?.message ?? ''))
              ? <p>{tr('索引服务')}{' '}<span className="mono" style={{ overflowWrap: 'anywhere' }}>{config.esploraUrl}</span></p>
              : <p>{tr('连不上索引服务')}{' '}<span className="mono" style={{ overflowWrap: 'anywhere' }}>{config.esploraUrl}</span>{compact ? '' : config.network === 'regtest' ? tr('（可用 pnpm manual 启动）') : tr('，可在下方更换')}{tr('。')}</p>}
            <button className="small" onClick={ov.reload}><Icon name="refresh" size={14} />{tr('重试')}</button>
          </div>
        </div>
      ) : null}
      {ov.data && (
        <div className="card">
          <h3>{tr('收款')}</h3>
          <div className="receive-row">
            {ov.data.receive.p2wpkh && <QrCode text={ov.data.receive.p2wpkh} size={compact ? 124 : 148} />}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="muted small">{tr('P2WPKH 地址（推荐）')}</div>
              <div className="addr-box" style={{ textAlign: 'left', margin: '6px 0' }}><span className="mono" data-testid="btc-receive-p2wpkh">{ov.data.receive.p2wpkh}</span></div>
              <div className="row">{ov.data.receive.p2wpkh && <CopyButton text={ov.data.receive.p2wpkh} label={tr('复制')} className="small" />}</div>
              <p className="muted small">{tr('每次收款使用新地址；P2WPKH 地址在花费前不暴露公钥。')}</p>
            </div>
          </div>
          <label className="row"><input type="checkbox" checked={showTr} onChange={(e) => setShowTr(e.target.checked)} style={{ width: 'auto' }} />{' '}{tr('显示 Taproot（P2TR）地址')}</label>
          {showTr && (
            <div className="callout warn" style={{ display: 'block' }}>{tr('Taproot 地址直接暴露公钥，量子攻击下最先受威胁。非必要请用 P2WPKH。')}<p className="mono" data-testid="btc-receive-p2tr">{ov.data.receive.p2tr}</p>
            </div>
          )}
        </div>
      )}

      {ov.data && ov.data.used.length > 0 && (
        <div className="card">
          <h3>{tr('已使用的地址')}</h3>
          <table><tbody>
            {ov.data.used.map((u) => (
              <tr key={u.address}>
                <td className="mono small">{u.address}</td>
                <td className="small">{u.change ? tr('找零') : tr('收款')} · {u.kind === 'p2tr' ? <span className="warnc">{tr('P2TR（公钥已暴露）')}</span> : 'P2WPKH'}</td>
                <td className="mono small">{formatUnits(BigInt(u.balance ?? '0'), 8)}</td>
              </tr>
            ))}
          </tbody></table>
        </div>
      )}

      {/* 换索引服务会影响余额来源：只在完整页面改 */}
      {!compact && <div className="card">
        <h3>{tr('索引服务')}</h3>
        <div className="row wrap">
          <input value={esplora ?? config.esploraUrl} placeholder={tr('Esplora 地址（留空使用默认）')} onChange={(e) => setEsplora(e.target.value)} data-testid="btc-esplora" />
          <button disabled={esplora === null} data-testid="btc-save" onClick={async () => {
            try {
              await call('setBtcConfig', { config: { network: config.network, esploraUrl: esplora } });
              setEsplora(null);
              onConfig();
            } catch (x) { setErr(x); }
          }}>{tr('保存')}</button>
        </div>
        <p className="muted small">{tr('索引服务方能看到你查询的地址。')}</p>
        <ErrorText error={err} />
      </div>}
    </>
  );
}

/** 发送比特币：直接发送（确认窗口）、导出未签 PSBT、导入外部 PSBT。 */
export function BtcSend({ account, config, compact }: { account: number; config: BtcConfig; compact?: boolean }) {
  const fees = useAsync<{ slow: number; normal: number; fast: number }>(() => call('btcFees'), [config.network, config.esploraUrl]);
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [speed, setSpeed] = useState<'slow' | 'normal' | 'fast'>('normal');
  const [err, setErr] = useState<unknown>();
  const [msg, setMsg] = useState('');
  const [psbtOut, setPsbtOut] = useState('');
  return (
    <>
      <div className="card">
        <h3>{tr('发送比特币')}</h3>
        <label>{tr('收款地址')}</label>
        <input value={to} onChange={(e) => setTo(e.target.value)} placeholder={config.network === 'bitcoin' ? 'bc1…' : config.network === 'regtest' ? 'bcrt1…' : 'tb1…'} data-testid="btc-to" autoComplete="off" spellCheck={false} />
        <label>{tr('金额（BTC）')}</label>
        <input value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.0" inputMode="decimal" data-testid="btc-amount" />
        <label>{tr('手续费')}</label>
        <select value={speed} onChange={(e) => setSpeed(e.target.value as typeof speed)} data-testid="btc-fee">
          <option value="slow">{tr('慢（约 1 天）')}{fees.data ? tr(' · {slow} 聪/vB', { slow: fees.data.slow }) : ''}</option>
          <option value="normal">{tr('标准（约 1 小时）')}{fees.data ? tr(' · {normal} 聪/vB', { normal: fees.data.normal }) : ''}</option>
          <option value="fast">{tr('快（约 20 分钟）')}{fees.data ? tr(' · {fast} 聪/vB', { fast: fees.data.fast }) : ''}</option>
        </select>
        <div className="row" style={{ marginTop: 12 }}>
          <button className={compact ? 'primary large' : 'primary'} style={compact ? { flex: 1 } : undefined} disabled={!to || !amount} data-testid="btc-send" onClick={async () => {
            setErr(undefined);
            setMsg('');
            try {
              await call('proposeBtc', { accountIndex: account, to: to.trim(), amount: amount.trim(), feeRate: fees.data?.[speed] });
              setMsg(tr('已打开确认窗口，请在确认窗口核对后批准。'));
            } catch (x) { setErr(x); }
          }}>{tr('下一步：确认')}</button>
          {!compact && <button disabled={!to || !amount} data-testid="btc-psbt-export" onClick={async () => {
            setErr(undefined);
            setMsg('');
            try {
              const r = await call<{ psbt: string }>('btcExportPsbt', { accountIndex: account, to: to.trim(), amount: amount.trim(), feeRate: fees.data?.[speed] });
              setPsbtOut(r.psbt);
            } catch (x) { setErr(x); }
          }}>{tr('导出未签 PSBT')}</button>}
        </div>
        {psbtOut && (
          <>
            <label>{tr('未签 PSBT（base64，可交给其他钱包查看或签名；本钱包未签名）')}</label>
            <textarea readOnly value={psbtOut} rows={4} className="mono small" data-testid="btc-psbt-out" />
          </>
        )}
        {msg && <p className="okc small">{msg}</p>}
        <ErrorText error={err} />
      </div>
      {err ? <BtcAccess config={config} error={err} reload={() => { setErr(undefined); fees.reload(); }} /> : null}

      {!compact && <PsbtImport />}
    </>
  );
}

interface Exec {
  planId: string;
  status: string;
  signedPsbt?: string;
  hold?: boolean;
}

/** 导入外部 PSBT（所有输入须属于本钱包），经确认窗口批准后签名；可选择只返回已签 PSBT 不广播。 */
function PsbtImport() {
  const [text, setText] = useState('');
  const [broadcast, setBroadcast] = useState(false);
  const [planId, setPlanId] = useState('');
  const [ex, setEx] = useState<Exec | null>(null);
  const [err, setErr] = useState<unknown>();
  useEffect(() => {
    if (!planId) return;
    let stop = false;
    const tick = async () => {
      const h = await call<Exec[]>('history').catch(() => []);
      const e = h.find((x) => x.planId === planId);
      if (!stop && e?.hold && !e.signedPsbt) {
        try { e.signedPsbt = await call<string>('btcReadSigned', { planId }); }
        catch (err) { if (!stop) setErr(err); }
        if (!stop) setEx(e);
        return;
      }
      if (!stop) setEx(e ?? null);
      if (!stop && (!e || !['finalized', 'failed', 'dropped'].includes(e.status))) setTimeout(tick, 1500);
    };
    void tick();
    return () => {
      stop = true;
    };
  }, [planId]);
  return (
    <div className="card">
      <h3>{tr('导入 PSBT')}</h3>
      <p className="muted small">{tr('输入须全部属于本钱包（P2WPKH / P2TR）。')}</p>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} className="mono small" placeholder="cHNidP8B…" data-testid="btc-psbt-in" spellCheck={false} />
      <label className="row"><input type="checkbox" checked={broadcast} onChange={(e) => setBroadcast(e.target.checked)} style={{ width: 'auto' }} data-testid="btc-psbt-broadcast" />{' '}{tr('签名后立即广播（不勾选则只生成已签 PSBT）')}</label>
      <div className="row" style={{ marginTop: 8 }}>
        <button className="primary" disabled={!text.trim()} data-testid="btc-psbt-import" onClick={async () => {
          setErr(undefined);
          try {
            const r = await call<{ planId: string }>('btcImportPsbt', { psbt: text.trim(), broadcast });
            setEx(null);
            setPlanId(r.planId);
          } catch (x) { setErr(x); }
        }}>{tr('解析并确认')}</button>
      </div>
      <ErrorText error={err} />
      {planId && !ex && <p className="muted small">{tr('已打开确认窗口，请核对后批准。')}</p>}
      {ex?.signedPsbt && (
        <>
          <label>{tr('已签 PSBT（base64）')}</label>
          <textarea readOnly value={ex.signedPsbt} rows={4} className="mono small" data-testid="btc-psbt-signed" />
          {ex.hold && ex.status === 'signed' ? (
            <button data-testid="btc-psbt-broadcast-now" onClick={async () => {
              try {
                await call('btcBroadcast', { planId: ex.planId });
                setEx({ ...ex, hold: false });
              } catch (x) { setErr(x); }
            }}>{tr('广播这笔交易')}</button>
          ) : (
            <p className="small" data-testid="btc-psbt-status">{tr('状态：{status}', { status: ex.status })}</p>
          )}
        </>
      )}
    </div>
  );
}
