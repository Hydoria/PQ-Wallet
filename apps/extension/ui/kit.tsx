// 界面组件：头像、代币图标、复制、提示、弹层、弹出菜单、空状态、骨架屏、开关、二维码。
import { useEffect, useRef, useState, type ReactNode } from 'react';
import qrcode from 'qrcode-generator';
import { Icon, type IconName } from './icons';
import { tr } from '@/lib/i18n';
import { BUILTIN_NETWORKS } from '@/lib/networks';

/** 由字符串稳定生成的两色渐变（地址头像、代币图标）。 */
function hues(seed: string): [number, number] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619) >>> 0;
  return [h % 360, ((h >>> 9) % 360)];
}
/** 品牌图形（格点之盾，小尺寸版）：只画白点，底色由 .brand-mark 的渐变提供。图标文件由 assets/logo*.svg 生成。 */
export function LogoMark({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="12 6 72 78" fill="currentColor" aria-hidden="true">
      {[[24, 36], [48, 36], [36, 54], [60, 54], [48, 72], [72, 18]].map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r={7.4} />)}
    </svg>
  );
}

export function gradientOf(seed: string) {
  const [a, b] = hues(seed.toLowerCase());
  return `linear-gradient(135deg, hsl(${a} 72% 58%), hsl(${b} 70% 46%))`;
}

export function Avatar({ seed, size = 36, label }: { seed: string; size?: number; label?: string }) {
  return (
    <span className="avatar" style={{ width: size, height: size, background: gradientOf(seed), fontSize: size * 0.38 }} aria-hidden="true">
      {label ? label.slice(0, 1) : null}
    </span>
  );
}

const KNOWN: Record<string, string> = {
  BNB: 'linear-gradient(135deg,#f0b90b,#d89e00)',
  ETH: 'linear-gradient(135deg,#8c8cf7,#4f5bd5)', BTC: 'linear-gradient(135deg,#f7b733,#f7931a)', HYDO: 'linear-gradient(135deg,#4338ca,#06b6d4)',
  USDC: 'linear-gradient(135deg,#4f8ff7,#2775ca)', USDT: 'linear-gradient(135deg,#3fd6a5,#26a17b)',
};
// 仅匹配钱包的网络标识。自定义网络名和合约代币符号不能决定品牌图标。
function networkLogo(id: string, native = false) {
  if (id.startsWith('hyd:')) return 'hydoria';
  if (id.startsWith('btc:')) return 'bitcoin';
  switch (id) {
    case 'eip155:1':
    case 'eip155:11155111': return 'ethereum';
    case 'eip155:56':
    case 'eip155:97': return 'binance-smart-chain';
    case 'eip155:8453':
    case 'eip155:84532': return native ? 'ethereum' : 'base';
    case 'eip155:42161': return native ? 'ethereum' : 'arbitrum-one';
    case 'eip155:10': return native ? 'ethereum' : 'optimism';
    case 'eip155:31337': return native ? undefined : 'local';
  }
}

function NetworkMark({ logo, size }: { logo: string; size: number }) {
  return <img className="network-mark" src={`/networks/${logo}.svg`} width={size} height={size} alt="" draggable={false} />;
}

export function TokenIcon({ symbol, seed, size = 38, nativeNetwork }: { symbol: string; seed?: string; size?: number; nativeNetwork?: string }) {
  const logo = nativeNetwork && networkLogo(nativeNetwork, true);
  // 允许自定义 RPC 覆盖原生币符号，符号不匹配时保留文字图标。
  if (logo && (logo === 'hydoria' ? symbol === 'HYDO' : BUILTIN_NETWORKS.some(n => n.id === nativeNetwork && n.nativeSymbol === symbol))) {
    return <NetworkMark logo={logo} size={size} />;
  }
  const s = (symbol || '?').toUpperCase();
  return (
    <span className="token-ic" style={{ width: size, height: size, background: KNOWN[s] ?? gradientOf(seed ?? s), fontSize: s.length > 3 ? size * 0.26 : size * 0.32 }}>
      {s.slice(0, 4)}
    </span>
  );
}

export function NetDot({ name, networkId, testnet, size = 20 }: { name: string; networkId: string; testnet?: boolean; size?: number }) {
  const logo = networkLogo(networkId);
  return (
    <span className="net-dot" aria-hidden="true" style={{ width: size, height: size, background: logo ? undefined : gradientOf(networkId), filter: testnet ? 'saturate(.55)' : undefined }}>
      {logo ? <NetworkMark logo={logo} size={size} /> : name.slice(0, 1).toUpperCase()}
    </span>
  );
}

// ---------- 提示 ----------
type ToastMsg = { id: number; text: string; kind: 'ok' | 'bad' | 'info' };
const listeners = new Set<(t: ToastMsg[]) => void>();
let toasts: ToastMsg[] = [];
let seq = 0;
export function toast(text: string, kind: ToastMsg['kind'] = 'ok') {
  const t = { id: ++seq, text, kind };
  toasts = [...toasts, t].slice(-3);
  listeners.forEach((l) => l(toasts));
  setTimeout(() => {
    toasts = toasts.filter((x) => x.id !== t.id);
    listeners.forEach((l) => l(toasts));
  }, 2400);
}
export function Toasts() {
  const [list, setList] = useState<ToastMsg[]>([]);
  useEffect(() => {
    listeners.add(setList);
    return () => void listeners.delete(setList);
  }, []);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}><Icon name={t.kind === 'bad' ? 'alert' : t.kind === 'ok' ? 'check' : 'info'} size={16} />{t.text}</div>
      ))}
    </div>
  );
}

export function CopyButton({ text, label, className = 'icon-btn', testid }: { text: string; label?: string; className?: string; testid?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className={className} title={tr('复制')} data-testid={testid} onClick={async (e) => {
      e.stopPropagation();
      try { await navigator.clipboard.writeText(text); }
      catch { setDone(false); toast(tr('复制失败，请手动复制')); return; }
      setDone(true);
      toast(tr('已复制'));
      setTimeout(() => setDone(false), 1200);
    }}>
      <Icon name={done ? 'check' : 'copy'} size={15} />{label}
    </button>
  );
}

export const short = (a: string, n = 4) => (a.length > 2 * n + 4 ? `${a.slice(0, n + 2)}…${a.slice(-n)}` : a);

// ---------- 弹层 ----------
export function Modal({ title, onClose, children, testid, width }: { title: ReactNode; onClose: () => void; children: ReactNode; testid?: string; width?: number }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" data-testid={testid} style={width ? { maxWidth: width } : undefined}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label={tr('关闭')}><Icon name="x" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** 弹出菜单：点击外部或按 Esc 关闭。 */
export function Popover({ trigger, children, align = 'right', open, setOpen }: { trigger: ReactNode; children: ReactNode; align?: 'left' | 'right'; open: boolean; setOpen: (v: boolean) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', down);
    window.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', down);
      window.removeEventListener('keydown', key);
    };
  }, [open, setOpen]);
  return (
    <div className="popover-anchor" ref={ref}>
      {trigger}
      {open && <div className={`menu ${align}`} style={{ top: 'calc(100% + 6px)' }}>{children}</div>}
    </div>
  );
}

// ---------- 状态展示 ----------
export function Empty({ icon = 'info', title, children, action }: { icon?: IconName; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="ic-circle accent"><Icon name={icon} size={22} /></div>
      <div className="title">{title}</div>
      {children && <div className="small">{children}</div>}
      {action && <div style={{ marginTop: 14 }}>{action}</div>}
    </div>
  );
}

export function Skeleton({ w = '100%', h = 14, style }: { w?: number | string; h?: number; style?: object }) {
  return <div className="skeleton" style={{ width: w, height: h, ...style }} />;
}

export function SkeletonRows({ n = 3 }: { n?: number }) {
  return (
    <div className="list">
      {Array.from({ length: n }, (_, i) => (
        <div className="list-row" key={i}>
          <Skeleton w={38} h={38} style={{ borderRadius: '50%' }} />
          <div className="meta col" style={{ gap: 6 }}><Skeleton w="40%" /><Skeleton w="24%" h={11} /></div>
          <Skeleton w={80} />
        </div>
      ))}
    </div>
  );
}

export function Callout({ kind = 'info', icon, title, children, action, testid }: { kind?: 'info' | 'warn' | 'ok' | 'bad'; icon?: IconName; title?: ReactNode; children?: ReactNode; action?: ReactNode; testid?: string }) {
  const ic: IconName = icon ?? (kind === 'warn' || kind === 'bad' ? 'alert' : kind === 'ok' ? 'shieldCheck' : 'info');
  return (
    <div className={`callout ${kind === 'info' ? '' : kind}`} data-testid={testid}>
      <span className="ic"><Icon name={ic} /></span>
      <div className="body">
        {title && <strong>{title}</strong>}
        {children && <div className="small" style={{ color: 'var(--text-2)' }}>{children}</div>}
      </div>
      {action && <div className="row">{action}</div>}
    </div>
  );
}

export function Switch({ checked, onChange, testid, disabled }: { checked: boolean; onChange: (v: boolean) => void; testid?: string; disabled?: boolean }) {
  return (
    <label className="switch" style={{ margin: 0 }}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} data-testid={testid} />
      <span />
    </label>
  );
}

export function PageHead({ title, sub, actions }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="page-head">
      <div style={{ flex: 1, minWidth: 0 }}>
        <h2>{title}</h2>
        {sub && <div className="sub">{sub}</div>}
      </div>
      {actions && <div className="row">{actions}</div>}
    </div>
  );
}

/** 二维码（纠错 M）。只画 SVG 方块，不使用 innerHTML。 */
export function QrCode({ text, size = 200 }: { text: string; size?: number }) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const cells: string[] = [];
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) cells.push(`M${c} ${r}h1v1h-1z`);
  return (
    <span className="qr" data-testid="qr">
      <svg width={size} height={size} viewBox={`0 0 ${n} ${n}`} shapeRendering="crispEdges" role="img" aria-label={tr('地址二维码')}>
        <path d={cells.join('')} fill="#0e1525" />
      </svg>
    </span>
  );
}
