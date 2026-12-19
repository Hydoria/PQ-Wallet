// 创建 / 导入钱包、助记词备份校验、系统验证登记（ADR-004 §3）。
import { useMemo, useState, type ReactNode } from 'react';
import { call } from '@/lib/client';
import { ErrorText } from '@/ui/components';
import { Icon } from '@/ui/icons';
import { Callout, LogoMark } from '@/ui/kit';
import { PrefToggles } from '@/ui/PrefToggles';
import { platformAuthenticatorAvailable, registerPlatformAuthenticator } from '@/ui/webauthn';
import { RestoreFromFile } from './BackupSettings';
import { KeystoreImport } from './KeystoreSettings';
import { tr } from '@/lib/i18n';
import { newPasswordProblem, passwordScore } from '@/lib/password';

type Step = 'choose' | 'create' | 'show' | 'verify' | 'import' | 'auth' | 'restore' | 'keystore' | 'network';

const FLOW: Record<Step, number> = { choose: 0, create: 1, import: 1, restore: 1, keystore: 1, show: 2, verify: 3, auth: 4, network: 5 };

/** 引导页外框：居中卡片、品牌、进度点。 */
function Shell({ step, title, lead, children, onBack }: { step: Step; title: string; lead?: string; children: ReactNode; onBack?: () => void }) {
  const total = step === 'import' || step === 'restore' || step === 'keystore' || FLOW[step] === 0 ? 0 : 5;
  return (
    <div className="center-shell">
      <PrefToggles className="corner" />
      <div className="center-card" key={step}>
        <div className="row" style={{ marginBottom: 6 }}>
          {onBack ? <button className="icon-btn" onClick={onBack} aria-label={tr('返回')}><Icon name="chevronLeft" /></button> : <span style={{ width: 30 }} />}
          <span className="spacer" />
          <div className="brand" style={{ padding: 0 }}><span className="brand-mark"><LogoMark /></span><span>PQ Wallet</span></div>
          <span className="spacer" />
          <span style={{ width: 30 }} />
        </div>
        {total > 0 && <div className="steps-dots">{Array.from({ length: total }, (_, i) => <i key={i} className={i < FLOW[step] ? 'on' : ''} />)}</div>}
        <h2>{title}</h2>
        {lead && <p className="lead">{lead}</p>}
        {children}
      </div>
    </div>
  );
}

export function Onboarding({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState<Step>('choose');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [phrase, setPhrase] = useState('');
  const [mnemonic, setMnemonic] = useState<string[]>([]);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [err, setErr] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const checks = useMemo(() => {
    if (mnemonic.length === 0) return [];
    const idx = new Set<number>();
    const r = crypto.getRandomValues(new Uint32Array(8));
    for (const x of r) if (idx.size < 3) idx.add(x % mnemonic.length);
    return [...idx].sort((a, b) => a - b);
  }, [mnemonic]);

  const pwOk = !newPasswordProblem(pw) && pw === pw2;

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setErr(undefined);
    try {
      await fn();
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  }

  if (step === 'choose')
    return (
      <Shell step={step} title={tr('欢迎使用 PQ Wallet')} lead={tr('勇敢面对后量子加密和AI，钥匙只在你手里')}>
        <div className="option-list">
          <button className="option primary-opt" onClick={() => setStep('create')} data-testid="go-create">
            <span className="ic"><Icon name="plus" size={20} /></span>
            <span><strong>{tr('创建新钱包')}</strong><span className="muted">{tr('生成新的助记词，约 1 分钟')}</span></span>
          </button>
          <button className="option" onClick={() => setStep('import')} data-testid="go-import">
            <span className="ic"><Icon name="key" size={20} /></span>
            <span><strong>{tr('导入助记词')}</strong><span className="muted">{tr('已有 12 或 24 个单词的助记词')}</span></span>
          </button>
          <button className="option" onClick={() => setStep('restore')} data-testid="go-restore">
            <span className="ic"><Icon name="upload" size={20} /></span>
            <span><strong>{tr('从备份文件恢复')}</strong><span className="muted">{tr('使用本钱包导出的加密备份')}</span></span>
          </button>
          <button className="option" onClick={() => setStep('keystore')} data-testid="go-keystore">
            <span className="ic"><Icon name="lock" size={20} /></span>
            <span><strong>{tr('导入 Keystore 文件')}</strong><span className="muted">{tr('使用本钱包导出的 keystore 文件和它的密码')}</span></span>
          </button>
        </div>
        <div className="feature-row">
          <span><Icon name="shieldCheck" size={15} />{tr('逐项核对的确认窗口')}</span>
          <span><Icon name="vault" size={15} />{tr('ML-DSA 多签保险箱')}</span>
          <span><Icon name="layers" size={15} />{tr('EVM · 比特币 · Hydoria')}</span>
        </div>
      </Shell>
    );

  const passwordFields = (
    <>
      <label>{tr('设置密码')}</label>
      <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} data-testid="pw" autoComplete="new-password" placeholder={tr('至少 12 个字符')} />
      <PwMeter pw={pw} />
      <label>{tr('再次输入密码')}</label>
      <input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} data-testid="pw2" autoComplete="new-password" />
      {pw2 && pw !== pw2 && <p className="err small">{tr('两次输入不一致')}</p>}
      <p className="hint">{tr('密码用于解锁和加密本机密钥库，无法找回。')}</p>
    </>
  );

  if (step === 'restore')
    return (
      <Shell step={step} title={tr('从备份文件恢复')} onBack={() => setStep('choose')}>
        <RestoreFromFile onDone={onDone} onBack={() => setStep('choose')} />
      </Shell>
    );

  if (step === 'keystore')
    return (
      <Shell step={step} title={tr('导入 Keystore 文件')} onBack={() => setStep('choose')}>
        <KeystoreImport onDone={onDone} onBack={() => setStep('choose')} />
      </Shell>
    );

  if (step === 'create')
    return (
      <Shell step={step} title={tr('设置密码')} lead={tr('创建时使用 Argon2id 加密，可能需要几秒钟。')} onBack={() => setStep('choose')}>
        {passwordFields}
        <ErrorText error={err} />
        <button className="primary large block" style={{ marginTop: 18 }} disabled={!pwOk || busy} data-testid="create" onClick={() => run(async () => {
          const r = await call<{ mnemonic: string }>('createWallet', { password: pw });
          setMnemonic(r.mnemonic.split(' '));
          setStep('show');
        })}>{busy ? tr('正在创建…') : tr('创建钱包')}</button>
      </Shell>
    );

  if (step === 'show')
    return (
      <Shell step={step} title={tr('备份助记词')} lead={tr('按顺序抄写在纸上，妥善保管。')}>
        <Callout kind="warn" title={tr('任何人拿到助记词都能转走你的资产')}>{tr('不要截图、存网盘或发给任何人。')}</Callout>
        <ol className="words" data-testid="mnemonic">
          {mnemonic.map((w, i) => <li key={i}>{w}</li>)}
        </ol>
        <button className="primary large block" style={{ marginTop: 16 }} onClick={() => setStep('verify')} data-testid="written">{tr('我已抄写，下一步')}</button>
      </Shell>
    );

  if (step === 'verify')
    return (
      <Shell step={step} title={tr('核对助记词')} lead={tr('按抄写的内容填入下面几个单词。')} onBack={() => setStep('show')}>
        {checks.map((i) => (
          <div key={i}>
            <label>{tr('第 {0} 个单词', { 0: i + 1 })}</label>
            <input value={answers[i] ?? ''} onChange={(e) => setAnswers({ ...answers, [i]: e.target.value })} data-testid={`word-${i}`} autoComplete="off" />
          </div>
        ))}
        <ErrorText error={err} />
        <button className="primary large block" style={{ marginTop: 18 }} data-testid="verify" disabled={busy} onClick={() => run(async () => {
          if (!checks.every((i) => (answers[i] ?? '').trim().toLowerCase() === mnemonic[i])) throw new Error(tr('单词不匹配，请重新核对'));
          await call('confirmBackup');
          setMnemonic([]);
          setStep('auth');
        })}>{tr('完成核对')}</button>
      </Shell>
    );

  if (step === 'import')
    return (
      <Shell step={step} title={tr('导入助记词')} onBack={() => setStep('choose')}>
        <label style={{ marginTop: 0 }}>{tr('助记词（12 或 24 个单词，用空格分隔）')}</label>
        <textarea rows={3} value={phrase} onChange={(e) => setPhrase(e.target.value)} data-testid="phrase" autoComplete="off" spellCheck={false} className="mono-input" />
        {phrase.trim() && <p className="hint">{tr('{length} 个单词', { length: phrase.trim().split(/\s+/).length })}</p>}
        {passwordFields}
        <ErrorText error={err} />
        <button className="primary large block" style={{ marginTop: 18 }} disabled={!pwOk || !phrase.trim() || busy} data-testid="import" onClick={() => run(async () => {
          await call('importWallet', { phrase, password: pw });
          setPhrase('');
          setStep('auth');
        })}>{busy ? tr('正在导入…') : tr('导入钱包')}</button>
      </Shell>
    );

  if (step === 'network') {
    const start = (networkId: string) => run(async () => {
      await call('setNetwork', { networkId });
      onDone();
    });
    return (
      <Shell step={step} title={tr('从哪里开始？')} lead={tr('之后可随时切换。')}>
        <div className="option-list">
          <button className="option" disabled={busy} onClick={() => start('eip155:84532')} data-testid="start-testnet">
            <span className="ic"><Icon name="sparkles" size={20} /></span>
            <span><strong>{tr('先在测试网体验')}{' '}<span className="badge">{tr('推荐')}</span></strong><span className="muted">{tr('Base Sepolia，测试币无真实价值')}</span></span>
          </button>
          <button className="option" disabled={busy} onClick={() => start('eip155:1')} data-testid="start-mainnet">
            <span className="ic"><Icon name="wallet" size={20} /></span>
            <span><strong>{tr('直接使用以太坊主网')}</strong><span className="muted">{tr('真实资产')}</span></span>
          </button>
        </div>
        <ErrorText error={err} />
      </Shell>
    );
  }

  // step === 'auth'
  return (
    <Shell step={step} title={tr('启用系统验证')} lead={tr('确认交易时用 Touch ID、Windows Hello 或设备密码验证本人。')}>
      <div className="auth-art"><Icon name="fingerprint" size={44} /></div>
      <ErrorText error={err} />
      <button className="primary large block" style={{ marginTop: 16 }} disabled={busy} data-testid="enable-auth" onClick={() => run(async () => {
        if (!(await platformAuthenticatorAvailable())) throw new Error(tr('本设备没有可用的系统验证'));
        const r = await registerPlatformAuthenticator();
        await call('registerAuthenticator', { password: pw, credentialId: r.credentialId, spki: r.spki });
        setPw('');
        setPw2('');
        setStep('network');
      })}>{tr('启用（推荐）')}</button>
      <button className="ghost block" style={{ marginTop: 8 }} data-testid="skip-auth" onClick={() => { setPw(''); setPw2(''); setStep('network'); }}>{tr('暂不启用，用密码确认')}</button>
    </Shell>
  );
}

function PwMeter({ pw }: { pw: string }) {
  if (!pw) return null;
  const problem = newPasswordProblem(pw);
  const score = passwordScore(pw);
  const label = problem === 'PASSWORD_TOO_SHORT' ? tr('太短（至少 12 个字符）') : problem ? tr('太容易被猜中') : [tr('弱'), tr('一般'), tr('良好'), tr('强'), tr('很强')][score];
  return (
    <div className="pw-meter" data-score={score}>
      {[0, 1, 2, 3].map((i) => <i key={i} className={i < score ? 'on' : ''} />)}
      <span>{label}</span>
    </div>
  );
}
