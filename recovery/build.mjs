// Dedicated offline-only module. No remote resources at runtime.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const ts = createRequire(new URL('../apps/extension/package.json',import.meta.url))('typescript');
process.chdir(fileURLToPath(new URL('..',import.meta.url)));
const dir = 'dist/recovery';
mkdirSync(dir,{recursive:true});
execFileSync('cargo',['build','--locked','-p','pqw-backup','--lib','--features','offline','--release','--target','wasm32-unknown-unknown'],{stdio:'inherit'});
execFileSync('wasm-bindgen',['--target','no-modules','--no-typescript','--out-dir','target/offline',
  join(process.env.CARGO_TARGET_DIR || 'target','wasm32-unknown-unknown/release/pqw_backup.wasm')]);
const wasm = readFileSync('target/offline/pqw_backup_bg.wasm').toString('base64');
const glue = readFileSync('target/offline/pqw_backup.js','utf8');
const ui = ts.transpileModule(readFileSync('apps/extension/ui/recovery.ts','utf8'),{
  compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext},
}).outputText.replace('export function recovery','function recovery');
const js = glue + '\n' + ui + '\n' + `
wasm_bindgen.initSync({module:Uint8Array.from(atob('${wasm}'),c=>c.charCodeAt(0))});
let zh=navigator.language.startsWith('zh');
const button=document.querySelector('button');
let dispose;
function render(){
  dispose?.();
  document.documentElement.lang=zh?'zh':'en';
  document.querySelector('h1').textContent=zh?'离线备份与恢复':'Offline backup & recovery';
  document.querySelector('header small').textContent=zh?'仅在本机处理 · 无需联网':'On this device · No connection required';
  button.textContent=zh?'English':'简体中文';
  dispose=recovery(document.querySelector('main'),{load:async()=>wasm_bindgen,zh});
}
button.onclick=()=>{
  // A blocking dialog pauses the automatic mnemonic concealment timer.
  document.querySelector('[data-testid="v31-hide"]:not([hidden])')?.click();
  const pending = [...document.querySelectorAll('main input')].some(el=>el.type!=='radio' && el.type!=='checkbox' && el.value)
    || !document.querySelector('[data-testid="v31-check"]').hidden;
  if(pending && !window.confirm(zh?'切换语言将清空本次输入和回读进度。继续吗？':'Changing language clears your entries and verification progress. Continue?')) return;
  zh=!zh;
  render();
};
render();
`;
if (/<\/script/i.test(js)) throw Error('Unexpected script terminator');
const digest = createHash('sha256').update(js).digest('base64');
const html = `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${digest}' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; connect-src 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>PQ Wallet Backup 3.1 · Offline</title>
<style>
 :root{color-scheme:light;--surface:#fff;--surface-3:#eff1f7;--text:#121b32;--text-2:#424e67;--line:#e0e5f0;--line-strong:#bcc6da;--accent:#5648d8;--accent-hover:#4436c6;--accent-soft:#efedff;--accent-text:#483ac2;--danger:#a32832;--danger-soft:#fff0ef;--warn:#884a00;--warn-soft:#fff4dc;--ok:#11684b;--ok-soft:#e0f7ee}
@media(prefers-color-scheme:dark){:root{color-scheme:dark;--surface:#192236;--surface-3:#0f1728;--text:#eef2ff;--text-2:#c3cce0;--line:#303d57;--line-strong:#51617d;--accent-text:#c3bbff;--accent-soft:#322e59;--danger:#ffb7b7;--danger-soft:#48212d;--warn:#ffd99c;--warn-soft:#44341e;--ok:#88ecc1;--ok-soft:#163c33}body{background-color:#0e1525}}
body{margin:0 auto;max-width:640px;padding:clamp(16px,5vh,54px) 16px 72px;color:var(--text);font:15px/1.5 system-ui;background:var(--surface-3)}
header{display:flex;gap:12px;align-items:center}
header b{background:linear-gradient(135deg,#6a5cff,#4a8bff 55%,#22b9c8);color:white;padding:9px;border-radius:14px;font-size:18px;box-shadow:0 5px 14px #5648d82b}
header strong,header small{display:block}header small{color:var(--text-2)}
header button{margin-left:auto;border:1px solid var(--line-strong);background:var(--surface);color:var(--text-2);border-radius:20px;padding:8px 13px;white-space:nowrap;cursor:pointer}
h1{font-size:clamp(23px,5vw,32px);letter-spacing:-.035em;margin:32px 0 18px}
main section{box-shadow:0 6px 26px #14295408}
${readFileSync('apps/extension/ui/recovery.css','utf8')}
</style></head><body><header><b aria-hidden="true">PQ</b><div><strong>PQ Wallet · V3.1</strong><small></small></div><button type="button"></button></header><h1></h1><main></main><script>${js}</script></body></html>`;
writeFileSync(dir+'/PQ-Wallet-Offline.html',html);
writeFileSync(dir+'/SHA256SUMS.txt',createHash('sha256').update(html).digest('hex')+'  PQ-Wallet-Offline.html\n');
