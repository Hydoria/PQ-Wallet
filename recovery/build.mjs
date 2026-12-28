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
  button.textContent=zh?'English':'简体中文';
  dispose=recovery(document.querySelector('main'),{load:async()=>wasm_bindgen,zh});
}
button.onclick=()=>{zh=!zh;render()};
render();
`;
if (/<\/script/i.test(js)) throw Error('Unexpected script terminator');
const digest = createHash('sha256').update(js).digest('base64');
const html = `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${digest}' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; connect-src 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>PQ Wallet Backup 3.1 · Offline</title>
<style>
body{margin:4vh auto;padding:0 18px;max-width:570px;background:#f1f4fa;color:#172139;font:16px/1.5 system-ui}
header{display:flex;align-items:center;justify-content:space-between}h1{font-size:22px}
main{background:white;padding:24px;border-radius:18px;box-shadow:0 6px 32px #20376912;display:grid;gap:12px}
main>*{min-width:0}p,pre{margin:0;overflow-wrap:anywhere;font-size:14px}p:empty,pre:empty{display:none}
input:not([type=checkbox]){width:100%;padding:10px;box-sizing:border-box;border:1px solid #aab6cb;border-radius:8px;margin-top:4px}
button{background:#3546ba;border:0;border-radius:9px;padding:11px 16px;color:white;font-weight:600;cursor:pointer}
button:disabled{opacity:.55}input[type=checkbox]{float:left;margin:5px 10px 0 0}
[role=status]{font-weight:600;color:#3444a8}pre{background:#f0f4ff;padding:12px}
</style></head><body><header><h1>PQ Wallet Backup 3.1 · Offline</h1><button></button></header><main></main><script>${js}</script></body></html>`;
writeFileSync(dir+'/PQ-Wallet-Offline.html',html);
writeFileSync(dir+'/SHA256SUMS.txt',createHash('sha256').update(html).digest('hex')+'  PQ-Wallet-Offline.html\n');
