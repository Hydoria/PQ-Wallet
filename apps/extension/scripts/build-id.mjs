// 构建编号：由源码内容算出（同样的源码得到同样的编号，不破坏可复现构建）。
// 页面和后台各带一份；浏览器里后台还是旧的、页面文件已是新的时，页面据此提示重新加载。
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** 在 apps/extension 目录下调用。路径用相对路径，换个目录构建编号不变。 */
export function buildId() {
  const h = createHash('sha256');
  const walk = (dir) => {
    for (const name of readdirSync(dir).sort()) {
      if (name === '.DS_Store') continue;
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else h.update(p).update(readFileSync(p));
    }
  };
  for (const d of ['background', 'entrypoints', 'lib', 'ui', 'public']) walk(d);
  for (const f of ['wxt.config.ts', 'package.json']) h.update(f).update(readFileSync(f));
  return `b-${h.digest('hex').slice(0, 16)}`;
}
