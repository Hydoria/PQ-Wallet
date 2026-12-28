import { useEffect, useState, type ReactNode } from 'react';
import { BUILD_ID } from '@/lib/build';
import { call } from '@/lib/client';
import type { Account } from '@/lib/types';
import { Address, ErrorText } from '@/ui/components';
import { Icon, type IconName } from '@/ui/icons';
import { Avatar, CopyButton, Modal, Switch, toast } from '@/ui/kit';
import { platformAuthenticatorAvailable, registerPlatformAuthenticator } from '@/ui/webauthn';
import type { WalletState } from './App';
import { AiSettings } from './AiSettings';
import { BackupSettings } from './BackupSettings';
import { KeystoreSettings } from './KeystoreSettings';
import { tr } from '@/lib/i18n';
import { syncPrefs } from '@/ui/prefs';
import { newPasswordProblem } from '@/lib/password';

const SECTIONS: [string, string, IconName][] = [
  ['set-appearance', tr('外观与语言'), 'moon'],
  ['set-security', tr('安全与隐私'), 'shield'],
  ['set-backup', tr('备份与恢复'), 'download'],
  ['set-accounts', tr('账户'), 'user'],
  ['set-network', tr('网络'), 'globe'],
  ['set-ai', tr('AI 助手'), 'sparkles'],
  ['set-danger', tr('危险操作'), 'alert'],
  ['set-about', tr('关于 PQ Wallet'), 'info'],
];

function Section({ id, title, desc, children, danger }: { id: string; title: string; desc?: string; children: ReactNode; danger?: boolean }) {
  return (
    <section className={`card settings-section ${danger ? 'danger-zone' : ''}`} id={id}>
      <h3>{title}</h3>
      {desc && <p className="muted small" style={{ marginTop: -2 }}>{desc}</p>}
      {children}
    </section>
  );
}

function Row({ title, desc, children }: { title: ReactNode; desc?: ReactNode; children?: ReactNode }) {
  return (
    <div className="setting">
      <div className="meta"><div className="title">{title}</div>{desc && <div className="desc">{desc}</div>}</div>
      {children && <div className="row">{children}</div>}
    </div>
  );
}

const REPO = 'https://github.com/Hydoria/PQ-Wallet';

function AboutWallet() {
  const [development, setDevelopment] = useState(false);
  useEffect(() => {
    chrome.management?.getSelf().then((self) => setDevelopment(self.installType === 'development')).catch(() => {});
  }, []);
  return (
    <Section id="set-about" title={tr('关于 PQ Wallet')}>
      <Row title={tr('版本')}><span className="mono" data-testid="wallet-version">{chrome.runtime.getManifest().version}</span></Row>
      {development && <Row title={tr('构建编号')}><span className="mono small" data-testid="wallet-build">{BUILD_ID}</span></Row>}
      <div className="row wrap" style={{ justifyContent: 'space-between', paddingTop: 12 }}>
        <a href={REPO} target="_blank" rel="noopener noreferrer">GitHub <Icon name="external" size={13} /></a>
        <a href={REPO + '/blob/main/PRIVACY.md'} target="_blank" rel="noopener noreferrer">{tr('隐私政策')} <Icon name="external" size={13} /></a>
      </div>
    </Section>
  );
}

export function SettingsView({ state, reload, account }: { state: WalletState; reload: () => void; account?: number }) {
  const s = state.settings;
  const [err, setErr] = useState<unknown>();
  const [active, setActive] = useState(SECTIONS[0]![0]);
  const [net, setNet] = useState({ name: '', rpcUrl: '', rpcUrl2: '', chainId: '', nativeSymbol: 'ETH', testnet: false });
  const [pw, setPw] = useState('');
  const [mpw, setMpw] = useState('');
  const [mnemonic, setMnemonic] = useState('');
  useEffect(() => {
    const hide = () => { if (document.hidden) setMnemonic(''); };
    document.addEventListener('visibilitychange', hide);
    return () => document.removeEventListener('visibilitychange', hide);
  }, []);
  const [oldPw, setOldPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const closePassword = () => { setOldPw(''); setNewPw(''); setPwOpen(false); };
  const [pwOpen, setPwOpen] = useState(false);
  const [rename, setRename] = useState<Account | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const set = async (patch: object) => {
    await call('setSettings', { patch });
    reload();
  };
  // 语言与主题：保存后立即应用到本页（主题直接生效，语言变了会重载）
  const setPrefs = async (patch: object) => {
    const next = await call('setSettings', { patch });
    if (!syncPrefs(next)) reload();
  };
  const guard = (fn: () => Promise<void>) => async () => {
    setErr(undefined);
    try {
      await fn();
    } catch (e) {
      setErr(e);
    }
  };
  // 滚动时高亮左侧菜单当前分区
  useEffect(() => {
    const obs = new IntersectionObserver((es) => {
      const v = es.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (v) setActive(v.target.id);
    }, { rootMargin: '-80px 0px -60% 0px' });
    SECTIONS.forEach(([id]) => { const el = document.getElementById(id); if (el) obs.observe(el); });
    return () => obs.disconnect();
  }, []);
  return (
    <div className="settings-layout">
      <nav className="settings-menu" data-testid="settings-nav">
        {SECTIONS.map(([id, label, ic]) => (
          <button key={id} className={`nav-item ${active === id ? 'on' : ''}`} onClick={() => { setActive(id); document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>
            <Icon name={ic} size={16} /><span>{label}</span>
          </button>
        ))}
      </nav>
      <div className="settings-body">
        <ErrorText error={err} />

        <Section id="set-appearance" title={tr('外观与语言')}>
          <Row title={tr('语言')}>
            {/* 语言名用各自的文字写，不翻译：看不懂当前语言的人也能找到 */}
            <select value={s.language} style={{ width: 170 }} data-testid="set-language" onChange={(e) => setPrefs({ language: e.target.value })}>
              <option value="auto">{tr('跟随浏览器')}</option>
              <option value="zh">中文</option>
              <option value="en">English</option>
            </select>
          </Row>
          <Row title={tr('主题')}>
            <select value={s.theme} style={{ width: 170 }} data-testid="set-theme" onChange={(e) => setPrefs({ theme: e.target.value })}>
              <option value="system">{tr('跟随系统')}</option>
              <option value="light">{tr('亮色')}</option>
              <option value="dark">{tr('暗色')}</option>
            </select>
          </Row>
        </Section>

        <Section id="set-security" title={tr('安全与隐私')} desc={tr('交易确认方式、自动锁定和密码。')}>
          <Row title={<>{tr('系统验证')}{' '}{state.hasAuthenticator ? <span className="badge ok">{tr('已启用')}</span> : <span className="badge exp">{tr('未启用')}</span>}</>}
            desc={state.hasAuthenticator ? <span data-testid="auth-enabled">{tr('每次确认都需本人验证')}</span> : tr('现在用密码确认（较弱）')}>
            {!state.hasAuthenticator && (
              <>
                <input type="password" placeholder={tr('钱包密码')} value={pw} onChange={(e) => setPw(e.target.value)} style={{ width: 170 }} data-testid="auth-pw" />
                <button className="primary" disabled={!pw} data-testid="auth-enable" onClick={guard(async () => {
                  if (!(await platformAuthenticatorAvailable())) throw new Error(tr('本设备没有可用的系统验证'));
                  const r = await registerPlatformAuthenticator();
                  await call('registerAuthenticator', { password: pw, credentialId: r.credentialId, spki: r.spki });
                  setPw('');
                  toast(tr('系统验证已启用'));
                  reload();
                })}><Icon name="fingerprint" size={15} />{tr('启用')}</button>
              </>
            )}
          </Row>
          <Row title={tr('空闲自动锁定')} desc={tr('下次解锁后生效')}>
            <div className="input-wrap" style={{ width: 120 }}>
              <input type="number" min={1} max={240} value={s.idleMinutes} onChange={(e) => set({ idleMinutes: Number(e.target.value) })} data-testid="idle-minutes" />
              <span className="addon muted small">{tr('分钟')}</span>
            </div>
          </Row>
          <Row title={tr('钱包密码')} desc={tr('用于解锁与加密本机密钥库。')}>
            <button data-testid="change-password" onClick={() => setPwOpen(true)}><Icon name="key" size={15} />{tr('修改密码')}</button>
          </Row>
        </Section>

        <Section id="set-backup" title={tr('备份与恢复')}>
          <Row title={<>{tr('助记词')}{' '}{state.backupConfirmed ? <span className="badge ok">{tr('已核对')}</span> : <span className="badge exp">{tr('未备份')}</span>}</>} desc={tr('确认周围无人、无录屏。60 秒后隐藏。')}>
            <input type="password" placeholder={tr('输入密码以显示')} value={mpw} onChange={(e) => setMpw(e.target.value)} style={{ width: 170 }} data-testid="export-pw" />
            <button disabled={!mpw} data-testid="export-mnemonic" onClick={guard(async () => {
              const r = await call<{ mnemonic: string }>('exportMnemonic', { password: mpw });
              setMpw('');
              setMnemonic(r.mnemonic);
              setTimeout(() => setMnemonic(''), 60_000);
            })}>{tr('显示')}</button>
          </Row>
          {mnemonic && (
            <div className="reveal">
              <ol className="words">{mnemonic.split(' ').map((w, i) => <li key={i}>{w}</li>)}</ol>
              <div className="row" style={{ marginTop: 10 }}>
                <button className="ghost small" onClick={() => setMnemonic('')}><Icon name="x" size={14} />{tr('隐藏')}</button>
                {!state.backupConfirmed && <button className="primary small" onClick={guard(async () => { await call('confirmBackup'); setMnemonic(''); toast(tr('已标记为已备份')); reload(); })}>{tr('我已抄写备份')}</button>}
              </div>
            </div>
          )}
          <BackupSettings reload={reload} />
          <KeystoreSettings currentAddress={state.accounts[0]?.address} reload={reload} />
        </Section>

        <Section id="set-accounts" title={tr('账户')}>
          <div className="list flat">
            {state.accounts.map((a) => (
              <div className="list-row" key={a.index}>
                <Avatar seed={a.address} size={34} />
                <div className="meta">
                  <div className="title">{a.label} {a.index === account && <span className="badge">{tr('当前')}</span>}</div>
                  <div className="sub"><Address value={a.address} full={false} />{' '}{tr('· 派生路径 m/44\'/60\'/0\'/0/{index}', { index: a.index })}</div>
                </div>
                <CopyButton text={a.address} />
                <button className="icon-btn" title={tr('重命名')} onClick={() => setRename(a)} data-testid={`rename-${a.index}`}><Icon name="edit" size={16} /></button>
              </div>
            ))}
          </div>
          <button style={{ marginTop: 12 }} onClick={guard(async () => { await call('addAccount'); toast(tr('已添加账户')); reload(); })} data-testid="add-account"><Icon name="plus" size={15} />{tr('添加账户')}</button>
        </Section>

        <Section id="set-network" title={tr('网络')} desc={tr('RPC 只允许 https 或本机地址')}>
          <div className="form-grid">
            <div><label>{tr('名称')}</label><input placeholder={tr('例如 Anvil')} value={net.name} onChange={(e) => setNet({ ...net, name: e.target.value })} data-testid="net-name" /></div>
            <div><label>{tr('原生币符号')}</label><input value={net.nativeSymbol} onChange={(e) => setNet({ ...net, nativeSymbol: e.target.value })} /></div>
            <div className="span-2"><label>RPC URL</label><input placeholder="https://…" value={net.rpcUrl} onChange={(e) => setNet({ ...net, rpcUrl: e.target.value })} data-testid="net-rpc" /></div>
            <div className="span-2"><label>{tr('第二个 RPC URL（可选，用于交叉核对余额与 nonce）')}</label><input value={net.rpcUrl2} onChange={(e) => setNet({ ...net, rpcUrl2: e.target.value })} data-testid="net-rpc2" /></div>
            <div><label>{tr('链 ID（可选，用于核对）')}</label><input value={net.chainId} onChange={(e) => setNet({ ...net, chainId: e.target.value })} data-testid="net-chainid" /></div>
            <div className="row" style={{ alignSelf: 'end', paddingBottom: 8 }}><Switch checked={net.testnet} onChange={(v) => setNet({ ...net, testnet: v })} /><span>{tr('测试网')}</span></div>
          </div>
          <div className="row" style={{ marginTop: 14 }}>
            <button className="primary" disabled={!net.name || !net.rpcUrl} data-testid="net-add" onClick={guard(async () => {
              const n = await call('addNetwork', { network: { ...net, chainId: net.chainId ? Number(net.chainId) : undefined } });
              await call('setNetwork', { networkId: n.id });
              setNet({ name: '', rpcUrl: '', rpcUrl2: '', chainId: '', nativeSymbol: 'ETH', testnet: false });
              toast(tr('已添加并切换到 {name}', { name: n.name }));
              reload();
            })}><Icon name="plus" size={15} />{tr('添加并切换')}</button>
          </div>
          {state.networks.some((n) => n.custom) && (
            <div className="list flat" style={{ marginTop: 16 }}>
              {state.networks.filter((n) => n.custom).map((n) => (
                <div className="list-row" key={n.id}>
                  <span className="ic-circle sm"><Icon name="globe" size={15} /></span>
                  <div className="meta"><div className="title">{n.name} <span className="muted small">{tr('链 ID {chainId}', { chainId: n.chainId })}</span></div><div className="sub mono">{n.rpcUrls.join(' · ')}</div></div>
                  <button className="icon-btn" title={tr('删除网络')} onClick={guard(async () => { await call('removeNetwork', { networkId: n.id }); toast(tr('已删除网络')); reload(); })}><Icon name="trash" size={16} /></button>
                </div>
              ))}
            </div>
          )}
        </Section>

        <div id="set-ai"><AiSettings state={state} reload={reload} /></div>

        <Section id="set-danger" title={tr('危险操作')} danger>
          <Row title={tr('清除本机数据')} desc={tr('资产仍在链上，可用助记词恢复')}>
            <button className="danger" onClick={() => setResetOpen(true)} data-testid="reset-open"><Icon name="trash" size={15} />{tr('清除')}</button>
          </Row>
        </Section>
        <AboutWallet />
      </div>

      {pwOpen && (
        <Modal title={tr('修改钱包密码')} onClose={closePassword}>
          <label style={{ marginTop: 0 }}>{tr('当前密码')}</label>
          <input data-testid="change-old" type="password" value={oldPw} onChange={(e) => setOldPw(e.target.value)} autoFocus />
          <label>{tr('新密码（至少 12 个字符）')}</label>
          <input data-testid="change-new" type="password" value={newPw} onChange={(e) => setNewPw(e.target.value)} />
          <ErrorText error={err} />
          <div className="row" style={{ marginTop: 16, justifyContent: 'flex-end' }}>
            <button className="ghost" data-testid="cancel-password" onClick={closePassword}>{tr('取消')}</button>
            <button className="primary" disabled={!oldPw || !!newPasswordProblem(newPw)} onClick={guard(async () => {
              await call('changePassword', { oldPassword: oldPw, newPassword: newPw });
              setOldPw('');
              setNewPw('');
              setPwOpen(false);
              toast(tr('密码已修改，请用新密码解锁'));
              reload();
            })}>{tr('保存')}</button>
          </div>
        </Modal>
      )}
      {rename && <RenameModal account={rename} onClose={() => setRename(null)} onDone={() => { setRename(null); reload(); }} />}
      {resetOpen && <ResetModal onClose={() => setResetOpen(false)} onDone={reload} />}
    </div>
  );
}

function RenameModal({ account, onClose, onDone }: { account: Account; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(account.label);
  const [err, setErr] = useState<unknown>();
  return (
    <Modal title={tr('重命名账户')} onClose={onClose}>
      <div className="row" style={{ marginBottom: 6 }}><Avatar seed={account.address} size={30} /><Address value={account.address} full={false} /></div>
      <form onSubmit={async (e) => {
        e.preventDefault();
        try {
          await call('renameAccount', { index: account.index, label: name });
          toast(tr('已重命名'));
          onDone();
        } catch (x) { setErr(x); }
      }}>
        <label>{tr('名称')}</label>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} autoFocus data-testid="rename-input" />
        <ErrorText error={err} />
        <div className="row" style={{ marginTop: 16, justifyContent: 'flex-end' }}>
          <button type="button" className="ghost" onClick={onClose}>{tr('取消')}</button>
          <button className="primary" disabled={!name.trim()} data-testid="rename-save">{tr('保存')}</button>
        </div>
      </form>
    </Modal>
  );
}

function ResetModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState('');
  return (
    <Modal title={tr('清除本机钱包数据？')} onClose={onClose}>
      <p className="muted">{tr('删除本机全部数据。')}<b>{tr('没有助记词将无法恢复。')}</b></p>
      <label>{tr('输入“清除”以确认')}</label>
      <input value={text} onChange={(e) => setText(e.target.value)} autoFocus data-testid="reset-confirm" />
      <div className="row" style={{ marginTop: 16, justifyContent: 'flex-end' }}>
        <button className="ghost" onClick={onClose}>{tr('取消')}</button>
        <button className="danger" disabled={text.trim().toLowerCase() !== tr('清除').toLowerCase()} data-testid="reset-do" onClick={async () => {
          await call('resetWallet', { confirm: 'RESET' });
          onDone();
        }}>{tr('永久清除')}</button>
      </div>
    </Modal>
  );
}
