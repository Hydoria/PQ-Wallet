#!/usr/bin/env node
// 核对已安装的 PQ Wallet 与 GitHub 发布的安装包是否一致。
// Check that an installed copy of PQ Wallet matches the zip published on GitHub Releases.
//
//   node tools/verify-extension.mjs <已安装的插件目录 | installed extension dir> <pq-wallet-x.y.z.zip>
//
// 逐个文件比 SHA-256。Chrome 应用商店安装时会额外加 _metadata/ 目录，并在 manifest.json 里
// 加 key、update_url 两项；这三处差异会被忽略，其余任何不同都会报出来。
// The Chrome Web Store adds a _metadata/ folder and the "key" / "update_url" fields in
// manifest.json. Those are ignored; any other difference is reported.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { tmpdir } from 'node:os';

const [installed, zip] = process.argv.slice(2);
if (!installed || !zip || !existsSync(installed) || !existsSync(zip)) {
  console.error('用法 / usage: node tools/verify-extension.mjs <installed-dir> <pq-wallet-x.y.z.zip>');
  process.exit(2);
}

const sha = (buf) => createHash('sha256').update(buf).digest('hex');
console.log(`zip SHA-256: ${sha(readFileSync(zip))}`);
console.log('请把上面这行和发布页的 SHA256SUMS.txt 对一下 / compare it with SHA256SUMS.txt on the release page.\n');

const ref = mkdtempSync(join(tmpdir(), 'pqw-verify-'));
try {
  try {
    execFileSync('tar', ['-xf', zip, '-C', ref], { stdio: 'ignore' });
  } catch {
    execFileSync('unzip', ['-q', zip, '-d', ref], { stdio: 'ignore' });
  }

  const list = (root) => {
    const out = new Map();
    const walk = (dir) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else out.set(relative(root, p).split(sep).join('/'), p);
      }
    };
    walk(root);
    return out;
  };
  const a = list(ref);
  const b = list(installed);
  const ignored = (f) => f.startsWith('_metadata/') || f === '.DS_Store' || f.endsWith('/.DS_Store');

  const manifest = (p) => {
    const m = JSON.parse(readFileSync(p, 'utf8'));
    delete m.key;
    delete m.update_url;
    const canon = (v) => Array.isArray(v) ? v.map(canon)
      : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v;
    return JSON.stringify(canon(m));
  };

  const problems = [];
  for (const [f, p] of a) {
    if (ignored(f)) continue;
    const q = b.get(f);
    if (!q) { problems.push(`缺少 / missing: ${f}`); continue; }
    const same = f === 'manifest.json' ? manifest(p) === manifest(q) : sha(readFileSync(p)) === sha(readFileSync(q));
    if (!same) problems.push(`不同 / differs: ${f}`);
  }
  for (const f of b.keys()) if (!ignored(f) && !a.has(f)) problems.push(`多出 / extra: ${f}`);

  if (problems.length) {
    console.log('不一致 / MISMATCH');
    for (const x of problems) console.log('  ' + x);
    process.exitCode = 1;
  } else {
    console.log(`一致 / MATCH（${[...a.keys()].filter((f) => !ignored(f)).length} 个文件 / files）`);
  }
} finally {
  rmSync(ref, { recursive: true, force: true });
}
