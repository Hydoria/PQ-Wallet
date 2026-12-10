import { useState } from 'react';
import { call } from '@/lib/client';
import { ErrorText } from '@/ui/components';
import { Icon } from '@/ui/icons';
import { toast } from '@/ui/kit';
import { tr } from '@/lib/i18n';

export function BackupSettings({ reload: _reload }: { reload: () => void }) {
  const [err, setErr] = useState<unknown>();
  return (
    <div className="setting">
      <div className="meta">
        <div className="title">{tr('完整备份文件（加密）')}</div>
        <div className="desc">{tr('含加密的助记词、账户、保险箱和设置。恢复时需要钱包密码。')}</div>
        <ErrorText error={err} />
      </div>
      <button data-testid="export-backup" onClick={async () => {
        setErr(undefined);
        try {
          const b = await call('exportBackup');
          const blob = new Blob([JSON.stringify(b, null, 2)], { type: 'application/json' });
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = `pq-wallet-backup-${new Date().toISOString().slice(0, 10)}.json`;
          a.click();
          toast(tr('备份文件已导出'));
        } catch (e) {
          setErr(e);
        }
      }}><Icon name="download" size={15} />{tr('导出')}</button>
    </div>
  );
}

export function RestoreFromFile({ onDone, onBack }: { onDone: () => void; onBack: () => void }) {
  const [text, setText] = useState('');
  const [pw, setPw] = useState('');
  const [err, setErr] = useState<unknown>();
  const [warn, setWarn] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  return (
    <div>
      <label style={{ marginTop: 0 }}>{tr('备份文件')}</label>
      <input type="file" accept="application/json,.json" onChange={async (e) => setText((await e.target.files?.[0]?.text()) ?? '')} data-testid="backup-file" />
      <label>{tr('备份时的钱包密码')}</label>
      <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} data-testid="backup-pw" />
      <div className="row" style={{ marginTop: 18 }}>
        <button className="ghost" onClick={onBack}>{tr('返回')}</button>
        <button className="primary large" style={{ flex: 1 }} disabled={!text || !pw || busy} data-testid="restore" onClick={async () => {
          setBusy(true);
          setErr(undefined);
          try {
            const r = await call('importBackup', { text, password: pw });
            setWarn(r.warnings);
            setPw('');
            if (r.warnings.length <= 1) onDone();
          } catch (e) {
            setErr(e);
          } finally {
            setBusy(false);
          }
        }}>{busy ? tr('正在恢复…') : tr('恢复')}</button>
      </div>
      {warn.length > 0 && (
        <div className="callout warn" style={{ display: 'block', marginTop: 12 }}>
          {warn.map((w) => <p key={w} className="warnc small">{w}</p>)}
          <button onClick={onDone}>{tr('继续')}</button>
        </div>
      )}
      <ErrorText error={err} />
    </div>
  );
}
