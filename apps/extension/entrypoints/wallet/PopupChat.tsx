// 弹窗底栏的 AI 页签：在弹窗里直接对话。
// 默认绑定钱包当前选中的对象（一个网络上的一个账户或保险箱）；用户明确要求查看全部钱包时，
// AI 调用 listAllWallets，由用户在对话里点“允许”后才拿到全部钱包的只读概况。
import { useEffect, useState } from 'react';
import { call } from '@/lib/client';
import { scopeKey, type AiScope } from '@/lib/ai-scope';
import { tr } from '@/lib/i18n';
import { ErrorText, useAsync } from '@/ui/components';
import { Icon } from '@/ui/icons';
import { Conversation, type ConvRow, type ScopeInfo } from '../chat/conversation';
import '../chat/chat.css';

export function PopupChat({ scope, onSettings }: { scope: AiScope | null; onSettings: () => void }) {
  const key = scope ? scopeKey(scope) : '';
  const cfg = useAsync<{ config: unknown }>(() => call('aiConfig'), []);
  const scopes = useAsync<{ current: ScopeInfo; options: ScopeInfo[] }>(() => call('aiScope'), [key]);
  const list = useAsync<ConvRow[]>(() => call('chatList'), [key]);
  // 当前对象的对话：进入它最近的一个；“新对话”清空
  const [conv, setConv] = useState<string | null | undefined>(undefined);
  useEffect(() => setConv(undefined), [key]);
  const info = scopes.data?.options.find((o) => o.key === key) ?? (scopes.data?.current.key === key ? scopes.data.current : undefined);
  const latest = list.data?.find((c) => c.scopeKey === key)?.id ?? null;
  const id = conv === undefined ? latest : conv;

  if (cfg.error || scopes.error) return <div className="ai-pane-msg"><ErrorText error={cfg.error ?? scopes.error} /></div>;
  if (!cfg.data || !scopes.data || !list.data) return <div className="ai-pane-msg"><div className="spinner" /></div>;
  if (!cfg.data.config) {
    return (
      <div className="ai-pane-msg" data-testid="popup-ai-setup">
        <div className="ic-circle accent"><Icon name="sparkles" size={22} /></div>
        <b>{tr('尚未配置 AI 服务')}</b>
        <p className="small muted">{tr('在设置里填好 AI 服务后，就能在这里直接对话。')}</p>
        <button className="primary" onClick={onSettings}>{tr('去设置')}</button>
      </div>
    );
  }
  if (!info) return <div className="ai-pane-msg small muted" data-testid="popup-ai-unavailable">{tr('当前选择暂不支持 AI 对话')}</div>;
  return (
    <div className="ai-pane" data-testid="popup-ai" data-scope={info.key}>
      <div className="ai-bar">
        <span className="ai-bar-ic"><Icon name="sparkles" size={14} /></span>
        <span className="meta" data-testid="popup-ai-scope">
          <span className="t">{tr('AI 助手')}</span>
          <span className="s">{tr('默认只操作「{subject}」', { subject: info.subject })}</span>
        </span>
        <button className="icon-btn" disabled={!id} onClick={() => setConv(null)} data-testid="popup-ai-new" title={tr('新对话')} aria-label={tr('新对话')}><Icon name="plus" size={17} /></button>
        <button className="icon-btn" onClick={() => { chrome.tabs.create({ url: chrome.runtime.getURL('/chat.html') }); window.close(); }} data-testid="popup-ai-full" title={tr('AI 助手（新标签页）')} aria-label={tr('AI 助手（新标签页）')}><Icon name="external" size={16} /></button>
      </div>
      <Conversation key={`${info.key}|${id ?? 'new'}`} id={id} scope={info} compact onChanged={(c) => { if (c) setConv(c); list.reload(); }} />
    </div>
  );
}
