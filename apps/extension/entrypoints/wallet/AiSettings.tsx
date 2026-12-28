import { useState } from 'react';
import { call } from '@/lib/client';
import { ErrorText, useAsync } from '@/ui/components';
import { tr } from '@/lib/i18n';

interface AiConfig { provider: 'openai' | 'anthropic'; baseUrl: string; model: string; hasKey: boolean }

/** AI 服务配置：首次配置必须看到并确认将发送的数据类别（架构 §10.7）。 */
export function AiSettings(_p: { state: unknown; reload: () => void }) {
  const { data, reload } = useAsync<{ config: AiConfig | null; disclosure: string[] }>(() => call('aiConfig'), []);
  const [form, setForm] = useState<{ provider: string; baseUrl: string; model: string; apiKey: string } | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [err, setErr] = useState<unknown>();
  const [saved, setSaved] = useState(false);
  if (!data) return null;
  const f = form ?? { provider: data.config?.provider ?? 'openai', baseUrl: data.config?.baseUrl ?? 'https://api.openai.com/v1', model: data.config?.model ?? '', apiKey: '' };
  const sameEndpoint = f.baseUrl === data.config?.baseUrl && f.provider === data.config?.provider;
  const set = (k: string, v: string) => { setForm({ ...f, ...(['baseUrl','provider'].includes(k) ? { apiKey: '' } : {}), [k]: v }); setSaved(false); };
  return (
    <section className="card" data-testid="ai-settings">
      <h3>{tr('AI 助手')}</h3>
      <p className="small muted" style={{ marginTop: -2 }}>{tr('AI 只能查询和起草，转账需你在确认窗口批准。')}</p>
      <label>{tr('服务类型')}</label>
      <select value={f.provider} onChange={(e) => set('provider', e.target.value)} data-testid="ai-provider">
        <option value="openai">{tr('OpenAI 兼容接口')}</option>
        <option value="anthropic">Anthropic</option>
      </select>
      <label>{tr('接口地址（https，或本机地址用于本地模型）')}</label>
      <input value={f.baseUrl} onChange={(e) => set('baseUrl', e.target.value)} data-testid="ai-base-url" />
      <label>{tr('模型')}</label>
      <input value={f.model} onChange={(e) => set('model', e.target.value)} data-testid="ai-model" />
      <label>{tr('API 密钥')}{' '}{data.config?.hasKey ? (sameEndpoint ? tr('（已保存，留空则不变）') : tr('更换服务地址会清除旧密钥，请重新输入。')) : ''}</label>
      <input type="password" value={f.apiKey} onChange={(e) => set('apiKey', e.target.value)} autoComplete="off" data-testid="ai-key" />
      <div className="callout warn" style={{ display: 'block', marginTop: 14 }}>
        <strong>{tr('将发送给该服务的数据')}</strong>
        <ul className="small" style={{ margin: '6px 0', paddingLeft: 18, color: 'var(--text-2)' }}>{data.disclosure.map((d) => <li key={d}>{d}</li>)}</ul>
        <div className="small muted">{tr('不发送助记词、私钥、密码。')}</div>
        <label className="row"><input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} style={{ width: 'auto' }} data-testid="ai-accept" />{' '}{tr('我了解以上数据会发送给所配置的服务')}</label>
      </div>
      <div className="row" style={{ marginTop: 8 }}>
        <button className="primary" disabled={!accepted || !f.model || !f.baseUrl} data-testid="ai-save" onClick={async () => {
          try {
            await call('setAiConfig', { config: { ...f, clearKey: !sameEndpoint && !f.apiKey, disclosureAccepted: true } });
            setForm({ ...f, apiKey: '' });
            setErr(undefined);
            setSaved(true);
            reload();
          } catch (x) { setErr(x); }
        }}>{tr('保存')}</button>
        <button onClick={() => chrome.tabs.create({ url: chrome.runtime.getURL('/chat.html') })} disabled={!data.config} data-testid="open-chat">{tr('打开对话')}</button>
        {saved && <span className="okc small">{tr('已保存')}</span>}
      </div>
      {data.config && <NarrativeToggle />}
      <WebAccess />
      <ErrorText error={err} />
    </section>
  );
}

/** AI 联网：总开关、是否允许提交（POST）、信任的网站。 */
function WebAccess() {
  const { data, reload } = useAsync<any>(() => call('settings'), []);
  const [host, setHost] = useState('');
  const [err, setErr] = useState<unknown>();
  if (!data) return null;
  const web = { enabled: true, allowPost: true, trusted: [] as string[], ...(data.web ?? {}) };
  const save = async (patch: object) => {
    setErr(undefined);
    try { await call('setSettings', { patch: { web: { ...web, ...patch } } }); reload(); } catch (x) { setErr(x); }
  };
  const clean = host.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/:443$/, '');
  return (
    <div className="card" style={{ marginTop: 14 }} data-testid="web-settings">
      <h3>{tr('AI 联网')}</h3>
      <label className="row small"><input type="checkbox" style={{ width: 'auto' }} checked={web.enabled} data-testid="web-enabled" onChange={(e) => save({ enabled: e.target.checked })} />{tr('允许 AI 读取网页和调用 HTTP 接口')}</label>
      <label className="row small"><input type="checkbox" style={{ width: 'auto' }} checked={web.allowPost} disabled={!web.enabled} data-testid="web-post" onChange={(e) => save({ allowPost: e.target.checked })} />{tr('允许向网站提交内容（POST，每次都问）')}</label>
      <p className="muted small">{tr('新网站每次都会先问你。读过网页的对话发起的交易，会在确认窗口标出。')}</p>
      <label>{tr('信任的网站（读取时不再询问）')}</label>
      {web.trusted.length === 0 && <div className="muted small" data-testid="web-trusted-empty">{tr('还没有')}</div>}
      {web.trusted.map((h: string) => (
        <div key={h} className="row" style={{ justifyContent: 'space-between' }} data-testid="web-trusted-row">
          <span className="mono small">{h}</span>
          <button className="ghost small" data-testid="web-untrust" onClick={() => save({ trusted: web.trusted.filter((x: string) => x !== h) })}>{tr('移除')}</button>
        </div>
      ))}
      <div className="row" style={{ marginTop: 6 }}>
        <input value={host} onChange={(e) => setHost(e.target.value)} placeholder="api.example.com" data-testid="web-trust-input" />
        <button disabled={!clean || !web.enabled} data-testid="web-trust-add" onClick={async () => {
          const before = web.trusted.length;
          await save({ trusted: [...web.trusted, clean] });
          const after = (await call<any>('settings')).web?.trusted?.length ?? 0;
          if (after === before && !web.trusted.includes(clean)) setErr(new Error('WEB_HOST_NOT_ALLOWED'));
          else setHost('');
        }}>{tr('添加')}</button>
      </div>
      <ErrorText error={err} />
    </div>
  );
}

function NarrativeToggle() {
  const { data, reload } = useAsync<any>(() => call('settings'), []);
  if (!data) return null;
  return (
    <label className="row small">
      <input type="checkbox" style={{ width: 'auto' }} checked={!!data.aiNarrative} data-testid="ai-narrative"
        onChange={async (e) => { await call('setSettings', { patch: { aiNarrative: e.target.checked } }); reload(); }} />{tr('交易后总结附加 AI 叙述')}</label>
  );
}
