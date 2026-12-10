// 把 deployments/<chainId>.json 写成扩展内置的保险箱合约地址表（apps/extension/lib/safe-deployments.gen.ts）。
//   node contracts/export-deployments.mjs
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(here, 'deployments');
const out = {};
for (const f of readdirSync(dir).filter((x) => /^\d+\.json$/.test(x)).sort()) {
  const d = JSON.parse(readFileSync(path.join(dir, f), 'utf8'));
  out[d.chainId] = d;
}
const ts = `// 由 contracts/export-deployments.mjs 生成，勿手改。保险箱基础合约（CREATE2 确定性部署）按链 ID 列出。
import type { SafeDeployment } from './types';

export const SAFE_DEPLOYMENTS: Record<number, SafeDeployment> = ${JSON.stringify(out, null, 2)};
`;
writeFileSync(path.join(here, '../apps/extension/lib/safe-deployments.gen.ts'), ts);
console.log('chains:', Object.keys(out).join(', '));
