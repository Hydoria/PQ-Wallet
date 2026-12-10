import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
// 从 assets/logo*.svg 生成 public/icon/*.png。16 和 32 用小尺寸版（点更少更大，对齐像素）。
// 用法：node scripts/make-icons.mjs（Chrome 路径同端到端测试，可用 CHROME_PATH 指定）
import { CHROME } from '../tests/e2e/harness.mjs';
const exe = CHROME;
const b = await chromium.launch({ executablePath: exe, headless: false, args: ['--headless=new'] });
const p = await b.newPage({ deviceScaleFactor: 1 });
for (const [size, src, name] of [[16, 'logo-small', '16'], [32, 'logo-small', '32'], [48, 'logo', '48'], [128, 'logo', '128']]) {
  await p.setContent(`<body style="margin:0;background:transparent"><div id="x" style="width:${size}px;height:${size}px">${readFileSync(`assets/${src}.svg`, 'utf8').replace('<svg ', '<svg width="100%" height="100%" style="display:block" ')}</div>`);
  const path = `public/icon/${name}.png`;
  await (await p.$('#x')).screenshot({ path, omitBackground: true });
}
await b.close();
