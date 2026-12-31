import { SessionBoundary } from '@/ui/session';
import { watchBackground } from '@/ui/stale';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../../ui/ui.css';
import type { HydoriaDraft } from './HydoriaView';
import { App } from './App';
import { parseAgentDraft } from './HydoriaAccounts';

watchBackground();
const root = createRoot(document.getElementById('root')!);
const agentDraft = parseAgentDraft(location.hash);
if (location.hash.startsWith('#haccounts?')) history.replaceState(null, '', '#haccounts');
function render(initialDraft?: HydoriaDraft) {
  root.render(<StrictMode><SessionBoundary><App initialDraft={initialDraft} agentDraft={agentDraft} /></SessionBoundary></StrictMode>);
}

const handoff = /^#hdev\/([a-f0-9-]{36})$/.exec(location.hash);
if (handoff) {
  history.replaceState(null, '', '#hdev');
  const channel = new BroadcastChannel(handoff[1]!);
  const finish = (draft?: HydoriaDraft) => {
    clearTimeout(timeout);
    channel.close();
    render(draft);
    void chrome.tabs.getCurrent().then(tab => { if (tab?.id) return chrome.tabs.update(tab.id, { active: true }); });
  };
  const timeout = setTimeout(() => finish(), 5000);
  channel.onmessage = ({ data }) => finish(data);
  channel.postMessage('ready');
} else render();
