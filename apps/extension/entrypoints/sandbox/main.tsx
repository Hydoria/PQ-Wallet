// 自定义页面渲染器：运行在扩展沙箱页（唯一来源、无扩展 API、CSP default-src 'none'）。
// 只接收父页面（对话界面）发来的页面定义与数据；只回传“动作请求”。所有文字以文本节点渲染。
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { PageDefinition, PageLeaf, PageNode, PageWhen } from '../../lib/page-dsl';
import './sandbox.css';
import { setLang, tr } from '@/lib/i18n';

// 沙箱页是不透明来源，读不到钱包设置：语言和主题由父页面放在地址参数里
{
  const q = new URLSearchParams(location.search);
  const l = q.get('lang');
  if (l === 'zh' || l === 'en') setLang(l);
  const th = q.get('theme');
  if (th === 'light' || th === 'dark') document.documentElement.setAttribute('data-theme', th);
  document.documentElement.lang = l === 'en' ? 'en' : 'zh-CN';
  document.title = tr('自定义页面');
}

type Data = Record<string, any>;

function rows(d: any): Record<string, unknown>[] {
  if (Array.isArray(d)) return d;
  if (d && Array.isArray(d.tokens)) return d.tokens;
  if (d && Array.isArray(d.items)) return d.items;
  return [];
}

/** 条件展示：数据源出错、为空或非空。没有数据源结果时按“空”处理。 */
function shown(w: PageWhen | undefined, data: Data): boolean {
  if (!w) return true;
  const d = data[w.source];
  const failed = !!d?.error;
  if (w.is === 'error') return failed;
  if (failed) return false;
  const empty = d === null || d === undefined || (Array.isArray(d) || Array.isArray(d?.tokens) || Array.isArray(d?.items) ? rows(d).length === 0 : typeof d === 'object' && Object.keys(d).length === 0);
  return w.is === 'empty' ? empty : !empty;
}

function cell(v: unknown): string {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'object') return JSON.stringify(v).slice(0, 120);
  return String(v).slice(0, 200);
}

function Stat({ n, data }: { n: Extract<PageNode, { type: 'stat' }>; data: Data }) {
  const d = data[n.source];
  let v = '—';
  if (d?.error) v = tr('错误：{error}', { error: d.error });
  else if (n.field === 'nativeBalance' && d?.native) v = `${trimDecimals(String(d.native.amount))} ${d.native.symbol}`;
  else if (n.field === 'tokenCount') v = String(rows(d).length);
  else if (n.field === 'historyCount' || n.field === 'rowCount') v = String(rows(d).length);
  return <div className="stat"><div className="label">{n.label}</div><div className="value">{v}</div></div>;
}

function Chart({ n, data }: { n: Extract<PageNode, { type: 'chart' }>; data: Data }) {
  const rs = rows(data[n.source]).slice(0, 20).map((r) => ({ label: cell(r[n.labelKey]), value: Math.abs(Number(r[n.valueKey])) || 0 }));
  const max = Math.max(1, ...rs.map((r) => r.value));
  return (
    <figure className="chart">
      {n.title && <figcaption>{n.title}</figcaption>}
      {rs.map((r, i) => (
        <div className="bar" key={i}><span className="bl">{r.label}</span><span className="bt"><span className="bf" style={{ width: `${(r.value / max) * 100}%` }} /></span><span className="bv">{r.value}</span></div>
      ))}
    </figure>
  );
}

function Form({ n, onAction }: { n: Extract<PageNode, { type: 'form' }>; onAction: (a: string, v: Record<string, string>) => void }) {
  const [v, setV] = useState<Record<string, string>>({});
  return (
    // 沙箱不允许表单提交（无 allow-forms），用按钮点击触发动作
    <div className="form" role="form">
      {n.title && <h3>{n.title}</h3>}
      {n.fields.map((f) => (
        <label key={f.name}>{f.label}
          <input value={v[f.name] ?? ''} onChange={(e) => setV({ ...v, [f.name]: e.target.value })} inputMode={f.kind === 'amount' || f.kind === 'account' ? 'decimal' : 'text'} data-testid={`field-${f.name}`} />
        </label>
      ))}
      <button type="button" data-testid={`submit-${n.id}`} onClick={(e) => { if (e.nativeEvent.isTrusted) onAction(n.action, v); }}>{n.submitLabel}</button>
    </div>
  );
}

function Node({ n, data, onAction }: { n: PageNode; data: Data; onAction: (a: string, v: Record<string, string>) => void }) {
  if (!shown(n.when, data)) return null;
  switch (n.type) {
    case 'columns':
      return (
        <div className="cols" data-testid="page-columns">
          {n.columns.slice(0, 3).map((col, i) => <div className="col" key={i}>{col.map((c: PageLeaf, j) => <Node key={j} n={c} data={data} onAction={onAction} />)}</div>)}
        </div>
      );
    case 'kv': {
      const d = data[n.source];
      if (d?.error) return <p className="status">{tr('错误：{error}', { error: d.error })}</p>;
      return (
        <dl className="kv" data-testid="page-kv">
          {n.rows.map((r) => <div key={r.key}><dt>{r.label}</dt><dd>{cell(d && typeof d === 'object' ? d[r.key] : undefined)}</dd></div>)}
        </dl>
      );
    }
    case 'heading': return <h2>{n.text}</h2>;
    case 'text': return <p className="text">{n.text}</p>;
    case 'stat': return <Stat n={n} data={data} />;
    case 'table': {
      const rs = rows(data[n.source]).slice(0, 100);
      return (
        <table>
          <thead><tr>{n.columns.map((c) => <th key={c.key}>{c.label}</th>)}</tr></thead>
          <tbody>{rs.map((r, i) => <tr key={i}>{n.columns.map((c) => <td key={c.key}>{cell(r[c.key])}</td>)}</tr>)}</tbody>
        </table>
      );
    }
    case 'chart': return <Chart n={n} data={data} />;
    case 'form': return <Form n={n} onAction={onAction} />;
    case 'button': return <button onClick={(e) => { if (e.nativeEvent.isTrusted) onAction(n.action, {}); }}>{n.label}</button>;
  }
}

function App() {
  const [page, setPage] = useState<PageDefinition | null>(null);
  const [data, setData] = useState<Data>({});
  const [status, setStatus] = useState('');
  useEffect(() => {
    const l = (e: MessageEvent) => {
      if (e.source !== window.parent) return; // 只接受父页面
      const m = e.data;
      if (m?.type === 'render') {
        setPage(m.page);
        setData(m.data ?? {});
        setStatus('');
      } else if (m?.type === 'status' && typeof m.text === 'string') setStatus(m.text.slice(0, 200));
    };
    window.addEventListener('message', l);
    window.parent.postMessage({ type: 'ready' }, '*');
    return () => window.removeEventListener('message', l);
  }, []);
  const onAction = (actionId: string, values: Record<string, string>) => window.parent.postMessage({ type: 'action', actionId, values }, '*');
  return (
    <>
      <div className="banner" data-testid="page-banner">{tr('AI 生成的页面 · 不能批准交易 · 所有操作都会打开钱包确认窗口')}</div>
      {page ? <main><h1>{page.title}</h1>{page.layout.map((n, i) => <Node key={i} n={n} data={data} onAction={onAction} />)}</main> : <p>{tr('加载中…')}</p>}
      {status && <p className="status" data-testid="page-status">{status}</p>}
    </>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);

/** 显示用：最多保留 6 位小数（去掉末尾 0），不改变整数部分。 */
function trimDecimals(x: string): string {
  const m = x.match(/^(-?\d+)\.(\d+)$/);
  if (!m) return x;
  const f = m[2]!.slice(0, 6).replace(/0+$/, '');
  return f ? `${m[1]}.${f}` : m[1]!;
}
