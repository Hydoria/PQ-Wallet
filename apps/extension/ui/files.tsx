import { useEffect, useRef, useState } from 'react';
import { tr } from '@/lib/i18n';

export function downloadJson(name: string, text: string) {
  const a = document.createElement('a');
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  try {
    a.href = url;
    a.download = name;
    a.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}

// 文件选择、取消、手动粘贴都会使前一次异步读取失效。
export class LatestFile {
  private revision = 0;
  cancel() { this.revision++; }
  async read(file: File | undefined, limit: number, apply: (text: string) => void, fail: (error: string) => void) {
    const revision = ++this.revision;
    apply('');
    if (!file) return;
    if (file.size > limit) return fail(tr('文件过大，请检查文件类型。'));
    try {
      const text = await file.text();
      if (revision === this.revision) apply(text);
    } catch {
      if (revision === this.revision) fail(tr('读取文件失败，请重新选择。'));
    }
  }
}

export function useFile(limit: number, apply: (text: string) => void) {
  const reader = useRef(new LatestFile()).current;
  const [error, setError] = useState('');
  useEffect(() => () => reader.cancel(), [reader]);
  const select = (file?: File) => {
    setError('');
    void reader.read(file, limit, apply, setError);
  };
  return {
    input: {
      type: 'file', accept: '.json,application/json',
      onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        select(file);
      },
      onCancel: () => select(),
    },
    edit: (text: string) => { reader.cancel(); setError(''); apply(text); },
    error: error && <p role="alert" className="err small">{error}</p>,
  };
}

export function VerifyDownload({ text, onVerified }: { text: string; onVerified?: (ok: boolean) => void }) {
  const [match, setMatch] = useState<boolean>();
  const file = useFile(new Blob([text]).size, value => {
    setMatch(value ? value === text : undefined);
    onVerified?.(value === text);
  });
  return <div className="small">
    <label>{tr('已发起下载。请选择刚保存的文件核对内容。')}
      <input {...file.input} data-testid="verify-download" />
    </label>
    {file.error}
    {match !== undefined && <p role="status" className={match ? 'okc' : 'err'}>{match ? tr('文件内容一致') : tr('文件不匹配，请重新选择。')}</p>}
  </div>;
}
