// 更新内置的 Hydoria TypeScript SDK（浏览器包）。
//   node scripts/update-hydoria-sdk.mjs <Hydoria-Exchange 仓库路径>
// 只读取源仓库：复制 sdk/typescript/dist/browser/index.js，记录提交与 SHA-256，
// 并核对 vendor/hydoria-sdk/index.d.ts 里声明的每个导出在新包里都存在（不存在则不覆盖）。
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const vendor = path.resolve(here, '../vendor/hydoria-sdk');
const repo = process.argv[2];
if (!repo) {
  console.error('用法：node scripts/update-hydoria-sdk.mjs <Hydoria-Exchange 仓库路径>');
  process.exit(1);
}
const src = path.join(repo, 'sdk/typescript/dist/browser/index.js');
const bytes = readFileSync(src);
const sha = createHash('sha256').update(bytes).digest('hex');
const git = (...a) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8' }).trim();
const commit = git('rev-parse', '--short=9', 'HEAD');
const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
const fileCommit = git('log', '-1', '--format=%h %cs', '--', 'sdk/typescript/dist/browser/index.js');
const pkg = JSON.parse(readFileSync(path.join(repo, 'sdk/typescript/package.json'), 'utf8'));

const mod = await import(pathToFileURL(src).href);
const dts = readFileSync(path.join(vendor, 'index.d.ts'), 'utf8');
const declared = [...dts.matchAll(/export (?:function|class) (\w+)/g)].map((m) => m[1]);
const missing = declared.filter((n) => !(n in mod));
if (missing.length) {
  console.error(`新包缺少钱包使用的导出：${missing.join(', ')}。未覆盖，请先更新 index.d.ts 与调用代码。`);
  process.exit(1);
}

writeFileSync(path.join(vendor, 'index.js'), bytes);
const readme = readFileSync(path.join(vendor, 'README.md'), 'utf8')
  .replace(/^- 来源：.*$/m, `- 来源：Hydoria-Exchange \`sdk/typescript/dist/browser/index.js\`，分支 ${branch}，提交 ${commit}（文件最后修改于 ${fileCommit.replace(' ', '，')}）`)
  .replace(/^- SHA-256：.*$/m, `- SHA-256：\`${sha}\``)
  .replace(/^- 包名：.*$/m, `- 包名：${pkg.name} ${pkg.version}`);
writeFileSync(path.join(vendor, 'README.md'), readme);
console.log(`已更新：${commit}，${bytes.length} 字节，SHA-256 ${sha}。请运行 pnpm test 与端到端测试。`);
