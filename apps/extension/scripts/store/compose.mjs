// 把原始画面排成商店要求的尺寸：截图 1280x800，小宣传图 440x280，大宣传图 1400x560。输出不带透明通道。
import { readFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { CHROME } from '../../tests/e2e/harness.mjs';
const [raw, out] = process.argv.slice(2);
const root = path.resolve(import.meta.dirname, '../..');
const logo = `data:image/svg+xml;base64,${readFileSync(path.join(root, 'assets/logo.svg')).toString('base64')}`;
const img = (n) => `data:image/png;base64,${readFileSync(path.join(raw, n)).toString('base64')}`;
const T = {
  zh: {
    name: 'PQ Wallet',
    tag: '勇敢面对后量子加密和AI，钥匙只在你手里',
    notes: ['风险等级一眼可见', '地址首尾高亮，防仿冒地址', '第一次付款的地址会提醒', '手续费上限写明', '发送前先模拟一遍'],
    shots: [
      ['1-assets', '钥匙只在你手里', '助记词和私钥只存在本机并加密，不上传任何服务器。以太坊、比特币、多账户。'],
      ['2-confirm', '每笔交易，单独核对', '转账和授权都要在独立的确认窗口里由你亲自批准。'],
      ['4-chat', 'AI 助手只能看和提议', '查余额、查授权、转账前模拟。它不能批准任何交易，批准永远是你。'],
      ['3-pq', '为后量子时代做准备', '内置 ML-DSA 等 NIST 标准抗量子算法的凭证和多签保险箱。'],
      ['5-popup', '点一下图标就能用', '弹窗里收发和查记录。亮色暗色、中文英文随时切换。', '5-popup-history'],
    ],
  },
  en: {
    name: 'PQ Wallet',
    tag: 'Face post-quantum cryptography and AI boldly. Your keys stay in your hands.',
    notes: ['Risk level at a glance', 'Ends highlighted to spot fakes', 'First-time recipient warning', 'Maximum fee stated', 'Simulated before sending'],
    shots: [
      ['1-assets', 'Your keys stay in your hands', 'Your recovery phrase and keys are encrypted on this device and never uploaded. Ethereum, Bitcoin, multiple accounts.'],
      ['2-confirm', 'Check every transaction', 'Every transfer and approval must be approved by you in a separate confirmation window.'],
      ['4-chat', 'An AI that can look and propose', 'Balances, approvals, a dry run before you send. It can never approve a transaction. Only you can.'],
      ['3-pq', 'Ready for the post-quantum era', 'Credentials and a multisig vault built on ML-DSA and other NIST post-quantum algorithms.'],
      ['5-popup', 'One click from the toolbar', 'Send, receive and review activity in the popup. Light or dark, English or Chinese.', '5-popup-history'],
    ],
  },
};
const css = `*{box-sizing:border-box}html,body{margin:0}body{font-family:Inter,-apple-system,"PingFang SC","Helvetica Neue",sans-serif;color:#fff;background:linear-gradient(135deg,#5b5cf0 0%,#4a7df5 55%,#2bbfd0 100%);overflow:hidden}
.brand{display:flex;align-items:center;gap:12px;font-weight:700;font-size:22px}.brand img{width:40px;height:40px;border-radius:10px;box-shadow:0 4px 14px rgba(0,0,0,.2)}
h1{margin:0;font-weight:750;letter-spacing:-.01em}p{margin:0;opacity:.92}
.frame{border-radius:14px;box-shadow:0 24px 60px rgba(10,15,60,.38);display:block}`;
const shotHtml = (lang, [a, title, sub, b]) => {
  const narrow = a.startsWith('2-') || a.startsWith('5-');
  const brand = `<div class="brand"><img src="${logo}">${T[lang].name}</div>`;
  if (!narrow) return `<style>${css}body{width:1280px;height:800px;display:flex;flex-direction:column;align-items:center;padding:34px 64px 0}
.top{width:100%;display:flex;align-items:center;gap:36px;height:150px}.top .t{flex:1;display:flex;flex-direction:column;gap:10px}h1{font-size:${lang === 'zh' ? 40 : 36}px;line-height:1.15}p{font-size:${lang === 'zh' ? 19 : 17.5}px;line-height:1.5}
.wide{width:960px;border-radius:14px 14px 0 0;margin-top:18px}</style>
<div class="top">${brand}<div class="t"><h1>${title}</h1><p>${sub}</p></div></div><img class="frame wide" src="${img(`${lang}-${a}.png`)}">`;
  if (a.startsWith('2-')) {
    // 确认窗口居中，右侧用标注点出要点
    const k = 720 / 740, notes = T[lang].notes;
    const ys = [27, 357, 384, 518, 640].map((y) => 40 + y * k);
    const pos = [66, 382, 432, 544, lang === 'zh' ? 663 : 672];
    return `<style>${css}body{width:1280px;height:800px;background:radial-gradient(900px 600px at 62% 45%,#3b3fd8 0%,#1c1f6b 55%,#12143f 100%)}
.txt{position:absolute;left:64px;top:0;bottom:0;width:360px;display:flex;flex-direction:column;justify-content:center;gap:22px}h1{font-size:${lang === 'zh' ? 38 : 38}px;line-height:1.15}p{font-size:${lang === 'zh' ? 20 : 18.5}px;line-height:1.55}
.win{position:absolute;left:470px;top:40px;height:720px;box-shadow:0 0 0 1px rgba(255,255,255,.12),0 30px 80px rgba(0,0,0,.55),0 0 120px rgba(110,120,255,.45)}
.n{position:absolute;left:918px;display:flex;align-items:center;transform:translateY(-50%)}.n i{width:9px;height:9px;border-radius:50%;background:#ffd166;box-shadow:0 0 0 4px rgba(255,209,102,.28)}.n b{width:var(--w);flex:none;height:2px;background:linear-gradient(90deg,#ffd166,rgba(255,255,255,.5))}
.n span{background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.28);backdrop-filter:blur(6px);padding:9px 14px;border-radius:12px;font-size:${lang === 'zh' ? 17 : 15}px;font-weight:600;white-space:nowrap}</style>
<div class="txt">${brand}<h1>${title}</h1><p>${sub}</p></div><img class="frame win" src="${img(`${lang}-${a}.png`)}">
${notes.map((t, i) => `<div class="n" style="top:${pos[i]}px;--w:${[46, 90, 46, 90, 46][i]}px;left:${i === 0 ? 908 : 914}px"><i></i><b></b><span>${t}</span></div>`).join('')}`;
  }
  const h1 = 560, h2 = 560;
  return `<style>${css}body{width:1280px;height:800px;display:flex;align-items:center;gap:48px;padding:0 40px 0 64px}
.txt{flex:0 0 380px;display:flex;flex-direction:column;gap:22px}h1{font-size:${lang === 'zh' ? 40 : 38}px;line-height:1.15}p{font-size:${lang === 'zh' ? 20 : 18.5}px;line-height:1.55}
.imgs{flex:1;display:flex;gap:28px;align-items:center;justify-content:center}</style>
<div class="txt">${brand}<h1>${title}</h1><p>${sub}</p></div>
<div class="imgs"><img class="frame" style="height:${h1}px" src="${img(`${lang}-${a}.png`)}">${b ? `<img class="frame" style="height:${h2}px" src="${img(`${lang}-${b}.png`)}">` : ''}</div>`;
};
const tile = (lang, w, h) => `<style>${css}body{width:${w}px;height:${h}px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:${h * 0.06}px;text-align:center;padding:0 ${w * 0.08}px}
.brand{font-size:${h * 0.15}px;gap:${h * 0.06}px}.brand img{width:${h * 0.26}px;height:${h * 0.26}px;border-radius:${h * 0.06}px}p{font-size:${h * (lang === 'zh' ? 0.075 : 0.066)}px;line-height:1.45;font-weight:550}</style>
<div class="brand"><img src="${logo}">${T[lang].name}</div><p>${T[lang].tag}</p>`;

const b = await chromium.launch({ executablePath: CHROME, headless: true });
const render = async (html, w, h, file) => {
  const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await p.setContent(`<!doctype html><meta charset="utf-8">${html}`);
  await p.waitForLoadState('networkidle');
  await p.screenshot({ path: file, omitBackground: false });
  await p.close();
};
for (const lang of ['zh', 'en']) {
  const dir = path.join(out, lang === 'zh' ? 'zh-CN' : 'en');
  mkdirSync(dir, { recursive: true });
  let i = 0;
  for (const s of T[lang].shots) await render(shotHtml(lang, s), 1280, 800, path.join(dir, `screenshot-${++i}-1280x800.png`));
}
// 宣传图不能按语言分别上传，用英文
await render(tile('en', 440, 280), 440, 280, path.join(out, 'promo-small-440x280.png'));
await render(tile('en', 1400, 560), 1400, 560, path.join(out, 'promo-marquee-1400x560.png'));
await b.close();
