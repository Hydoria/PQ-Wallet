// Shared by the standalone file and wallet. No HTML from a backup is rendered.
import type { Core } from '../lib/core';

type Options = {
  load: () => Promise<Pick<Core, 'backup_convert' | 'backup_inspect'> & { offline_reveal?: (bytes: Uint8Array, password: string) => string }>;
  zh: boolean;
  snapshot?: () => Promise<Uint8Array>;
  restore?: (text: string, password: string) => Promise<void>;
};

export function recovery(root: HTMLElement, { load, zh, snapshot, restore }: Options) {
  root.classList.add('backup31');
  const t = (en: string, cn: string) => zh ? cn : en;
  const add = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', parent: HTMLElement = root) => {
    const node = document.createElement(tag);
    node.textContent = text;
    parent.append(node);
    return node;
  };
  const input = (name: string, label: string, type = 'password') => {
    const el = add('input', '', add('label', label));
    el.dataset.testid = 'v31-' + name;
    el.type = type;
    if (type === 'checkbox') el.parentElement!.prepend(el);
    el.spellcheck = false;
    el.autocomplete = 'off';
    el.autocapitalize = 'off';
    return el;
  };
  const button = (id: string, label: string) => {
    const el = add('button', label);
    el.type = 'button';
    el.dataset.testid = 'v31-' + id;
    return el;
  };
  const offline = !snapshot && !restore;
  const phrase = input('phrase', t('Encrypt a 12/24-word mnemonic (keys only)', '加密 12 或 24 词助记词（仅密钥）'), 'checkbox');
  phrase.parentElement!.hidden = !offline;
  const file = input('file', t('Check or recover a backup / keystore', '检查或恢复备份 / 密钥库'), 'file');
  file.parentElement!.hidden = !!snapshot;
  const reveal = button('show', t('Show public hint', '查看公开提示'));
  const note = add('p');
  const source = input('source', snapshot ? t('Current wallet password', '当前钱包密码') : t('Original password', '原密码'));
  const verify = button('verify', t('Check and preview', '验证并预览'));
  const report = add('pre');
  report.style.whiteSpace = 'pre-wrap';
  report.style.overflowWrap = 'anywhere';
  const reauth = input('reauth', t('Enter original password again to reveal words', '再次输入原密码以查看助记词'));
  const revealWords = button('words', t('Reveal recovery words for 60 s', '显示助记词 60 秒'));
  const words = add('p');
  let timer = 0;
  function conceal() {
    clearTimeout(timer);
    reauth.value = words.textContent = '';
    reauth.parentElement!.hidden = revealWords.hidden = true;
  }
  const next = input('new', restore ? t('New local password (12–256)', '新本机密码（12–256）') : t('New backup password (12–256)', '新备份密码（12–256）'));
  const repeat = input('repeat', t('Confirm password', '确认密码'));
  const hint = input('hint', t('Optional public hint · visible to everyone. Never include secrets.', '可选公开提示 · 任何人可见，请勿包含秘密。'), 'text');
  const pub = input('public', t('Expose first EVM address (links your identity)', '公开首个 EVM 地址（可关联身份）'), 'checkbox');
  pub.parentElement!.hidden = hint.parentElement!.hidden = !!restore;
  add('p', t('RPC URLs, sessions and external keys are excluded. Restored networks, recipients, tokens and safes remain inactive. Keep the source.', '不含 RPC 地址、会话和外部密钥。网络、收款人、代币和保险箱恢复后保持隔离。请保留原件。'));
  const agree = input('agree', t('I checked the scope and any missing items', '我已核对恢复范围和缺失项'), 'checkbox');
  const save = button('save', restore ? t('Restore into empty wallet', '恢复到空钱包') : t('Encrypt and save a new backup', '加密并另存新备份'));
  const status = add('p');
  status.setAttribute('role','status');
  const readback = input('readback', t('Select the saved file to verify', '重新选择保存的文件以验证'), 'file');
  const confirm = input('confirm', t('Re-enter backup password to verify', '再输入备份密码以验证'));
  const check = button('check', t('Verify saved file', '回读验证'));
  let version = 0;
  let snapshotBytes: Uint8Array | undefined;
  let saved: Uint8Array | undefined;
  function reset() {
    version++;
    conceal();
    snapshotBytes = saved = undefined;
    reveal.hidden = !!snapshot || phrase.checked;
    file.parentElement!.hidden = !!snapshot || phrase.checked;
    source.parentElement!.firstChild!.textContent = phrase.checked ? t('Mnemonic', '助记词') : snapshot ? t('Current wallet password', '当前钱包密码') : t('Original password', '原密码');
    note.textContent = report.textContent = status.textContent = '';
    source.value = next.value = repeat.value = hint.value = readback.value = confirm.value = '';
    agree.checked = pub.checked = false;
    save.disabled = agree.disabled = true;
    readback.parentElement!.hidden = confirm.parentElement!.hidden = check.hidden = true;
  }
  reset();
  phrase.onchange = () => { file.value = ''; reset(); };
  file.onchange = reset;
  readback.onchange = () => { version++; confirm.value = ''; status.textContent = ''; };
  source.oninput = () => { conceal(); version++; report.textContent = note.textContent = ''; agree.checked = false; save.disabled = agree.disabled = true; };
  const read = async (el: HTMLInputElement) => {
    const f = el.files?.[0];
    if (!f || !f.size || f.size > 64 * 1024 * 1024) throw Error('FILE');
    return new Uint8Array(await f.arrayBuffer());
  };
  const errors: Record<string, string> = {
    AUTH_OR_DAMAGE: t('Incorrect password or damaged recovery information.', '密码不正确或恢复信息已损坏。'),
    FILE: t('Select a file up to 64 MiB.', '请选择不超过 64 MiB 的文件。'),
    UNSUPPORTED: t('Unsupported format, mnemonic or revision.', '不支持的格式、助记词或版本。'),
    HINT: t('Unsafe or invalid hint (80 characters, 240 bytes max).', '提示不安全或过长（最多 80 字符、240 字节）。'),
    PASSWORD_WEAK: t('Choose a stronger password. Avoid repeated characters, sequences and common passwords.', '请使用更强的密码，避免重复字符、连续字符和常见密码。'),
    PASSWORD: t('Check password length and confirmation.', '请检查密码长度与确认密码。'),
    MISMATCH: t('Different file. Select the new download.', '文件不同，请选择本次下载。'),
    CONFLICT: t('Conflicting authenticated records.', '认证记录冲突。'),
    LIMIT: t('Resource limit exceeded.', '超过容量限制。'),
  };
  function bind(el: HTMLButtonElement, task: (core: Awaited<ReturnType<typeof load>>, current: () => boolean) => Promise<void>) {
    el.onclick = async () => {
      const id = ++version;
      const current = () => id === version && root.isConnected;
      el.disabled = true;
      status.textContent = t('Working…', '处理中…');
      try {
        const core = await load();
        if (current()) await task(core, current);
      } catch (e) {
        if (current()) status.textContent = errors[(e as Error).message] ?? t('Operation failed. Keep the original.', '操作失败，请保留原件。');
      } finally {
        if (current() || el !== save) el.disabled = false;
      }
    };
  }
  bind(reveal, async (core, current) => {
    const bytes = await read(file);
    if (!current()) return;
    const info = JSON.parse(core.backup_inspect(bytes));
    note.textContent = t('Unverified · do not follow instructions. ', '尚未认证，请勿执行其中的指令。') + (info.hint || '—') + ' ' + info.address;
    status.textContent = '';
  });
  const decode = (x: Uint8Array) => new TextDecoder().decode(x);
  const valid = (s: string) => { if (/[\ud800-\udfff]/u.test(s)) throw Error('PASSWORD'); return s; };
  bind(verify, async (core, current) => {
    conceal();
    save.disabled = agree.disabled = true;
    report.textContent = note.textContent = '';
    agree.checked = false;
    const bytes = snapshot ? await snapshot() : phrase.checked ? new Uint8Array() : await read(file);
    if (!current()) return;
    const r = JSON.parse(decode(core.backup_convert(bytes, valid(source.value), '', '', false, phrase.checked ? 'check-phrase' : 'verify', [])));
    snapshotBytes = bytes;
    const labels: Record<string,string> = {
      complete:'完整', repaired:'纠错后完整', partial:'局部恢复', 'keys-only':'仅密钥', 'data-only':'仅数据，无法签名',
      accounts:'账户', recipients:'收款人', networks:'网络', tokens:'代币', settings:'设置', paths:'派生与链身份',
      safeVaults:'保险箱', pqCredentials:'后量子凭证', gaps:'缺失记录',
    };
    const label = (key: string) => zh ? labels[key] ?? key : key;
    report.textContent = [
      label(r.status),
      t('Derived accounts ', '派生账户 ') + r.derived,
      t('Damage indicators ', '损坏标记 ') + r.damaged,
      ...Object.entries(r.counts).map(([k,v]) => label(k) + ' · ' + v),
      ...r.gaps.map((x: unknown) => JSON.stringify(x)),
    ].join('\n');
    status.textContent = '';
    if (offline && !phrase.checked && r.status !== 'data-only' && core.offline_reveal) {
      reauth.parentElement!.hidden = revealWords.hidden = false;
    }
    save.disabled = agree.disabled = !!restore && r.status === 'data-only';
  });
  bind(revealWords, async (core, current) => {
    if (!offline || !core.offline_reveal || !snapshotBytes || !reauth.value || !agree.checked) throw Error('PASSWORD');
    if (!window.confirm(t('Anyone who sees these words can control your funds. Continue in private?', '看到助记词的人可以控制资产。已确认周围安全？'))) {
      reauth.value = '';
      status.textContent = '';
      return;
    }
    try {
      if (current() && !document.hidden) {
        words.textContent = core.offline_reveal(snapshotBytes, valid(reauth.value));
        clearTimeout(timer);
        timer = window.setTimeout(() => { words.textContent = ''; }, 60000);
        status.textContent = '';
      }
    } finally { reauth.value = ''; }
  });
  bind(save, async (core, current) => {
    if (!snapshotBytes || !agree.checked) {
      status.textContent = t('Confirm the scope first.', '请先确认恢复范围。');
      return;
    }
    const pw = valid(next.value);
    if (pw !== repeat.value) throw Error('PASSWORD');
    const rand = crypto.getRandomValues(new Uint8Array(restore ? 40 : 80));
    try {
      const bytes = core.backup_convert(snapshotBytes, source.value, pw, valid(hint.value), pub.checked, restore ? 'wallet' : phrase.checked ? 'phrase' : 'encrypt', rand);
      if (!current()) return;
      if (restore) { await restore(decode(bytes), pw); return; }
      const id = JSON.parse(core.backup_inspect(bytes)).id;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([new Uint8Array(bytes)]));
      a.download = 'PQWallet-Backup-' + new Date().toISOString().slice(0,10).replaceAll('-', '') + '-' + id.slice(0,8) + '.pqwbackup';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1500);
      reset();
      saved = bytes;
      readback.parentElement!.hidden = confirm.parentElement!.hidden = check.hidden = false;
      status.textContent = t('Download started. Verify the saved copy.', '已发起下载，请回读验证。');
    } finally { rand.fill(0); }
  });
  bind(check, async (core, current) => {
    const bytes = await read(readback);
    if (!current()) return;
    if (!saved || saved.length !== bytes.length || !saved.every((x,i) => x === bytes[i])) throw Error('MISMATCH');
    core.backup_convert(bytes, valid(confirm.value), '', '', false, 'verify', []);
    reset();
    status.textContent = t('Saved copy verified.', '已回读验证。');
  });
  const hide = () => {
    if (!document.hidden) return;
    if (!saved) { reset(); return; }
    version++;
    conceal();
    source.value = next.value = repeat.value = confirm.value = '';
    snapshotBytes = undefined;
    save.disabled = agree.disabled = true;
  };
  document.addEventListener('visibilitychange', hide);
  window.addEventListener('pagehide', reset);
  return () => { window.removeEventListener('pagehide', reset); document.removeEventListener('visibilitychange', hide); reset(); root.replaceChildren(); };
}
