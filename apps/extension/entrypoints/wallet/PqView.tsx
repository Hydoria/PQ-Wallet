// 后量子凭证（ADR-009 首发：生成、备份、导出公钥；ADR-010：全部 NIST 抗量子签名算法）。
import { useMemo, useState } from 'react';
import { call } from '@/lib/client';
import { ErrorText, useAsync } from '@/ui/components';
import { Icon } from '@/ui/icons';
import { CopyButton, Empty, toast } from '@/ui/kit';
import { tr } from '@/lib/i18n';

interface PqCredential {
  id: string;
  suite: string;
  account: number;
  publicKey: string; // base64
  fingerprint: string;
  createdAt: number;
}

interface PqSuiteInfo {
  suite: string;
  kind: 'signature' | 'kem';
  name: string;
  family: string;
  nistLevel: number;
  standard: string;
  standardFinal: boolean;
  publicKeyLen: number;
  outputLen: number;
  status: string;
  canGenerate: boolean;
  verifiers: string[];
}

const FAMILY_TEXT: Record<string, string> = {
  'ML-DSA': tr('格密码，通用首选'),
  'SLH-DSA': tr('哈希签名，最保守；签名大，s 版慢'),
  'FN-DSA': tr('Falcon，签名最小'),
};

function kb(n: number): string {
  return n >= 1024 ? `${(n / 1024).toFixed(1)} KB` : tr('{n} 字节', { n });
}

export function PqView() {
  const { data, reload } = useAsync<PqCredential[]>(() => call('pqCredentials'), []);
  const { data: suites } = useAsync<PqSuiteInfo[]>(() => call('pqSuites'), []);
  const { data: entropy } = useAsync<{ bits: number }>(() => call('pqEntropyBits'), []);
  const [suite, setSuite] = useState('sig/ml-dsa-44/fips204/pure-hedged/v1');
  const [err, setErr] = useState<unknown>();
  const [testing, setTesting] = useState(false);
  const signing = useMemo(() => (suites ?? []).filter((s) => s.kind === 'signature' && s.canGenerate), [suites]);
  const families = useMemo(() => [...new Set(signing.map((s) => s.family))], [signing]);
  const byId = useMemo(() => new Map((suites ?? []).map((s) => [s.suite, s])), [suites]);
  const cur = byId.get(suite);
  // 12 词助记词只有 128 位熵：级别 3（192 位）、5（256 位）的凭证实际受限于 128 位。只提示，不阻止（用户 2026-12-08 决定）。
  const capped = !!cur && !!entropy && cur.nistLevel >= 3 && entropy.bits < 192;
  return (
    <>
      <p className="muted page-lead">{tr('由助记词派生，可随时恢复。目前仅用于导出公钥，资产仍由经典签名保护。实验功能。')}</p>
      <div className="card">
        <h3>{tr('生成新凭证')}</h3>
        <div className="row wrap">
          <select value={suite} onChange={(e) => setSuite(e.target.value)} style={{ maxWidth: 420 }} data-testid="pq-suite">
            {families.map((f) => (
              <optgroup key={f} label={f}>
                {signing.filter((s) => s.family === f).map((s) => (
                  <option key={s.suite} value={s.suite}>{tr('{name}（安全级别 {nistLevel}，公钥 {2}，签名 {3}）', { name: s.name, nistLevel: s.nistLevel, 2: kb(s.publicKeyLen), 3: kb(s.outputLen) })}</option>
                ))}
              </optgroup>
            ))}
          </select>
          <button className="primary" onClick={async () => {
            setErr(undefined);
            try {
              await call('createPqCredential', { suite });
              toast(tr('已生成凭证'));
              reload();
            } catch (e) {
              setErr(e);
            }
          }} data-testid="pq-create"><Icon name="plus" size={15} />{tr('生成凭证')}</button>
          <button disabled={testing} onClick={async () => {
            setErr(undefined);
            setTesting(true);
            try {
              const r = await call<{ checkedBy: string[]; ms: number }>('pqSelfTest', { suite });
              toast(tr('自检通过：{length} 个实现核对一致，用时 {ms} 毫秒', { length: r.checkedBy.length, ms: r.ms }));
            } catch (e) {
              setErr(e);
            } finally {
              setTesting(false);
            }
          }} data-testid="pq-self-test">{testing ? tr('自检中…') : tr('算法自检')}</button>
        </div>
        {cur && (
          <p className="muted small" data-testid="pq-suite-note">
            {FAMILY_TEXT[cur.family] ?? cur.family} · {cur.standard} · {cur.verifiers.length > 1 ? tr('{length} 个实现交叉核对', { length: cur.verifiers.length }) : tr('单一实现')}
            {!cur.standardFinal && <strong>{' '}{tr('· 标准未定稿')}</strong>}
          </p>
        )}
        {capped && (
          <p className="warnc small" data-testid="pq-entropy-warn">{tr('12 词助记词：实际强度最高 128 位，达不到级别 {nistLevel}。', { nistLevel: cur!.nistLevel })}</p>
        )}
        <ErrorText error={err} />
      </div>
      {data && data.length === 0 && <div className="card"><Empty icon="key" title={tr('还没有后量子凭证')} /></div>}
      {data && data.length > 0 && (
        <div className="list">
          {data.map((c) => {
            const info = byId.get(c.suite);
            return (
              <div className="list-row" key={c.id} data-testid="pq-row">
                <span className="ic-circle accent"><Icon name="key" size={17} /></span>
                <div className="meta">
                  <div className="title">{info?.name ?? c.suite} <span className="muted small">#{c.account}</span></div>
                  <div className="sub">{tr('指纹')}{' '}<span className="mono" data-testid="pq-fingerprint">{c.fingerprint}</span></div>
                </div>
                <CopyButton text={c.fingerprint} />
                <button className="small" onClick={() => {
                  const blob = new Blob([JSON.stringify({ suite: c.suite, account: c.account, publicKey: c.publicKey }, null, 2)], { type: 'application/json' });
                  const a = document.createElement('a');
                  a.href = URL.createObjectURL(blob);
                  a.download = `pq-public-key-${info?.name ?? 'key'}-${c.account}.json`;
                  a.click();
                }}><Icon name="download" size={14} />{tr('导出公钥')}</button>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
