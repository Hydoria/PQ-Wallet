// Keystore 文件导入导出（设置 → 备份与恢复；首次使用时也可以从 keystore 导入）。
import { useState } from 'react';
import { call } from '@/lib/client';
import { ErrorText } from '@/ui/components';
import { Icon } from '@/ui/icons';
import { Modal, toast } from '@/ui/kit';
import { tr } from '@/lib/i18n';

/** 只读出文件里用于识别的公开字段；真正的校验在后台完成。 */
function peek(text: string): { address: string; wordCount: number; createdAt: string } | null {
  try {
    const k = JSON.parse(text);
    if (k?.format !== 'pqw-keystore' || typeof k.address !== 'string') return null;
    return { address: k.address, wordCount: Number(k.wordCount) || 0, createdAt: String(k.createdAt ?? '').slice(0, 10) };
  } catch {
    return null;
  }
}

const short = (a: string) => (a.length > 12 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a);

function download(fileName: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

export function KeystoreSettings({ currentAddress, reload }: { currentAddress?: string; reload: () => void }) {
  const [err, setErr] = useState<unknown>();
  const [open, setOpen] = useState(false);
  return (
    <div className="setting">
      <div className="meta">
        <div className="title">{tr('Keystore 文件（加密）')}</div>
        <div className="desc">{tr('只含加密的助记词，用钱包密码打开（Argon2id + AES-256-GCM，抗量子）。适合换设备或重装时导入。')}</div>
        <ErrorText error={err} />
      </div>
      <button data-testid="export-keystore" onClick={async () => {
        setErr(undefined);
        try {
          const r = await call<{ fileName: string; keystore: unknown }>('exportKeystore');
          download(r.fileName, r.keystore);
          toast(tr('Keystore 文件已导出：{name}', { name: r.fileName }));
        } catch (e) {
          setErr(e);
        }
      }}><Icon name="download" size={15} />{tr('导出')}</button>
      <button data-testid="import-keystore" onClick={() => { setErr(undefined); setOpen(true); }}><Icon name="upload" size={15} />{tr('导入')}</button>
      {open && (
        <Modal title={tr('导入 Keystore 文件')} onClose={() => setOpen(false)} testid="keystore-modal">
          <KeystoreImport currentAddress={currentAddress} onBack={() => setOpen(false)} onDone={(r) => {
            setOpen(false);
            toast(r.sameWallet ? tr('同一个钱包：已换成 keystore 的密码，其它数据保留') : tr('已导入 keystore 钱包'));
            if (r.weakPassword) toast(tr('这个 keystore 的密码偏弱，建议在“安全与隐私”里修改钱包密码'), 'info');
            reload();
          }} />
        </Modal>
      )}
    </div>
  );
}

/** 导入表单。currentAddress 有值表示本机已有钱包：需要当前密码，并在换成另一个钱包前确认。 */
export function KeystoreImport({ currentAddress, onDone, onBack }: { currentAddress?: string; onDone: (r: { sameWallet: boolean; replaced: boolean; weakPassword: boolean }) => void; onBack: () => void }) {
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [pw, setPw] = useState('');
  const [cur, setCur] = useState('');
  const [ack, setAck] = useState(false);
  const [err, setErr] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const info = text ? peek(text) : null;
  const exists = !!currentAddress;
  const same = !!info && !!currentAddress && info.address.toLowerCase() === currentAddress.toLowerCase();
  const needAck = exists && !!info && !same;
  return (
    <div>
      <label style={{ marginTop: 0 }}>{tr('Keystore 文件')}</label>
      <input type="file" accept="application/json,.json" data-testid="keystore-file" onChange={async (e) => {
        const f = e.target.files?.[0];
        setName(f?.name ?? '');
        setText((await f?.text()) ?? '');
        setAck(false);
      }} />
      {text && !info && <p className="err small">{tr('这不是本钱包导出的 keystore 文件')}</p>}
      {info && (
        <p className="hint" data-testid="keystore-info">
          {tr('钱包地址 {address} · {words} 词助记词 · 导出于 {date}', { address: short(info.address), words: info.wordCount, date: info.createdAt })}
          {exists && <><br />{same ? tr('与本机当前钱包相同：导入后改用 keystore 的密码，其它数据保留。') : tr('与本机当前钱包不同。')}</>}
        </p>
      )}
      <label>{tr('Keystore 密码（导出时的钱包密码）')}</label>
      <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} data-testid="keystore-pw" />
      {exists && (
        <>
          <label>{tr('本机当前钱包的密码')}</label>
          <input type="password" value={cur} onChange={(e) => setCur(e.target.value)} data-testid="keystore-current-pw" />
        </>
      )}
      {needAck && (
        <div className="callout warn" style={{ display: 'block', marginTop: 12 }}>
          <p className="warnc small"><b>{tr('导入另一个钱包会清除本机全部钱包数据')}</b>{tr('（账户名、网络、保险箱记录、AI 对话等）。没有当前钱包的助记词将无法找回。')}</p>
          <label className="row" style={{ gap: 8, marginTop: 8 }}>
            <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} data-testid="keystore-ack" />
            {tr('我已备份当前钱包的助记词，确认替换')}
          </label>
        </div>
      )}
      <ErrorText error={err} />
      <div className="row" style={{ marginTop: 18 }}>
        <button className="ghost" onClick={onBack}>{tr('返回')}</button>
        <button className={needAck ? 'danger large' : 'primary large'} style={{ flex: 1 }} disabled={!info || !pw || (exists && !cur) || (needAck && !ack) || busy} data-testid="keystore-import" onClick={async () => {
          setBusy(true);
          setErr(undefined);
          try {
            const r = await call<{ sameWallet: boolean; replaced: boolean; weakPassword: boolean }>('importKeystore', { text, password: pw, currentPassword: exists ? cur : undefined });
            setPw('');
            setCur('');
            onDone(r);
          } catch (e) {
            setErr(e);
          } finally {
            setBusy(false);
          }
        }}>{busy ? tr('正在导入…') : needAck ? tr('替换并导入') : tr('导入')}</button>
      </div>
      {name && <p className="hint small">{name}</p>}
    </div>
  );
}
