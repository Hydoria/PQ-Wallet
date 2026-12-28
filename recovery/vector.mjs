// Public cross-runtime fixture. Never run this on user input.
import { loadCore } from '../apps/extension/tests/e2e/harness.mjs';
import { createHash } from 'node:crypto';
import { writeFileSync, mkdirSync } from 'node:fs';
const core = await loadCore();
const words = 'abandon '.repeat(11) + 'about';
const bytes = core.backup_convert([],words,'backup-密码-123456','家庭保险箱',false,'phrase',Uint8Array.from({length:80},(_,i)=>i));
mkdirSync('target',{recursive:true});
writeFileSync('target/public-vector.pqwbackup',bytes);
console.log(createHash('sha3-512').update(bytes).digest('hex'));
