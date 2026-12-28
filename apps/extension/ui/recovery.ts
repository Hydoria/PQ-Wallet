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
  const section = (step: string, title: string) => {
    const box = add('section');
    const h = add('h2', title, box);
    h.tabIndex = -1;
    h.dataset.step = step;
    return box;
  };
  const start = section('1', snapshot ? t('Verify wallet', '验证钱包') : restore ? t('Choose a backup', '选择备份') : t('Choose a source', '选择来源'));
  const modes = add('div', '', start);
  modes.className = 'modes';
  modes.hidden = !offline;
  const mode = (id: string, text: string) => {
    const radio = input(id, text, 'radio');
    radio.name = 'recovery-source';
    modes.append(radio.parentElement!);
    return radio;
  };
  const fromFile = mode('from-file', t('Backup file', '备份文件'));
  fromFile.checked = true;
  const phrase = mode('phrase', t('Recovery words', '助记词'));
  const guide = add('p', '', start);
  const file = input('file', t('Backup or keystore', '备份或密钥库文件'), 'file');
  file.parentElement!.hidden = !!snapshot;
  const reveal = button('show', t('Show public hint', '查看公开提示'));
  const note = add('p');
  const source = input('source', snapshot ? t('Current wallet password', '当前钱包密码') : t('Original password', '原密码'));
  const verify = button('verify', t('Check and preview', '验证并预览'));
  start.append(file.parentElement!, reveal, note, source.parentElement!, verify);
  const review = section('2', t('Review recovery', '核对恢复内容'));
  const report = add('pre', '', review);
  const warning = add('p', '', review);
  warning.className = 'notice';
  const agree = input('agree', t('I checked the scope and any missing items', '我已核对恢复范围和缺失项'), 'checkbox');
  review.append(agree.parentElement!);
  report.style.whiteSpace = 'pre-wrap';
  report.style.overflowWrap = 'anywhere';
  const reauth = input('reauth', t('Enter original password again to reveal words', '再次输入原密码以查看助记词'));
  const revealWords = button('words', t('Reveal recovery words for 60 s', '显示助记词 60 秒'));
  const words = add('p');
  const hideWords = button('hide', t('Hide words now', '立即隐藏助记词'));
  words.className = 'secret';
  review.append(reauth.parentElement!, revealWords, words, hideWords);
  let timer = 0;
  function eraseWords() {
    clearTimeout(timer);
    words.textContent = '';
    hideWords.hidden = true;
  }
  hideWords.onclick = eraseWords;

  function conceal() {
    eraseWords();
    reauth.value = '';
    reauth.parentElement!.hidden = revealWords.hidden = true;
  }
  const next = input('new', restore ? t('New local password (12–256)', '新本机密码（12–256）') : t('New backup password (12–256)', '新备份密码（12–256）'));
  const repeat = input('repeat', t('Confirm password', '确认密码'));
  const hint = input('hint', t('Optional public hint · visible to everyone. Never include secrets.', '可选公开提示 · 任何人可见，请勿包含秘密。'), 'text');
  const pub = input('public', t('Expose first EVM address (links your identity)', '公开首个 EVM 地址（可关联身份）'), 'checkbox');
  pub.parentElement!.hidden = hint.parentElement!.hidden = !!restore;
  const output = section('3', restore ? t('Set a local password', '设置本机密码') : t('Encrypt a new copy', '加密新副本'));
  output.append(next.parentElement!, repeat.parentElement!, hint.parentElement!, pub.parentElement!);
  const save = button('save', restore ? t('Restore into empty wallet', '恢复到空钱包') : t('Encrypt and save a new backup', '加密并另存新备份'));
  output.append(save);
  const status = add('p');
  status.setAttribute('role','status');
  const readback = input('readback', t('Select the saved file to verify', '重新选择保存的文件以验证'), 'file');
  const confirm = input('confirm', t('Re-enter backup password to verify', '再输入备份密码以验证'));
  const check = button('check', t('Verify saved file', '回读验证'));
  const readStep = section('4', t('Verify your download', '核对下载的副本'));
  const filename = add('p', '', readStep);
  const restart = button('restart', t('Start over without verifying', '跳过回读并重新开始'));
  readStep.append(readback.parentElement!, confirm.parentElement!, check, restart);
  for (const action of [verify, save, check]) action.className = 'primary';
  for (const action of [reveal, restart, hideWords]) action.className = 'secondary';
  const focusStep = (box: HTMLElement) => {
    box.querySelector('h2')?.focus({ preventScroll: true });
    box.scrollIntoView({ block: 'start' });
  };
  function picker(el: HTMLInputElement) {
    const label = el.parentElement!;
    label.className = 'picker';
    const row = add('span', '', label);
    add('b', t('Choose file', '选择文件'), row);
    const name = add('bdi', '', row);
    const refresh = () => { name.textContent = el.files?.[0]?.name || t('No file selected', '尚未选择文件'); };
    el.addEventListener('change', refresh);
    return refresh;
  }
  const updateFile = picker(file);
  const updateReadback = picker(readback);
  let version = 0;
  let snapshotBytes: Uint8Array | undefined;
  let saved: Uint8Array | undefined;
  function reset() {
    version++;
    conceal();
    snapshotBytes = saved = undefined;
    start.hidden = false;
    review.hidden = output.hidden = readStep.hidden = true;
    guide.textContent = phrase.checked
      ? t('Enter 12 or 24 words in order. This backs up keys only.', '按顺序输入 12 或 24 个助记词。仅备份密钥。')
      : snapshot ? t('Verify your current password before exporting.', '导出前请验证当前钱包密码。')
      : t('Select a .pqwbackup or JSON file up to 64 MiB. Keep the original.', '选择不超过 64 MiB 的 .pqwbackup 或 JSON 文件。请保留原件。');
    reveal.disabled = !file.files?.length;
    status.dataset.kind = '';
    filename.textContent = '';
    reveal.hidden = !!snapshot || phrase.checked;
    file.parentElement!.hidden = !!snapshot || phrase.checked;
    source.parentElement!.firstChild!.textContent = phrase.checked ? t('Mnemonic', '助记词') : snapshot ? t('Current wallet password', '当前钱包密码') : t('Original password', '原密码');
    note.textContent = report.textContent = status.textContent = '';
    source.value = next.value = repeat.value = hint.value = readback.value = confirm.value = '';
    updateFile();
    updateReadback();
    agree.checked = pub.checked = false;
    save.disabled = agree.disabled = true;
    readback.parentElement!.hidden = confirm.parentElement!.hidden = check.hidden = true;
  }
  reset();
  restart.onclick = () => { file.value = ''; reset(); focusStep(start); };
  fromFile.onchange = phrase.onchange = () => { file.value = ''; reset(); };
  file.onchange = reset;
  readback.onchange = () => { version++; confirm.value = ''; status.textContent = ''; };
  source.oninput = () => {
    conceal();
    version++;
    snapshotBytes = undefined;
    review.hidden = output.hidden = true;
    report.textContent = status.textContent = '';
    next.value = repeat.value = hint.value = '';
    pub.checked = agree.checked = false;
    save.disabled = agree.disabled = true;
  };
  agree.onchange = () => { if (!agree.checked) { eraseWords(); reauth.value = ''; } };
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
    SCOPE: t('Review and confirm the recovery scope first.', '请先核对并确认恢复范围。'),
    REAUTH: t('Re-enter the original password.', '请再次输入原密码。'),
    DIFFERENT: t('Passwords do not match.', '两次输入的密码不一致。'),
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
      el.after(status);
      status.dataset.kind = '';
      status.textContent = t('Working…', '处理中…');
      try {
        const core = await load();
        if (current()) await task(core, current);
      } catch (e) {
        if (current()) {
          status.dataset.kind = 'error';
          status.textContent = errors[(e as Error).message] ?? t('Operation failed. Keep the original.', '操作失败，请保留原件。');
          status.scrollIntoView({ block: 'nearest' });
        }
      } finally {
        if (el === reveal) el.disabled = !file.files?.length;
        else if (current() || el !== save) el.disabled = false;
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
    review.hidden = output.hidden = true;
    snapshotBytes = undefined;
    save.disabled = agree.disabled = true;
    report.textContent = note.textContent = '';
    agree.checked = false;
    const bytes = snapshot ? await snapshot() : phrase.checked ? new Uint8Array() : await read(file);
    if (!current()) return;
    const r = JSON.parse(decode(core.backup_convert(bytes, valid(source.value), '', '', false, phrase.checked ? 'check-phrase' : 'verify', [])));
    snapshotBytes = bytes;
    const labels: Record<string,string> = {
      complete:'完整', repaired:'纠错后完整', partial:'局部恢复', 'keys-only':'仅密钥', 'data-only':'仅数据，无法签名',
      accounts:'备份中的账户记录', recipients:'收款人', networks:'网络', tokens:'代币', settings:'设置', paths:'派生与链身份',
      safeVaults:'保险箱', pqCredentials:'后量子凭证', gaps:'缺失记录',
    };
    const english: Record<string, string> = {
      accounts: 'saved account records', safeVaults: 'multisig safes', pqCredentials: 'post-quantum credentials', paths: 'derivation paths and chain IDs',
      gaps: 'missing records',
    };
    const label = (key: string) => (zh ? labels : english)[key] ?? key;
    const kinds = ['', 'accounts', 'networks', 'recipients', 'tokens', 'settings', 'pqCredentials', 'safeVaults', 'gaps', 'paths'];
    const gapText = (gap: { type?: number; missing?: number; id?: number }) => {
      const kind = kinds[gap?.type ?? 0];
      return kind && Number.isInteger(gap?.missing)
        ? t('Missing', '缺失') + ' · ' + label(kind) + ' × ' + gap.missing + ' (#' + gap.id + ')'
        : t('The missing records could not be counted.', '无法确定缺失记录数量。');
    };
    report.dataset.state = r.status;
    report.textContent = [
      label(r.status),
      t('Derivable accounts · ', '可派生账户 · ') + r.derived,
      t('Damage indicators · ', '损坏标记 · ') + r.damaged,
      ...Object.entries(r.counts).map(([k,v]) => label(k) + ' · ' + v),
      ...r.gaps.map(gapText),
    ].join('\n');
    status.textContent = '';
    review.hidden = false;
    output.hidden = !!restore && r.status === 'data-only';
    pub.parentElement!.hidden = !!restore || r.status === 'data-only';
    if (pub.parentElement!.hidden) pub.checked = false;
    const scopeNote = r.status === 'data-only'
      ? t('No signing keys recovered. You can only save the remaining data offline.', '未恢复签名密钥。仅可用离线工具另存剩余数据。')
      : r.status === 'keys-only'
      ? t('Keys only. Previous accounts and settings may be missing.', '仅密钥来源。可能缺少历史账户与设置。')
      : r.status === 'partial'
      ? t('Some records are missing. Another copy may recover more.', '部分记录缺失，请尝试其他副本以恢复更多数据。')
      : '';
    warning.textContent = [scopeNote, t('Keep the original. RPC URLs, sessions and external keys are excluded. Networks, recipients, tokens and safes stay inactive after V3.1 recovery.', '请保留原件。不含 RPC 地址、会话及外部密钥。V3.1 恢复后网络、收款人、代币和保险箱保持隔离。')].filter(Boolean).join(' ');
    focusStep(review);
    if (offline && !phrase.checked && r.status !== 'data-only' && core.offline_reveal) {
      reauth.parentElement!.hidden = revealWords.hidden = false;
    }
    save.disabled = agree.disabled = !!restore && r.status === 'data-only';
  });
  bind(revealWords, async (core, current) => {
    eraseWords();
    if (!agree.checked) throw Error('SCOPE');
    if (!offline || !core.offline_reveal || !snapshotBytes || !reauth.value) throw Error('REAUTH');
    if (!window.confirm(t('Anyone who sees these words can control your funds. Continue in private?', '看到助记词的人可以控制资产。已确认周围安全？'))) {
      reauth.value = '';
      status.textContent = '';
      return;
    }
    try {
      if (current() && !document.hidden) {
        words.textContent = core.offline_reveal(snapshotBytes, valid(reauth.value));
        clearTimeout(timer);
        hideWords.hidden = false;
        timer = window.setTimeout(eraseWords, 60000);
        status.textContent = '';
      }
    } finally { reauth.value = ''; }
  });
  bind(save, async (core, current) => {
    if (!snapshotBytes || !agree.checked) throw Error('SCOPE');
    eraseWords();
    const pw = valid(next.value);
    if (pw !== repeat.value) throw Error('DIFFERENT');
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
      file.value = '';
      start.hidden = true;
      readStep.hidden = false;
      filename.textContent = a.download;
      filename.after(status);
      focusStep(readStep);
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
    start.before(status);
    status.dataset.kind = 'success';
    status.textContent = t('Saved copy verified.', '已回读验证。');
    status.scrollIntoView({ block: 'nearest' });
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
