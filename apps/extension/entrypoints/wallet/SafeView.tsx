import { useFile, VerifyDownload, downloadJson as download } from '@/ui/files';
// 抗量子保险箱界面（ADR-006 修订 2「钱包交互」）。
// 设计原则：每一屏先说“现在是什么状态、下一步做什么”，再给按钮；术语用通俗中文，并可展开解释。
import { useEffect, useState, type ReactNode } from 'react';
import { BUILTIN_NETWORKS } from '@/lib/networks';
import { decodeCall } from '@/lib/abi';
import { call, onEvent } from '@/lib/client';
import type { Token, Vault, VaultMember } from '@/lib/types';
import { formatUnits } from '@/lib/units';
import { vaultRecoverySteps } from '@/lib/vault-recovery';
import { Address, ErrorText, describeError, useAsync } from '@/ui/components';
import { Icon } from '@/ui/icons';
import { Switch, short, toast } from '@/ui/kit';
import type { WalletState } from './App';
import { tr } from '@/lib/i18n';

export interface ProposalView {
  id: string;
  vault: string;
  networkId: string;
  chainId: number;
  tx: { to: string; value: string; data: string; operation: number; nonce: string };
  signers: string[];
  status: 'collecting' | 'executing' | 'executed' | 'failed';
  note?: string;
  createdAt: number;
  unverified?: boolean;
  rebroadcastHeld?: string;
  execTxHash?: string;
  service?: { synced: boolean; at: number; error?: string };
  requestedBy?: { kind: string; origin?: string };
}

export interface SafeListData {
  vaults: Vault[];
  proposals: ProposalView[];
  supportedChains: number[];
  tokens?: Token[];
}

const ZERO_ADDR = '0x0000000000000000000000000000000000000000';
const same = (a?: string, b?: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

/** 提案金额的可读描述：原生币按 18 位；代币转账按钱包代币列表的符号与小数位（不在列表里的按最小单位并提示）。 */
function proposalAmount(p: ProposalView, tokens: Token[] = []): { text: string; payee: string; token?: string } {
  const c = decodeCall(p.tx.data);
  if (c.kind === 'erc20-transfer') {
    const t = tokens.find((x) => x.networkId === p.networkId && same(x.address, p.tx.to));
    return { text: t ? `${formatUnits(c.amount, t.decimals)} ${t.symbol}` : tr('{0}（未添加代币的最小单位）', { 0: c.amount.toString() }), payee: c.to, token: p.tx.to };
  }
  return { text: `${formatUnits(BigInt(p.tx.value), 18)} ETH`, payee: p.tx.to };
}

/** 付款资产：原生币或钱包代币。 */
interface Asset {
  address: string;
  symbol: string;
  decimals: number;
  balance: string | null;
}

function assetsOf(data?: Status): Asset[] {
  if (!data) return [];
  return [{ address: ZERO_ADDR, symbol: 'ETH', decimals: 18, balance: data.balance }, ...(data.tokenBalances ?? [])];
}

function AssetSelect({ assets, value, onChange, testid }: { assets: Asset[]; value: string; onChange: (a: string) => void; testid: string }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} data-testid={testid}>
      {assets.map((a) => <option key={a.address} value={a.address}>{a.symbol}{a.balance !== null ? tr('（保险箱有 {0}）', { 0: formatUnits(BigInt(a.balance), a.decimals, 6) }) : ''}</option>)}
    </select>
  );
}

export type VaultNav = (tab: 'vault' | 'vsend' | 'pending' | 'members') => void;



function PayerSelect({ state, value, onChange, testid }: { state: WalletState; value: number; onChange: (n: number) => void; testid: string }) {
  return (
    <select value={value} onChange={(e) => onChange(Number(e.target.value))} data-testid={testid} style={{ width: 'auto' }}>
      {state.accounts.map((a) => <option key={a.index} value={a.index}>{a.label} · {a.address.slice(0, 6)}…{a.address.slice(-4)}</option>)}
    </select>
  );
}

function useBusy() {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>();
  const [msg, setMsg] = useState('');
  const run = async (fn: () => Promise<string | void>) => {
    setBusy(true);
    setErr(undefined);
    setMsg('');
    try {
      const m = await fn();
      if (m) setMsg(m);
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };
  return { busy, err, msg, run };
}

// ---------------------------------------------------------------------------
// 通用小组件：步骤条、成员图、术语、提示
// ---------------------------------------------------------------------------

/** 横向步骤条。current 从 0 开始；done 之前的步骤打勾。 */
function Stepper({ steps, current, done = current }: { steps: string[]; current: number; done?: number }) {
  return (
    <ol className="stepper">
      {steps.map((s, i) => (
        <li key={s} className={i < done ? 'done' : i === current ? 'on' : ''}>
          <span className="dot">{i < done ? '✓' : i + 1}</span>
          <span className="lbl">{s}</span>
        </li>
      ))}
    </ol>
  );
}

/** “下一步”提示框：每屏最重要的一句话。 */
function Next({ children, tone = 'info', testid }: { children: ReactNode; tone?: 'info' | 'ok' | 'warn'; testid?: string }) {
  return <div className={`next ${tone}`} data-testid={testid}><b>{tone === 'ok' ? '✓ ' : tone === 'warn' ? '! ' : '→ '}</b>{children}</div>;
}

const GLOSSARY: [string, string][] = [
  [tr('保险箱'), tr('基于 Safe 的多签账户，凑够门限签名才能动用。')],
  [tr('成员'), tr('能为保险箱签名的一把钥匙：你的另一台设备、离线备用钥匙或他人的钱包。')],
  [tr('门限'), tr('只支持 2/3、2/4、3/4。全员签名一丢钥匙就锁死，所以不支持。')],
  ['ML-DSA', tr('NIST 抗量子签名标准（FIPS 204）。')],
  [tr('混合 / 纯'), tr('混合要 ECDSA 和 ML-DSA 都对；纯只用 ML-DSA。')],
  [tr('待签包'), tr('交易和已有签名，只含公开信息，可以任意方式传递。')],
  [tr('成员地址'), tr('成员在链上的验签合约，Safe 网页里显示的就是它。不要向它转账。')],
  [tr('成员指纹'), tr('成员公钥的短编号，核对身份时读它。')],
  [tr('交易指纹'), tr('确认窗口里这笔交易内容的编号，和成员指纹无关。')],
];

/** 一行地址：完整显示、可复制，可选在区块浏览器打开。 */
function AddrLine({ value, explorer, testid }: { value: string; explorer?: string; testid?: string }) {
  return (
    <span className="addr-line">
      <span className="mono small" data-testid={testid}>{value}</span>
      <button className="icon-btn" title={tr('复制')} onClick={async () => { await navigator.clipboard.writeText(value).catch(() => {}); toast(tr('已复制')); }}><Icon name="copy" size={13} /></button>
      {explorer && <a className="icon-btn" title={tr('在区块浏览器查看')} href={`${explorer}/address/${value}`} target="_blank" rel="noreferrer noopener"><Icon name="external" size={13} /></a>}
    </span>
  );
}

/**
 * “我在这个保险箱里是谁”：把普通账户、成员密钥（指纹）、Safe 上的成员地址（适配器）和保险箱地址串成一条链，
 * 每个地址都能复制、在浏览器或 Safe 网页上对照。
 */
function MyIdentity({ v, state, account, data }: { v: Vault; state: WalletState; account: number; data: Status }) {
  const explorer = state.networks.find((n) => n.id === v.networkId)?.explorerUrl;
  const acc = state.accounts.find((a) => a.index === account) ?? state.accounts[0];
  const mine = v.members.filter((m) => m.ownerIndex !== undefined);
  const membersUrl = data.service?.membersUrl;
  return (
    <div className="card identity" data-testid="vault-identity">
      <h3>{tr('我在这个保险箱里的身份')}</h3>
      <ol className="id-chain">
        <li>
          <div className="id-k">{tr('① 我的普通账户（当前选中）')}</div>
          {acc && <div><b>{acc.label}</b> <AddrLine value={acc.address} explorer={explorer} testid="vault-id-account" /></div>}
          <div className="small muted">{tr('付手续费用，不是成员。')}</div>
        </li>
        {mine.length === 0 && (
          <li>
            <div className="id-k">{tr('② 我的成员密钥')}</div>
            <div className="small warnc" data-testid="vault-id-none">{tr('本钱包不是成员，只能查看和执行。')}</div>
          </li>
        )}
        {mine.map((m) => (
          <li key={m.adapter} data-testid="vault-id-member" data-role={m.role}>
            <div className="id-k">{tr('② 我的成员密钥 · 成员 {role}', { role: m.role })}{mine.length > 1 ? tr('（{0}）', { 0: memberTitle(m) }) : ''}</div>
            <div>{tr('指纹')}{' '}<b className="mono" data-testid="vault-id-fingerprint">{m.fingerprint}</b></div>
            <div className="id-arrow small muted">↓</div>
            <div className="id-k">{tr('③ 我在 Safe 上的成员地址（验证合约）')}</div>
            <div><AddrLine value={m.adapter} explorer={explorer} testid="vault-id-adapter" /></div>
            <div className="small muted">{m.hybrid ? tr('混合签名') : tr('纯 ML-DSA')} · <b className="warnc">{tr('不要向它转账')}</b></div>
          </li>
        ))}
        <li>
          <div className="id-k">{tr('④ 所属保险箱（资产存放地址）')}</div>
          <div><b>{v.label}</b> <AddrLine value={v.address} explorer={explorer} testid="vault-id-vault" /></div>
          <div className="small muted">{tr('{threshold}/{length} 签名动用', { threshold: v.threshold, length: v.members.length })}</div>
        </li>
      </ol>
      {(data.service?.webUrl || membersUrl) && (
        <div className="row" style={{ marginTop: 8 }}>
          {membersUrl && <a className="btn small" href={membersUrl} target="_blank" rel="noreferrer noopener" data-testid="vault-id-safe-members"><Icon name="external" size={14} />{tr('在 Safe 网页对照成员')}</a>}
          {data.service?.webUrl && <a className="btn small ghost" href={data.service.webUrl} target="_blank" rel="noreferrer noopener">{tr('打开 Safe 保险箱页')}</a>}
        </div>
      )}
    </div>
  );
}

function Glossary({ open = false }: { open?: boolean }) {
  return (
    <details className="card glossary" open={open}>
      <summary><b>{tr('术语')}</b></summary>
      <dl>
        {GLOSSARY.map(([k, v]) => (
          <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
        ))}
      </dl>
    </details>
  );
}

function memberTitle(m: { role: string; ownerIndex?: number }) {
  const r = m.role.replace('′', '');
  if (m.ownerIndex !== undefined) return r === 'A' ? tr('本机') : tr('本机兼任（测试）');
  return r === 'A' ? tr('创建者的设备') : r === 'B' ? tr('成员 B 的钱包') : r === 'C' ? tr('恢复助记词') : r === 'D' ? tr('成员 D 的钱包') : tr('成员');
}

function memberIcon(m: { role: string; ownerIndex?: number }) {
  const r = m.role.replace('′', '');
  return m.ownerIndex !== undefined ? '💻' : r === 'C' ? '📝' : '📱';
}

/** 成员图：三位成员 + 中间的门限锁。signers 给出时，已签成员高亮。 */
function MemberDiagram({ members, threshold, signers }: { members: VaultMember[]; threshold: number; signers?: string[] }) {
  const signed = (m: VaultMember) => !!signers?.some((s) => s.toLowerCase() === m.adapter.toLowerCase());
  return (
    <div className="members-diagram">
      <div className="lock">
        <div className="big">{signers ? `${Math.min(signers.length, threshold)}/${threshold}` : `${threshold}/${members.length}`}</div>
        <div className="small muted">{signers ? tr('已收集签名') : threshold === members.length ? tr('{threshold} 人全部签名', { threshold }) : tr('任意 {threshold} 人签名', { threshold })}</div>
      </div>
      {members.map((m) => (
        <div key={m.adapter} className={`member ${m.ownerIndex !== undefined ? 'mine' : ''} ${signers ? (signed(m) ? 'signed' : 'unsigned') : ''}`}>
          <div className="icon">{memberIcon(m)}</div>
          <div><b>{m.role}</b> · {memberTitle(m)}</div>
          <div className="small muted">{m.hybrid ? tr('ECDSA + ML-DSA（混合）') : tr('ML-DSA（纯抗量子）')}</div>
          <div className="small mono muted">{tr('指纹 {fingerprint}', { fingerprint: m.fingerprint })}</div>
          <div className="small muted" title={tr('Safe 网页成员列表里显示的地址：{adapter}', { adapter: m.adapter })} data-testid="vault-member-adapter">{tr('Safe 成员地址')}{' '}<span className="mono">{short(m.adapter, 4)}</span>
            <button className="icon-btn" title={tr('复制 Safe 成员地址')} onClick={async () => { await navigator.clipboard.writeText(m.adapter).catch(() => {}); toast(tr('Safe 成员地址已复制')); }}><Icon name="copy" size={12} /></button>
          </div>
          {signers && <div className={`small ${signed(m) ? 'okc' : 'muted'}`}>{signed(m) ? tr('✓ 已签名') : tr('未签名')}</div>}
        </div>
      ))}
    </div>
  );
}

/** 允许的组合（与后台 ALLOWED_THRESHOLDS、Rust threshold_allowed 一致）：2/3、2/4、3/4。 */
const ALLOWED: Record<number, number[]> = { 3: [2], 4: [2, 3] };
const THRESHOLD_TEXT: Record<string, { title: string; desc: string }> = {
  '2/3': { title: tr('任意 2 人'), desc: tr('可丢 1 把（丢 2 把锁死）；被盗 2 把才能动钱') },
  '2/4': { title: tr('任意 2 人'), desc: tr('可丢 2 把（丢 3 把锁死）；被盗 2 把就能动钱') },
  '3/4': { title: tr('任意 3 人'), desc: tr('可丢 1 把（丢 2 把锁死）；被盗 3 把才能动钱') },
};

/** 门限选择：每个选项说清楚“需要几人、丢钥匙会怎样”。 */
function ThresholdPicker({ value, onChange, members, current }: { value: number; onChange: (n: number) => void; members: number; current?: number }) {
  return (
    <div className="choice">
      {(ALLOWED[members] ?? []).map((n) => {
        const o = THRESHOLD_TEXT[`${n}/${members}`]!;
        const k = n;
        return (
          <label key={k} className={`choice-card ${value === n ? 'on' : ''}`}>
            <input type="radio" name="threshold" checked={value === n} onChange={() => onChange(n)} data-testid={`vault-threshold-${n}`} />
            <b>{n}/{members} · {o.title}{current === n ? tr('（当前）') : ''}</b>
            <span className="small muted">{o.desc}</span>
          </label>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 创建与加入
// ---------------------------------------------------------------------------

export function VaultSetup({ state, onCreated }: { state: WalletState; onCreated: (address: string) => void }) {
  const supported = useAsync<SafeListData>(() => call('safeList'), []);
  const [mode, setMode] = useState<'' | 'create' | 'join' | 'keygen'>('');
  const net = state.networks.find((n) => n.id === state.settings.networkId);
  const ok = !!net && !!supported.data?.supportedChains.includes(net.chainId);
  return (
    <>
      <div className="card intro">
        <h2>{tr('抗量子保险箱')}</h2>
        <p className="muted">{tr('多台设备共同签名才能动用的链上保险箱，签名用抗量子算法 ML-DSA。丢一台设备不丢钱，被盗一台也偷不走。')}</p>
        {!mode && (
          <div className="choice">
            <button className={`choice-card ${ok ? '' : 'blocked'}`} onClick={() => (ok ? setMode('create') : document.getElementById('vault-unsupported')?.scrollIntoView({ behavior: 'smooth', block: 'center' }))} data-testid="vault-choose-create" aria-disabled={!ok}>
              <span className="big">＋</span>
              <b>{tr('创建新的保险箱')}</b>
              <span className="small muted">{tr('本机为成员 A，粘贴其他成员公钥')}</span>
              {!ok && supported.data && <span className="small warnc">{tr('当前网络不支持，见下方')}</span>}
            </button>
            <button className="choice-card" onClick={() => setMode('join')} data-testid="vault-choose-join">
              <span className="big">⇄</span>
              <b>{tr('加入 / 打开已有的保险箱')}</b>
              <span className="small muted">{tr('导出成员公钥，或导入待签包')}</span>
            </button>
          </div>
        )}
        {!mode && <p className="small muted" style={{ marginTop: 10 }}><button className="linkish" onClick={() => setMode('keygen')} data-testid="vault-choose-keygen">{tr('生成离线备用钥匙')}</button></p>}
        {!ok && supported.data && <Unsupported state={state} chains={supported.data.supportedChains} />}
      </div>
      {mode && <button className="small" onClick={() => setMode('')}>{tr('← 返回选择')}</button>}
      {mode === 'create' && ok && <CreateWizard state={state} onCreated={onCreated} />}
      {mode === 'join' && <JoinGuide onDone={onCreated} />}
      {mode === 'keygen' && <MemberKeygen />}
      <Glossary />
    </>
  );
}

const LOCAL_RPC = 'http://127.0.0.1:8545';

/** 当前网络还没有部署保险箱基础合约：说明原因，并给出一键切换或添加本地测试链。 */
function Unsupported({ state, chains }: { state: WalletState; chains: number[] }) {
  const net = state.networks.find((n) => n.id === state.settings.networkId);
  const ready = state.networks.filter((n) => chains.includes(n.chainId));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>();
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setErr(undefined);
    try { await fn(); } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  return (
    <div className="callout warn" id="vault-unsupported" data-testid="vault-unsupported" style={{ display: 'block', marginTop: 14 }}>
      <div className="small" style={{ margin: '0 0 10px' }}>{tr('「{name}」还没有部署保险箱合约。支持的链 ID：', { name: net?.name })}{chains.join(tr('、'))}{tr('。')}
      </div>
      {ready.length > 0 ? (
        <div className="row wrap">
          {ready.map((n) => (
            <button key={n.id} className="primary small" disabled={busy} data-testid="vault-switch-supported" onClick={() => run(async () => { await call('setNetwork', { networkId: n.id }); })}>{tr('切换到「{name}」并创建', { name: n.name })}</button>
          ))}
        </div>
      ) : (
        <>
          <div className="small" style={{ color: 'var(--text-2)', marginBottom: 8 }}>{tr('先运行')}{' '}<code>pnpm manual</code>{' '}{tr('启动本地测试链。')}</div>
          <button className="primary small" disabled={busy} data-testid="vault-add-local" onClick={() => run(async () => {
            const n = await call<{ id: string }>('addNetwork', { network: { name: tr('本地测试链'), rpcUrl: LOCAL_RPC, chainId: 31337, nativeSymbol: 'ETH', testnet: true } });
            await call('setNetwork', { networkId: n.id });
          })}>{busy ? tr('正在连接…') : tr('添加并切换到本地测试链')}</button>
        </>
      )}
      {err ? <p className="err small" role="alert">{tr('连不上 {LOCAL_RPC}：请确认 pnpm manual 正在运行。（{1}）', { LOCAL_RPC, 1: describeError(err) })}</p> : null}
    </div>
  );
}

type MemberSlot = 'B' | 'C' | 'D';
interface MemberState { text: string; info?: { fingerprint: string; ecdsa: string }; local: boolean }

/** 一位外部成员的公钥：粘贴或选文件 → 核对 → 显示指纹；测试网可本机兼任。 */
function MemberKeyInput({ slot, value, onChange, testnet, networkId, others }: { slot: MemberSlot; value: MemberState; onChange: (v: MemberState) => void; testnet: boolean; networkId: string; others: MemberState[] }) {
  const { busy, err, run } = useBusy();
  const file = useFile(40_000, text => onChange({ text, local: false }));
  const k = slot.toLowerCase();
  const dup = !!value.info && others.some((o) => !!o.info && value.info!.ecdsa.toLowerCase() === o.info.ecdsa.toLowerCase());
  return (
    <div className={`member-input ${value.info ? 'ok' : ''}`} data-testid={`vault-slot-${k}`}>
      <div className="row" style={{ marginBottom: 6 }}>
        <span className="member-badge">{slot}</span>
        <b>{tr('成员 {slot} 的公钥', { slot })}</b>
        <span className="spacer" />
        {value.info && <span className="pill ok small"><Icon name="check" size={13} />{tr('已核对')}</span>}
      </div>
      {!value.local ? (
        <>
          <textarea rows={3} value={value.text} onChange={(e) => file.edit(e.target.value)} data-testid={`vault-member-${k}`} spellCheck={false} placeholder={tr('粘贴对方导出的成员公钥 {"type":"pqw-safe-member", …}')} />
          <div className="row" style={{ marginTop: 8 }}>
            <button className="small" disabled={busy || !value.text.trim()} onClick={() => run(async () => { onChange({ ...value, info: await call('safeParseMember', { text: value.text }) }); })} data-testid={`vault-parse-${k}`}>{tr('核对')}</button>
            <label className="small file-btn" style={{ margin: 0 }}>
              <input {...file.input} disabled={busy} hidden />{file.error}
              <span className="linkish">{tr('从文件导入')}</span>
            </label>
            {testnet && <button className="small ghost" disabled={busy} data-testid={`vault-${k}-local`} onClick={() => run(async () => { const r = await call<{ fingerprint: string; ecdsa: string }>('safeLocalTestMember', { networkId, slot }); onChange({ text: '', local: true, info: r }); })}>{tr('本机兼任（仅测试网）')}</button>}
          </div>
        </>
      ) : (
        <div className="row small">
          <span>{tr('本机兼任成员 {slot}（仅测试）', { slot })}</span>
          <span className="spacer" />
          <button className="small ghost" onClick={() => onChange({ text: '', local: false })}>{tr('改为粘贴公钥')}</button>
        </div>
      )}
      {value.info && (
        <p className="small" style={{ marginTop: 6 }}>{tr('指纹')}{' '}<b className="mono fp" data-testid={`vault-${k}-fp`}>{value.info.fingerprint}</b>{value.local ? '' : tr(' ← 与对方核对')}
        </p>
      )}
      {dup && <p className="small badc">{tr('与另一位成员重复')}</p>}
      <ErrorText error={err} />
    </div>
  );
}

function CreateWizard({ state, onCreated }: { state: WalletState; onCreated: (address: string) => void }) {
  const [step, setStep] = useState(1);
  const [label, setLabel] = useState('');
  const [b, setB] = useState<MemberState>({ text: '', local: false });
  const [c, setC] = useState<MemberState>({ text: '', local: false });
  const [four, setFour] = useState(false);
  const [dm, setDm] = useState<MemberState>({ text: '', local: false });
  const net = state.networks.find((n) => n.id === state.settings.networkId);
  const testnet = !!net && (net.chainId === 31337 || BUILTIN_NETWORKS.some((b) => b.testnet && b.chainId === net.chainId));
  const [payer, setPayer] = useState(0);
  const [threshold, setThreshold] = useState(2);
  const { busy, err, msg, run } = useBusy();
  const picked = four ? [b, c, dm] : [b, c];
  const keys = picked.map((x) => x.info?.ecdsa.toLowerCase());
  const same = new Set(keys).size !== keys.length;
  const membersOk = picked.every((x) => !!x.info) && !same;
  const n = picked.length + 1;
  const thresholdOk = (ALLOWED[n] ?? []).includes(threshold);
  const who = (m: MemberState) => (m.local ? tr('本机兼任（测试）') : tr('指纹 {0}', { 0: m.info?.fingerprint ?? '' }));
  return (
    <div className="card" data-testid="vault-wizard">
      <h3>{tr('创建保险箱')}</h3>
      <Stepper steps={[tr('起名'), tr('其他成员的公钥'), tr('门限与部署')]} current={step - 1} />
      {step === 1 && (
        <>
          <Next>{tr('起个名字（只存本机）。本机是成员 A。')}</Next>
          <label>{tr('名称')}</label>
          <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder={tr('例如：家庭储蓄')} data-testid="vault-label" />
          <div className="row" style={{ marginTop: 12 }}><span className="spacer" /><button className="primary" onClick={() => setStep(2)} data-testid="vault-next">{tr('下一步')}</button></div>
        </>
      )}
      {step === 2 && (
        <>
          <Next>{tr('粘贴其他成员的公钥，点“核对”，并和对方')}<b>{tr('确认指纹一致')}</b>{tr('。')}</Next>
          <div className="member-inputs">
            <div className="member-input ok self">
              <div className="row"><span className="member-badge">A</span><b>{tr('本机')}</b><span className="spacer" /><span className="small muted">{tr('自动生成，无需操作')}</span></div>
            </div>
            <MemberKeyInput slot="B" value={b} onChange={setB} testnet={testnet} networkId={state.settings.networkId} others={four ? [c, dm] : [c]} />
            <MemberKeyInput slot="C" value={c} onChange={setC} testnet={testnet} networkId={state.settings.networkId} others={four ? [b, dm] : [b]} />
            {four && <MemberKeyInput slot="D" value={dm} onChange={setDm} testnet={testnet} networkId={state.settings.networkId} others={[b, c]} />}
          </div>
          <label className="row small" style={{ marginTop: 8 }}>
            <input type="checkbox" checked={four} onChange={(e) => { setFour(e.target.checked); setThreshold(2); }} data-testid="vault-four" style={{ width: 'auto' }} />
            <span>{tr('再加一位成员 D（共 4 人，可选 2/4 或 3/4）')}</span>
          </label>
          <div className="row" style={{ marginTop: 12 }}>
            <button onClick={() => setStep(1)}>{tr('上一步')}</button>
            <span className="spacer" />
            <button className="primary" disabled={!membersOk} onClick={() => setStep(3)} data-testid="vault-next">{picked.every((x) => x.local) ? tr('下一步') : tr('指纹一致，下一步')}</button>
          </div>
        </>
      )}
      {step === 3 && membersOk && (
        <>
          <Next>{tr('选择门限后部署：最多 {0} 笔交易，逐一在确认窗口批准。', { 0: n + 1 })}</Next>
          <label>{tr('门限：每笔交易需要几位成员签名')}</label>
          <ThresholdPicker value={threshold} onChange={setThreshold} members={n} />
          <label>{tr('用哪个普通账户付部署的手续费（gas）')}</label>
          <PayerSelect state={state} value={payer} onChange={setPayer} testid="vault-payer" />
          <p className="small">{tr('将创建：')}<b data-testid="vault-summary">{tr('{threshold}/{n} 保险箱', { threshold, n })}</b>{tr('（成员 A 本机；B {0}；C {1}', { 0: who(b), 1: who(c) })}{four ? tr('；D {0}', { 0: who(dm) }) : null}{tr('），任意 {threshold} 人签名即可动用。', { threshold })}</p>
          <div className="row" style={{ marginTop: 12 }}>
            <button onClick={() => setStep(2)}>{tr('上一步')}</button>
            <span className="spacer" />
            <button className="primary" disabled={busy || !thresholdOk} data-testid="vault-deploy" onClick={() => run(async () => {
              const v: Vault = await call('safePrepare', { networkId: state.settings.networkId, label, memberB: b.text, memberBLocal: b.local, memberC: c.text, memberCLocal: c.local, ...(four ? { memberD: dm.text, memberDLocal: dm.local } : {}), payerIndex: payer, threshold });
              await call('safeDeploy', { vault: v.address, payerIndex: payer });
              onCreated(v.address);
            })}>{busy ? tr('正在准备…') : tr('部署保险箱')}</button>
          </div>
        </>
      )}
      {msg && <p className="okc small">{msg}</p>}
      <ErrorText error={err} />
    </div>
  );
}

/** 独立工具：生成一把新的成员密钥（例如写在纸上的备用钥匙），得到可粘贴进向导的公钥。 */
function MemberKeygen() {
  const [rec, setRec] = useState<{ mnemonic: string; fingerprint: string; text: string }>();
  const [shown, setShown] = useState(false);
  const { busy, err, run } = useBusy();
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => setShown(false), 60_000);
    const hide = () => { if (document.hidden) setShown(false); };
    document.addEventListener('visibilitychange', hide);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', hide); };
  }, [shown]);
  const words = rec?.mnemonic.split(' ') ?? [];
  return (
    <div className="card" data-testid="vault-keygen">
      <h3>{tr('生成成员密钥')}</h3>
      <Next>{tr('生成离线备用钥匙：公钥贴进创建向导，助记词抄在纸上保管。')}</Next>
      {!rec ? (
        <button className="primary" disabled={busy} onClick={() => run(async () => setRec(await call('safeRecoveryMember')))} data-testid="vault-keygen-go">{tr('生成新的成员密钥')}</button>
      ) : (
        <>
          <label>{tr('成员公钥（粘贴到创建向导）')}</label>
          <textarea readOnly rows={3} value={rec.text} data-testid="vault-keygen-text" />
          <div className="row">
            <span className="small">{tr('指纹')}{' '}<b className="mono fp" data-testid="vault-keygen-fp">{rec.fingerprint}</b></span>
            <span className="spacer" />
            <button className="small" onClick={() => { void navigator.clipboard.writeText(rec.text); toast(tr('已复制成员公钥')); }}>{tr('复制公钥')}</button>
            <button className="small" onClick={() => download(`pqw-member-${rec.fingerprint}.json`, rec.text)}>{tr('保存为文件')}</button>
          </div>
          <label>{tr('助记词（私钥，只显示这一次，本机不保存）')}</label>
          {shown ? (
            <>
              <ol className="mnemonic mono words" data-testid="vault-keygen-mnemonic">{words.map((w, i) => <li key={i}>{w}</li>)}</ol>
              <p className="warnc small">{tr('用纸笔抄下，不要拍照或存网盘。离开后无法再查看。')}</p>
            </>
          ) : (
            <button className="small" onClick={() => setShown(true)} data-testid="vault-keygen-show">{tr('显示助记词（确认周围无人）')}</button>
          )}
        </>
      )}
      <ErrorText error={err} />
    </div>
  );
}

function JoinGuide({ onDone }: { onDone: (vault: string) => void }) {
  const [r, setR] = useState<{ index: number; fingerprint: string; text: string }>();
  const { busy, err, run } = useBusy();
  return (
    <>
      <div className="card">
        <h3>{tr('① 导出我的成员公钥')}</h3>
        <Next>{tr('把成员公钥发给创建者，核对时把指纹读给对方。')}</Next>
        <button disabled={busy} onClick={() => run(async () => setR(await call('safeMemberExport')))} data-testid="vault-member-export">{tr('导出我的成员公钥')}</button>
        {r && (
          <>
            <p className="small">{tr('指纹')}{' '}<b className="mono fp" data-testid="vault-my-fp">{r.fingerprint}</b>{tr('（成员序号 {index}）', { index: r.index })}</p>
            <textarea readOnly rows={4} value={r.text} data-testid="vault-member-text" />
            <div className="row">
              <button className="small" onClick={() => navigator.clipboard.writeText(r.text)}>{tr('复制')}</button>
              <button className="small" onClick={() => download(`pqw-member-${r.fingerprint}.json`, r.text)}>{tr('保存为文件')}</button>
            </div>
          </>
        )}
        <ErrorText error={err} />
      </div>
      <div className="card">
        <h3>{tr('② 等创建者部署，然后导入第一份待签包')}</h3>
        <p className="small muted">{tr('收到待签包后在下面导入。')}</p>
        <ImportPackage onDone={onDone} />
      </div>
    </>
  );
}

/** 保险箱信息（恢复用）：全是公开信息，和恢复助记词放在一起保存（整体审计 LK-07）。 */
function VaultBackup({ address, required, changed, onDone }: { address: string; required?: boolean; changed?: boolean; onDone?: () => void }) {
  const [text, setText] = useState('');
  const [saved, setSaved] = useState(false);
  const [revision, setRevision] = useState('');
  const { busy, err, run } = useBusy();
  const save = () => run(async () => {
    setSaved(false);
    setText('');
    const { text: t, revision } = await call('safeExportVault', { vault: address });
    setRevision(revision);
    setText(t);
    download(`pqw-vault-${address.slice(2, 10)}.json`, t);

  });
  return (
    <div className={`card ${required ? 'warn' : ''}`} data-testid={required ? 'vault-backup-required' : 'vault-backup'}>
      <h3>{required ? (changed ? tr('成员已变更，请重新备份') : tr('先备份，再存入资产')) : tr('备份（换设备恢复用）')}</h3>
      <p className="small muted">{tr('换设备时用这个文件加助记词恢复。只含公钥，不含私钥。')}{changed ? tr('旧备份已作废。') : ''}</p>
      <div className="row">
        <button className={required ? 'primary' : 'small'} disabled={busy} data-testid="vault-backup-export" onClick={save}>{tr('保存备份文件')}</button>
        {text && <button className="small" onClick={() => navigator.clipboard.writeText(text)}>{tr('复制')}</button>}
        {required && <button disabled={busy || !saved} data-testid="vault-backup-done" onClick={() => run(async () => { await call('safeBackupDone', { vault: address, revision }); onDone?.(); })}>{tr('已和助记词放在一起保存')}</button>}
      </div>
      {text && <VerifyDownload text={text} onVerified={setSaved} />}
      <details className="small" data-testid="vault-recovery-steps">
        <summary>{tr('恢复步骤')}</summary>
        <ul style={{ listStyle: 'none', paddingLeft: 0 }}>{vaultRecoverySteps().map((s) => <li key={s}>{s}</li>)}</ul>
      </details>
      {text && <textarea readOnly rows={3} value={text} data-testid="vault-backup-text" />}
      <ErrorText error={err} />
    </div>
  );
}

function ImportPackage({ onDone, compact }: { onDone: (vault: string) => void; compact?: boolean }) {
  const [text, setText] = useState('');
  const file = useFile(800_000, setText);
  const { busy, err, msg, run } = useBusy();
  return (
    <div className={compact ? '' : 'import'}>
      <textarea rows={3} value={text} onChange={(e) => file.edit(e.target.value)} data-testid="vault-import-text" spellCheck={false} placeholder={tr('粘贴另一位成员发来的待签包，或保存的保险箱信息')} />
      <div className="row">
        <input {...file.input} disabled={busy} style={{ width: 'auto', border: 'none' }} />{file.error}
        <span className="spacer" />
        <button className="primary" style={{ whiteSpace: 'nowrap' }} disabled={busy || !text} data-testid="vault-import" onClick={() => run(async () => {
          const r = await call('safeImport', { text });
          setText('');
          onDone(r.vault);
          if (!r.id) return tr('已导入保险箱信息{0}', { 0: r.mine ? '' : tr('（非成员，只能查看）') });
          return tr('已导入：{signatures} 个签名验证通过{1}', { signatures: r.signatures, 1: r.mine ? '' : tr('（非成员，只能查看）') });
        })}>{tr('导入')}</button>
      </div>
      {msg && <p className="okc small" data-testid="vault-import-result">{msg}</p>}
      <ErrorText error={err} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// 保险箱概览
// ---------------------------------------------------------------------------

interface Status {
  vault: Vault;
  deployed: { adapters: boolean[]; safe: boolean };
  deploying: boolean;
  balance: string;
  nonce?: string;
  check?: { name: string; ok: boolean; detail?: string }[];
  checkOk?: boolean;
  tokenBalances?: { address: string; symbol: string; decimals: number; balance: string | null }[];
  service?: { supported: boolean; enabled: boolean; webUrl: string | null; queueUrl: string | null; membersUrl?: string | null };
  policy?: { pureAllowed: boolean; thresholds: number[] };
  /** 链上成员与本机记录不一致（其他成员执行了换人或轮换密钥） */
  membersStale?: boolean;
  needsBackup?: boolean;
}


function SafeServiceCard({ v, info, rows, onChanged }: { v: Vault; info: NonNullable<Status['service']>; rows: ProposalView[]; onChanged: () => void }) {
  const { busy, err, msg, run } = useBusy();
  if (!info.supported) return null;
  const open = rows.filter((p) => p.status === 'collecting' && p.signers.length > 0);
  const failed = open.filter((p) => p.service && !p.service.synced && p.service.error);
  const synced = open.filter((p) => p.service?.synced).length;
  return (
    <div className="card" data-testid="vault-safe-service">
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <span className="ic-circle accent"><Icon name="link" size={18} /></span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h3 style={{ margin: 0 }}>{tr('Safe 官方网页与交易服务')}</h3>
          <p className="small muted" style={{ margin: '4px 0 0' }}>
            {info.enabled ? tr('提案自动同步给其他成员。签名只能在本钱包完成。') : tr('同步已关闭，用待签包传递。')}
          </p>
        </div>
        <Switch checked={info.enabled} testid="vault-service-toggle" onChange={(on) => run(async () => { await call('setSettings', { patch: { safeServiceSync: on } }); onChanged(); })} />
      </div>
      {info.enabled && (
        <p className="small" style={{ margin: '10px 0 0' }} data-testid="vault-service-state">
          {open.length === 0 ? tr('没有待同步的提案。') : tr('待签提案 {length} 个，已同步 {synced} 个。', { length: open.length, synced })}
          {failed.length > 0 && <span className="warnc">{' '}{tr('{length} 个同步失败，稍后会自动重试（{error}）。', { length: failed.length, error: failed[0]!.service!.error })}</span>}
        </p>
      )}
      <div className="row" style={{ marginTop: 10 }}>
        {info.webUrl && <a className="btn small" href={info.webUrl} target="_blank" rel="noreferrer noopener" data-testid="vault-safe-web"><Icon name="external" size={14} />{tr('在 Safe 网页查看')}</a>}
        {info.queueUrl && <a className="btn small ghost" href={info.queueUrl} target="_blank" rel="noreferrer noopener">{tr('待签队列')}</a>}
        {info.enabled && <button className="small" disabled={busy} data-testid="vault-service-sync" onClick={() => run(async () => { const r = await call<{ indexed: boolean }>('safeServiceSync', { vault: v.address }); onChanged(); return r.indexed ? tr('已同步') : tr('已同步（Safe 服务索引中）'); })}>{tr('立即同步')}</button>}
      </div>
      {info.enabled && <p className="small muted" style={{ margin: '8px 0 0' }}>{tr('Safe 服务方能看到交易内容。')}</p>}
      {msg && <p className="okc small">{msg}</p>}
      <ErrorText error={err} />
    </div>
  );
}

function useStatus(address: string) {
  const s = useAsync<Status>(() => call('safeStatus', { vault: address }), [address]);
  useEffect(() => onEvent(() => s.reload()), [s.reload]);
  useEffect(() => {
    const t = setInterval(s.reload, 4000);
    return () => clearInterval(t);
  }, [s.reload]);
  return s;
}

function useProposals(address: string) {
  const list = useAsync<SafeListData>(() => call('safeList'), [address]);
  useEffect(() => onEvent(() => list.reload()), [list.reload]);
  useEffect(() => {
    const t = setInterval(list.reload, 4000);
    return () => clearInterval(t);
  }, [list.reload]);
  const rows = (list.data?.proposals ?? []).filter((p) => p.vault.toLowerCase() === address.toLowerCase());
  const vault = list.data?.vaults.find((x) => x.address.toLowerCase() === address.toLowerCase());
  return { ...list, rows, vault };
}

/** 弹窗里的保险箱卡片：只读。余额、门限、待签提醒、收款地址；签名、付款、成员管理去完整页面。 */
export function VaultCompact({ address, proposals, onFull }: { address: string; proposals: ProposalView[]; onFull: (tab: string) => void }) {
  const { data, error, reload } = useStatus(address);
  if (!data) return <div className="card">{error ? <ErrorText error={error} /> : tr('加载中…')}</div>;
  const v = data.vault;
  const rows = proposals.filter((p) => p.vault.toLowerCase() === address.toLowerCase());
  const open = rows.filter((p) => p.status === 'collecting' || p.status === 'executing');
  const mineAll = v.members.filter((m) => m.ownerIndex !== undefined);
  const needMe = open.filter((p) => p.status === 'collecting' && p.signers.length < v.threshold && mineAll.some((m) => !p.signers.some((s) => s.toLowerCase() === m.adapter.toLowerCase())));
  const ready = data.deployed.adapters.every(Boolean) && data.deployed.safe;
  return (
    <>
      <section className="hero vault">
        <div className="hero-top">
          <span className="token-ic" style={{ width: 30, height: 30, background: 'rgba(255,255,255,.2)' }}><Icon name="vault" size={16} /></span>
          <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 620 }}>{v.label}</div><div className="label">{tr('抗量子保险箱 · 门限 {threshold}/{length}', { threshold: v.threshold, length: v.members.length })}</div></div>
          <button className="icon-btn on-dark" onClick={reload} title={tr('刷新')} aria-label={tr('刷新')}><Icon name="refresh" size={17} /></button>
        </div>
        <div className="hero-body">
          <div className="label">{tr('余额')}</div>
          <div className="amount" data-testid="vault-balance">{formatUnits(BigInt(data.balance), 18, 6)}{' '}<span className="sym">ETH</span></div>
          {(data.tokenBalances ?? []).some((t) => t.balance && BigInt(t.balance) > 0n) && (
            <div className="label" style={{ marginTop: 4 }}>
              {(data.tokenBalances ?? []).filter((t) => t.balance && BigInt(t.balance) > 0n).map((t) => `${formatUnits(BigInt(t.balance!), t.decimals, 6)} ${t.symbol}`).join(' · ')}
            </div>
          )}
          {data.needsBackup && !v.backup
            ? <div className="label" style={{ marginTop: 10, fontSize: 12.5 }} data-testid="vault-address-locked">{tr('备份后显示收款地址')}</div>
            : <button className="addr-chip" data-testid="vault-address" onClick={async () => { await navigator.clipboard.writeText(v.address).catch(() => {}); toast(tr('保险箱地址已复制')); }} title={tr('复制完整地址')}>{short(v.address, 6)} <Icon name="copy" size={12} /></button>}
        </div>
      </section>
      {ready && data.check && !data.checkOk && <Next tone="warn">{tr('配置异常：不要转入资产，先核对成员与门限。')}</Next>}
      {data.needsBackup && <Next tone="warn">{v.backup ? tr('成员已变更，请重新备份') : tr('先备份，再存入资产')}</Next>}
      <div className="card" data-testid="popup-vault-pending">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div>
            <b>{tr('待签提案')}{' '}{open.length}</b>
            <div className={`small ${needMe.length ? 'warnc' : 'muted'}`}>{needMe.length ? tr('{length} 个等你签名', { length: needMe.length }) : open.length ? tr('等其他成员签名或执行') : tr('没有待办')}</div>
          </div>
          <button className={needMe.length ? 'primary small' : 'small'} onClick={() => onFull('pending')}><Icon name="external" size={14} />{tr('去签名')}</button>
        </div>
      </div>
      <button className="block" data-testid="popup-vault-full" onClick={() => onFull('vault')}><Icon name="external" size={15} />{tr('付款、成员与备份在完整页面')}</button>
    </>
  );
}

export function VaultHome({ address, state, account = 0, onNav }: { address: string; state: WalletState; account?: number; onNav?: VaultNav }) {
  const { data, error, reload } = useStatus(address);
  const { rows } = useProposals(address);
  const [payer, setPayer] = useState(0);
  const { busy, err, run } = useBusy();
  if (!data) return <div className="card">{error ? <ErrorText error={error} /> : tr('加载中…')}</div>;
  const v = data.vault;
  const deployedCount = data.deployed.adapters.filter(Boolean).length + (data.deployed.safe ? 1 : 0);
  const ready = deployedCount === 4;
  const open = rows.filter((p) => p.status === 'collecting' || p.status === 'executing');
  const mineAll = v.members.filter((m) => m.ownerIndex !== undefined);
  const needMe = open.filter((p) => p.status === 'collecting' && p.signers.length < v.threshold && mineAll.some((m) => !p.signers.some((s) => s.toLowerCase() === m.adapter.toLowerCase())));
  const pure = v.members.filter((m) => !m.hybrid).length;
  return (
    <>
      <section className="hero vault">
        <div className="hero-top">
          <span className="token-ic" style={{ width: 30, height: 30, background: 'rgba(255,255,255,.2)' }}><Icon name="vault" size={16} /></span>
          <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 620 }}>{v.label}</div><div className="label">{tr('抗量子保险箱 · 门限 {threshold}/{length}', { threshold: v.threshold, length: v.members.length })}</div></div>
          {ready && (data.checkOk
            ? <span className="hero-pill" title={tr('链上配置与预期一致')}><Icon name="shieldCheck" size={14} />{tr('安全自检通过')}</span>
            : data.check ? <span className="hero-pill bad"><Icon name="alert" size={14} />{tr('自检发现异常')}</span> : <span className="hero-pill">{tr('自检中…')}</span>)}
        </div>
        <div className="hero-body">
          <div className="label">{tr('余额')}</div>
          <div className="amount" data-testid="vault-balance">{formatUnits(BigInt(data.balance), 18, 6)}{' '}<span className="sym">ETH</span></div>
          {(data.tokenBalances ?? []).some((t) => t.balance && BigInt(t.balance) > 0n) && (
            <div className="label" data-testid="vault-token-balances" style={{ marginTop: 4 }}>
              {(data.tokenBalances ?? []).filter((t) => t.balance && BigInt(t.balance) > 0n).map((t) => `${formatUnits(BigInt(t.balance!), t.decimals, 6)} ${t.symbol}`).join(' · ')}
            </div>
          )}
          {data.needsBackup && !v.backup
            ? <div className="label" style={{ marginTop: 10, fontSize: 12.5 }} data-testid="vault-address-locked">{tr('备份后显示收款地址')}</div>
            : (
              <>
                <button className="addr-chip" data-testid="vault-address" onClick={async () => { await navigator.clipboard.writeText(v.address).catch(() => {}); toast(tr('保险箱地址已复制')); }} title={tr('复制完整地址')}>{short(v.address, 6)} <Icon name="copy" size={13} /></button>
                <div className="label" style={{ marginTop: 10, fontSize: 12.5 }}>{tr('转入即存入 · {threshold}/{length} 签名动用', { threshold: v.threshold, length: v.members.length })}</div>
              </>
            )}
        </div>
        <div className="quick-actions">
          <button className="qa" onClick={() => onNav?.('vsend')}><Icon name="send" />{tr('付款')}</button>
          <button className="qa" onClick={() => onNav?.('pending')}><Icon name="clock" />{tr('待签')}{open.length ? ` · ${open.length}` : ''}</button>
          <button className="qa" onClick={() => onNav?.('members')}><Icon name="contacts" />{tr('成员')}</button>
          <button className="qa" onClick={reload}><Icon name="refresh" />{tr('刷新')}</button>
        </div>
      </section>

      {data.needsBackup && <VaultBackup address={v.address} required changed={!!v.backup} onDone={reload} />}

      {!ready && (
        <div className="card" data-testid="vault-deploy-status">
          <h3>{tr('部署进度 {deployedCount}/4', { deployedCount })}</h3>
          <Stepper steps={[...v.members.map((m) => tr('成员 {role} 验证合约', { role: m.role })), tr('保险箱')]} current={deployedCount} />
          {data.deploying
            ? <Next>{tr('正在部署，请逐一批准确认窗口。')}</Next>
            : (
              <>
                <Next tone="warn">{tr('部署中断，可继续（已完成的会跳过）。')}</Next>
                <div className="row">
                  <PayerSelect state={state} value={payer} onChange={setPayer} testid="vault-resume-payer" />
                  <button className="primary" disabled={busy} onClick={() => run(async () => { await call('safeDeploy', { vault: v.address, payerIndex: payer }); reload(); })} data-testid="vault-resume">{tr('继续部署')}</button>
                </div>
              </>
            )}
          <ErrorText error={err} />
        </div>
      )}

      {ready && (
        <div className="stats">
          <button className="stat" onClick={() => onNav?.('members')} data-testid="vault-stat-threshold">
            <span className="muted small">{tr('门限')}</span>
            <span className="big">{v.threshold}/{v.members.length}</span>
            <span className="small muted">{v.threshold === v.members.length ? tr('每笔需全部成员签名') : tr('每笔需任意 {threshold} 位成员签名', { threshold: v.threshold })}</span>
          </button>
          <button className="stat" onClick={() => onNav?.('pending')} data-testid="vault-stat-pending">
            <span className="muted small">{tr('待签提案')}</span>
            <span className="big">{open.length}</span>
            <span className={`small ${needMe.length ? 'warnc' : 'muted'}`}>{needMe.length ? tr('{length} 个等你签名', { length: needMe.length }) : open.length ? tr('等其他成员签名或执行') : tr('没有待办')}</span>
          </button>
          <button className="stat" onClick={() => onNav?.('members')}>
            <span className="muted small">{tr('抗量子程度')}</span>
            <span className="big">{pure}/{v.members.length}</span>
            <span className="small muted">{pure === v.members.length ? tr('全部纯 ML-DSA') : pure === 0 ? tr('全部混合') : tr('{pure} 位纯 ML-DSA', { pure })}</span>
          </button>
        </div>
      )}

      {ready && (
        <div className="card">
          <h3>{tr('成员')}</h3>
          <MemberDiagram members={v.members} threshold={v.threshold} />
          <div className="row" style={{ marginTop: 12 }}>
            <button className="primary" onClick={() => onNav?.('vsend')}>{tr('付款')}</button>
            <button onClick={() => onNav?.('pending')}>{tr('待签')}{open.length ? tr('（{length}）', { length: open.length }) : ''}</button>
            <button onClick={() => onNav?.('members')}>{tr('管理成员与门限')}</button>
          </div>
        </div>
      )}

      {ready && <MyIdentity v={v} state={state} account={account} data={data} />}


      {ready && data.service && <SafeServiceCard v={v} info={data.service} rows={rows} onChanged={reload} />}

      {ready && rows.some((p) => p.status === 'executed' || p.status === 'failed') && (
        <div className="card">
          <h3>{tr('最近完成')}</h3>
          {rows.filter((p) => p.status === 'executed' || p.status === 'failed').slice(-5).reverse().map((p) => (
            <div key={p.id} className="row small" style={{ padding: '4px 0' }}>
              <span className={p.status === 'executed' ? 'okc' : 'err'}>{p.status === 'executed' ? tr('✓ 已执行') : tr('✗ 失败')}</span>
              <span>{describeProposal(p)}</span>
              <span className="muted">→ <Address value={p.tx.to} full={false} /></span>
              <span className="spacer" />
              <span className="muted">{tr('{length} 人签名', { length: p.signers.length })}</span>
            </div>
          ))}
        </div>
      )}


      {data.check && (
        <details className="card" data-testid="vault-check" open={!data.checkOk}>
          <summary><b>{tr('安全自检')}</b> {data.checkOk ? <span className="okc" data-testid="vault-check-ok">{tr('全部通过')}</span> : <span className="err" data-testid="vault-check-bad">{tr('发现异常')}</span>}</summary>
          <ul className="small">
            {data.check.map((c) => <li key={c.name} className={c.ok ? '' : 'err'}>{c.ok ? '✓' : '✗'} {c.name}{c.detail ? <span className="muted">{tr('（{0}）', { 0: c.detail })}</span> : null}</li>)}
          </ul>
          {!data.checkOk && <p className="err small">{tr('配置异常：不要转入资产，先核对成员与门限。')}</p>}
          {data.membersStale && <p className="small warnc" data-testid="vault-members-stale">{tr('链上成员已变更（换人或轮换密钥）。请向对方要“保险箱信息”，在“待签”页导入更新。')}</p>}
        </details>
      )}
      <Glossary />
    </>
  );
}

// ---------------------------------------------------------------------------
// 付款
// ---------------------------------------------------------------------------

export function VaultSend({ address, state, account, onNav }: { address: string; state: WalletState; account: number; onNav?: VaultNav }) {
  const { data } = useStatus(address);
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [asset, setAsset] = useState(ZERO_ADDR);
  const { busy, err, msg, run } = useBusy();
  const assets = assetsOf(data);
  const cur = assets.find((a) => same(a.address, asset)) ?? assets[0];
  const sym = cur?.symbol ?? 'ETH';
  return (
    <>
    <div className="card">
      <h3>{tr('从保险箱付款')}</h3>
      <label>{tr('付款资产')}</label>
      <AssetSelect assets={assets} value={asset} onChange={setAsset} testid="vault-asset" />
      <p className="small muted">{tr('需要 {0} 位成员签名。其他代币先在“资产”里添加。', { 0: data?.vault.threshold ?? 2 })}</p>
      <label>{tr('收款地址')}</label>
      <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="0x…" data-testid="vault-to" spellCheck={false} />
      <label>{tr('金额（{sym}）', { sym })}</label>
      <input value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="vault-amount" />
      <div className="row" style={{ marginTop: 12 }}>
        <span className="spacer" />
        <button className="primary" disabled={busy || !to || !amount} data-testid="vault-propose" onClick={() => run(async () => {
          await call('safePropose', { vault: address, to: to.trim(), amount, token: asset });
          return tr('已创建提案，签名后到“待签”发给其他成员');
        })}>{tr('发起并签名')}</button>
      </div>
      {msg && (
        <div data-testid="vault-send-result">
          <Next tone="ok">{msg}</Next>
          <button className="small" onClick={() => onNav?.('pending')}>{tr('去“待签” →')}</button>
        </div>
      )}
      <ErrorText error={err} />
    </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// 待签
// ---------------------------------------------------------------------------

function describeProposal(p: ProposalView, tokens: Token[] = []) {
  if (p.tx.to.toLowerCase() === p.vault.toLowerCase() && p.tx.value === '0' && p.tx.data === '0x') return tr('作废序号 {nonce} 的其他提案（空交易）', { nonce: p.tx.nonce });
  const amt = formatUnits(BigInt(p.tx.value), 18);
  const decoded = decodeCall(p.tx.data).kind === 'erc20-transfer' ? tr('付款 {text}', { text: proposalAmount(p, tokens).text })
    : p.tx.data === '0x' ? tr('付款 {amt} ETH', { amt }) : tr('合约调用{0}', { 0: BigInt(p.tx.value) > 0n ? tr('，附带 {amt} ETH', { amt }) : '' });
  // 经 Safe 服务收到的提案：备注由发起方填写，只作补充，主描述以本机解码为准（整体审计 OV-06）
  if (p.note && p.requestedBy?.origin === 'safe-service') return tr('{decoded}（对方备注：{1}）', { decoded, 1: p.note.replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, '') });
  return p.note || decoded;
}

export function VaultPending({ address, state }: { address: string; state: WalletState }) {
  const list = useProposals(address);
  const status = useStatus(address);
  const [payer, setPayer] = useState(0);
  const [exported, setExported] = useState<{ id: string; text: string }>();
  const { busy, err, msg, run } = useBusy();
  const v = list.vault;
  const threshold = v?.threshold ?? 2;
  const mineAll = v?.members.filter((m) => m.ownerIndex !== undefined) ?? [];
  const mine = mineAll[0];
  const open = list.rows.filter((p) => p.status === 'collecting' || p.status === 'executing');
  const done = list.rows.filter((p) => p.status === 'executed' || p.status === 'failed');
  return (
    <>
      <div className="card">
        <h3>{tr('待签提案')}</h3>
        {open.length === 0 && <p className="muted small">{tr('没有待签提案')}</p>}
        {open.map((p) => {
          const unsignedMine = mineAll.filter((m) => !p.signers.some((s) => s.toLowerCase() === m.adapter.toLowerCase()));
          const signedByMe = !!mine && unsignedMine.length === 0;
          const enough = p.signers.length >= threshold;
          const stage = p.status === 'executing' ? 3 : enough ? 2 : p.signers.length >= 1 ? 1 : 0;
          return (
            <div key={p.id} className="proposal" data-testid="vault-proposal">
              <div className="row">
                <b>{describeProposal(p, list.data?.tokens)}</b>
                <span className="spacer" />
                <span className="muted small">{tr('序号 {nonce}', { nonce: p.tx.nonce })}</span>
              </div>
              <div className="small" data-testid="vault-proposal-amount">{tr('收款')}{' '}<Address value={proposalAmount(p, list.data?.tokens).payee} full={false} />{' '}{tr('· 金额 {text}', { text: proposalAmount(p, list.data?.tokens).text })}{proposalAmount(p, list.data?.tokens).token ? <>{' '}{tr('· 代币合约')}{' '}<Address value={p.tx.to} full={false} /></> : null}</div>
              <Stepper steps={[tr('发起'), tr('签名 {0}/{threshold}', { 0: Math.min(p.signers.length, threshold), threshold }), tr('执行'), tr('完成')]} current={stage} />
              <div className="small">{tr('已签名：')}<b data-testid="vault-sig-count">{p.signers.length}/{threshold}</b>{' '}{p.signers.map((s) => { const m = v?.members.find((x) => x.adapter.toLowerCase() === s.toLowerCase()); return m ? tr('{role}（{1}）', { role: m.role, 1: memberTitle(m) }) : '?'; }).join(tr('、')) || tr('无')}</div>
              {p.status === 'executing' ? <Next>{p.unverified ? tr('执行结果待核实，暂未取得匹配的保险箱执行事件。') : tr('正在核对执行交易，请勿重复提交。')}</Next>
                : enough ? <Next tone="ok">{tr('签名已够，可以执行')}</Next>
                : mine && !signedByMe ? <Next>{mineAll.length > 1 && p.signers.length > 0 ? tr('本机兼任另一位成员，可再签一次') : tr('核对内容后签名')}</Next>
                : <Next>{tr('还差 {0} 个签名：导出待签包发给其他成员。', { 0: threshold - p.signers.length })}</Next>}
              {p.rebroadcastHeld && !p.unverified && p.status === 'executing' && <button className="small" disabled={busy} onClick={() => {
                if (confirm(tr('允许重新广播这笔已签名交易？') + ' ' + p.execTxHash)) run(async () => {
                  await call('safeResumeBroadcast', { id: p.id, hash: p.execTxHash, hold: p.rebroadcastHeld });
                  list.reload();
                });
              }}>{tr('恢复重发')}</button>}
              {p.unverified && p.execTxHash && <div className="small">
                <div className="mono" style={{ overflowWrap: 'anywhere' }}>{p.execTxHash}</div>
                <button className="small" disabled={busy} data-testid="vault-review" onClick={() => run(async () => {
                  const result = await call<{ verified: boolean }>('safeReviewReceipt', { id: p.id });
                  list.reload();
                  if (!result.verified) return tr('证据仍不足，请使用交易哈希核对链上回执。不会自动重发。');
                })}>{tr('重新核对回执')}</button>
              </div>}
              <div className="row wrap">
                {mine && !signedByMe && !enough && p.status === 'collecting' && <button className="primary small" disabled={busy} onClick={() => run(async () => { await call('safeSign', { id: p.id }); })} data-testid="vault-sign">{mineAll.length > 1 ? tr('以成员 {role}（{1}）签名', { role: unsignedMine[0]!.role, 1: memberTitle(unsignedMine[0]!) }) : tr('签名')}</button>}
                <button className="small" disabled={busy} onClick={() => run(async () => { const r = await call('safeExport', { id: p.id }); setExported({ id: p.id, text: r.text }); })} data-testid="vault-export">{tr('导出待签包')}</button>
                {p.status === 'collecting' && !(p.tx.to.toLowerCase() === p.vault.toLowerCase() && p.tx.value === '0' && p.tx.data === '0x') && !open.some((q) => q !== p && q.tx.nonce === p.tx.nonce) && (
                  <button className="small" disabled={busy} data-testid="vault-reject" onClick={() => { if (confirm(tr('作废：发起同序号（{nonce}）的空交易，执行后这笔提案失效。继续？', { nonce: p.tx.nonce }))) run(async () => { await call('safeReject', { id: p.id }); return tr('已发起作废提案'); }); }}>{tr('作废')}</button>
                )}
                {p.status === 'collecting' && enough && (
                  <>
                    <PayerSelect state={state} value={payer} onChange={setPayer} testid="vault-exec-payer" />
                    <button className="small primary" disabled={busy} onClick={() => run(async () => { await call('safeExecute', { id: p.id, payerIndex: payer }); return tr('已提交执行交易，请在确认窗口批准'); })} data-testid="vault-execute">{tr('执行')}</button>
                  </>
                )}
              </div>
              {exported?.id === p.id && (
                <>
                  <textarea readOnly rows={3} value={exported.text} data-testid="vault-export-text" />
                  <div className="row">
                    <button className="small" onClick={() => navigator.clipboard.writeText(exported.text)}>{tr('复制')}</button>
                    <button className="small" onClick={() => download(`pqw-safe-${p.tx.nonce}-${p.id.slice(2, 10)}.json`, exported.text)}>{tr('保存为文件')}</button>
                    <span className="muted small">{tr('约 {0} KB · 只含公开信息', { 0: Math.round(exported.text.length / 1024) })}</span>
                  </div>
                </>
              )}
            </div>
          );
        })}
        {msg && <Next tone="ok" testid="vault-pending-result">{msg}</Next>}
        <ErrorText error={err} />
      </div>
      <div className="card">
        <h3>{tr('导入待签包')}</h3>

        <ImportPackage compact onDone={() => { list.reload(); status.reload(); }} />
      </div>
      {done.length > 0 && (
        <div className="card">
          <h3>{tr('已完成')}</h3>
          {done.map((p) => <div key={p.id} className="small" data-testid="vault-done">{p.status === 'executed' ? tr('✓ 已执行') : tr('✗ 失败或被取代')} · {describeProposal(p, list.data?.tokens)} · → <Address value={proposalAmount(p, list.data?.tokens).payee} full={false} />{p.execTxHash ? <> · <span className="mono">{p.execTxHash.slice(0, 12)}…</span></> : null}</div>)}
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// 成员与门限
// ---------------------------------------------------------------------------

export function VaultMembers({ address, state, account = 0, onNav }: { address: string; state: WalletState; account?: number; onNav?: VaultNav }) {
  const { data, reload } = useStatus(address);
  const [replaceOld, setReplaceOld] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [payer, setPayer] = useState(0);
  const [newThreshold, setNewThreshold] = useState(0);
  const { busy, err, msg, run } = useBusy();
  useEffect(() => {
    if (data && !newThreshold) setNewThreshold(data.vault.threshold);
  }, [data, newThreshold]);
  if (!data) return <div className="card">{tr('加载中…')}</div>;
  const v = data.vault;
  const proposal = (kind: string, extra: object) => run(async () => {
    await call('safeManage', { vault: v.address, kind, payerIndex: payer, ...extra });
    reload();
    return tr('已创建提案，凑齐 {threshold} 个签名后执行（见“待签”）', { threshold: v.threshold });
  });
  const myHybrid = v.members.some((m) => m.ownerIndex !== undefined && m.hybrid);
  const mine = v.members.filter((m) => m.ownerIndex !== undefined);
  const choices = data.policy?.thresholds ?? ALLOWED[v.members.length] ?? [];
  return (
    <>
      <div className="card">
        <h3>{tr('成员（共 {length} 人，门限 {threshold}/{length2}）', { length: v.members.length, threshold: v.threshold, length2: v.members.length })}</h3>
        <MemberDiagram members={v.members} threshold={v.threshold} />
        <p className="small muted">{tr('每项变动都需要 {threshold} 人签名。', { threshold: v.threshold })}</p>
        <div className="row small">
          <span>{tr('付手续费的普通账户')}</span>
          <PayerSelect state={state} value={payer} onChange={setPayer} testid="vault-manage-payer" />
        </div>
      </div>

      <MyIdentity v={v} state={state} account={account} data={data} />

      <div className="card" data-testid="vault-threshold-card">
        <h3>{tr('门限设置（当前')}{' '}<span data-testid="vault-threshold-current">{v.threshold}/{v.members.length}</span>{tr('）')}</h3>

        {!choices.includes(v.threshold) && <Next tone="warn">{tr('当前门限 {threshold}/{length} 不在允许范围内（只支持 2/3、2/4、3/4）。', { threshold: v.threshold, length: v.members.length })}{v.members.length === 3 ? tr('3 位成员请改回 2/3。') : ''}</Next>}
        {choices.length > 1 || !choices.includes(v.threshold) ? (
          <>
            <ThresholdPicker value={newThreshold} onChange={setNewThreshold} members={v.members.length} current={v.threshold} />
            <button disabled={busy || newThreshold === v.threshold || !choices.includes(newThreshold)} onClick={() => proposal('changeThreshold', { threshold: newThreshold })} data-testid="vault-change-threshold">{tr('发起修改门限提案（{threshold}/{length} → {newThreshold}/{length2}）', { threshold: v.threshold, length: v.members.length, newThreshold, length2: v.members.length })}</button>
          </>
        ) : <p className="small muted" data-testid="vault-threshold-fixed">{tr('3 人只支持 2/3，要 3/4 请新建 4 人保险箱。')}</p>}
      </div>

      {mine.length > 0 && (
        <div className="card" data-testid="vault-rotate-card">
          <h3>{tr('轮换本机成员密钥')}</h3>
          <p className="small muted">{tr('换一把新的本机成员密钥，保险箱地址和资产不变。')}<span className="warnc">{tr('助记词泄露时这样做没用，请用“替换成员”换成新钱包的公钥。')}</span></p>
          <button disabled={busy} onClick={() => proposal('rotate', { old: mine[0]!.adapter })} data-testid="vault-rotate">{tr('轮换成员 {role} 的密钥', { role: mine[0]!.role })}</button>
        </div>
      )}

      {myHybrid && data.policy?.pureAllowed !== false && (
        <div className="card">
          <h3>{tr('升级为纯抗量子')}</h3>
          <p className="small muted">{tr('从混合改为只用 ML-DSA。')}</p>
          <button disabled={busy} onClick={() => proposal('toPure', {})} data-testid="vault-to-pure">{tr('本机成员升级为纯 ML-DSA')}</button>
        </div>
      )}

      <details className="card">
        <summary><b>{tr('替换成员')}</b> <span className="muted small">{tr('设备丢失或更换')}</span></summary>
        <select value={replaceOld} onChange={(e) => setReplaceOld(e.target.value)}>
          <option value="">{tr('选择要替换的成员')}</option>
          {v.members.map((m) => <option key={m.adapter} value={m.adapter}>{m.role} · {memberTitle(m)} · {m.fingerprint}</option>)}
        </select>
        <textarea rows={3} value={replaceText} onChange={(e) => setReplaceText(e.target.value)} placeholder={tr('新成员的成员公钥')} />
        <button disabled={busy || !replaceOld || !replaceText} onClick={() => proposal('replace', { old: replaceOld, member: replaceText })}>{tr('创建替换提案')}</button>
      </details>

      {msg && (
        <div className="card" data-testid="vault-manage-result">
          <Next tone="ok">{msg}</Next>
          <button className="small" onClick={() => onNav?.('pending')}>{tr('去“待签” →')}</button>
        </div>
      )}
      <ErrorText error={err} />
      <VaultBackup address={v.address} />
      <button className="small" onClick={async () => { if (confirm(tr('只移除本机记录，链上资产不受影响。继续？'))) await call('safeForget', { vault: v.address }).catch((e) => alert(describeError(e))); }}>{tr('从本机移除')}</button>
    </>
  );
}
