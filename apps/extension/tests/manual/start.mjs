// 交互验收：启动本地 anvil 测试链（127.0.0.1:8545，链 ID 31337）、DApp 测试页（127.0.0.1:5173），
// 并打开加载了本扩展的 Chrome for Testing（有界面，配置保存在 ~/.pqw-manual-profile，重启后保留钱包）。
//
//   pnpm build:all && pnpm manual          # Ctrl+C 结束
//   pnpm manual -- --fresh                 # 清空配置，从头开始
//   pnpm manual -- --device-b              # 另开一个“设备 B”窗口（独立配置），用于体验 2-of-3 保险箱
//
// 启动时自动把保险箱基础合约部署到测试链（CREATE2，地址固定）。
// 同时在 127.0.0.1:3002（比特币 Regtest 的默认索引地址）启动模拟 Esplora：第一个被查询的地址自动获得 1 BTC。
// 同时在 127.0.0.1:3003 启动模拟 Hydoria 网关与 EVM RPC（测试助记词首个账户 Native 有 1000 HYDO），启动后打印网络配置 JSON。
// 若存在 apps/extension/.env.local（被 git 忽略），钱包解锁后自动写入其中的 AI 设置（PQW_AI_*）。
//
// 只用于本地测试链，不要导入真实助记词。
import { spawn } from 'node:child_process';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { rmSync, existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { ACC0, CHROME, EXT, MNEMONIC, mockEsplora, rpc } from '../e2e/harness.mjs';
import { startHydoriaMock } from '../e2e/hydoria-mock.mjs';

const ANVIL = process.env.ANVIL_PATH || path.join(os.homedir(), '.foundry/bin/anvil');
const FORGE = process.env.FORGE_PATH || path.join(os.homedir(), '.foundry/bin/forge');
const here = path.dirname(fileURLToPath(import.meta.url));
const CONTRACTS = path.resolve(here, '../../../../contracts');
const PROFILE = process.env.PQW_PROFILE || path.join(os.homedir(), '.pqw-manual-profile');
const PROFILE_B = `${PROFILE}-b`;
const RPC_PORT = Number(process.env.PQW_RPC_PORT || 8545);
const DAPP_PORT = Number(process.env.PQW_DAPP_PORT || 5173);
const RPC = `http://127.0.0.1:${RPC_PORT}`;
const DEVICE_B = process.argv.includes('--device-b');
if (process.argv.includes('--fresh')) for (const p of [PROFILE, PROFILE_B]) rmSync(p, { recursive: true, force: true });

/** 读取被 git 忽略的本机配置 apps/extension/.env.local */
function localEnv() {
  const f = path.resolve(here, '../../.env.local');
  if (!existsSync(f)) return {};
  const o = {};
  for (const l of readFileSync(f, 'utf8').split('\n')) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(l);
    if (m) o[m[1]] = m[2];
  }
  return o;
}
const env = { ...localEnv(), ...process.env };
if (!existsSync(path.join(EXT, 'manifest.json'))) {
  console.error('未找到构建产物，先运行 pnpm build:all');
  process.exit(1);
}

const anvil = spawn(ANVIL, ['--port', String(RPC_PORT), '--block-time', '2', '--silent'], { stdio: 'ignore' });
for (let i = 0; ; i++) {
  try {
    await rpc(RPC, 'eth_chainId');
    break;
  } catch {
    if (i > 100) throw new Error(`anvil 未启动（${RPC_PORT} 端口被占用？）`);
    await new Promise((r) => setTimeout(r, 100));
  }
}
// 保险箱基础合约（anvil 第 9 个账户付费，不占用测试助记词首个账户的 nonce）
try {
  execFileSync(FORGE, ['script', 'script/DeployLocal.s.sol', '--rpc-url', RPC, '--broadcast', '--slow', '--private-key', '0x2a871d0798f97d79848a013d4936a73bf4cc922c825d33c1cf7073dff6d409c6'], { cwd: CONTRACTS, stdio: 'pipe' });
  console.log('保险箱基础合约已部署到测试链');
} catch (e) {
  console.warn('保险箱基础合约部署失败（保险箱功能不可用）：', String(e.stderr ?? e).slice(0, 300));
}

const DAPP = `<!doctype html><meta charset="utf-8"><title>PQW 测试 DApp</title>
<style>body{font:15px system-ui;margin:2em;max-width:720px}button{margin:4px;padding:6px 10px}pre{background:#f4f4f4;padding:8px;white-space:pre-wrap}</style>
<h1>PQW 测试 DApp</h1>
<p>收款测试地址：0x70997970C51812dc3A010C7d01b50e0d17dc79C8</p>
<button id="c">连接（eth_requestAccounts）</button>
<button id="t">转 0.01 ETH</button>
<button id="s">personal_sign</button>
<button id="p">EIP-712 Permit（高风险）</button>
<button id="a">无限授权 approve（高风险）</button>
<button id="e">eth_sign（应被拒）</button>
<button id="f">连发 6 笔（应只放行 3 笔）</button>
<pre id="o">结果显示在这里</pre>
<script>
const o = document.getElementById('o'), to = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
let me;
const req = (method, params) => window.ethereum.request({ method, params });
const show = (p) => p.then((r) => (o.textContent = JSON.stringify(r, null, 2)), (e) => (o.textContent = '错误 ' + e.code + '：' + e.message));
const acct = async () => me ?? (me = (await req('eth_requestAccounts'))[0]);
c.onclick = () => show(acct());
t.onclick = async () => show(req('eth_sendTransaction', [{ from: await acct(), to, value: '0x2386f26fc10000' }]));
s.onclick = async () => show(req('personal_sign', ['0x' + [...new TextEncoder().encode('登录测试 DApp')].map((b) => b.toString(16).padStart(2, '0')).join(''), await acct()]));
p.onclick = async () => show(req('eth_signTypedData_v4', [await acct(), JSON.stringify({
  types: { EIP712Domain: [{ name: 'name', type: 'string' }, { name: 'chainId', type: 'uint256' }, { name: 'verifyingContract', type: 'address' }],
    Permit: [{ name: 'owner', type: 'address' }, { name: 'spender', type: 'address' }, { name: 'value', type: 'uint256' }, { name: 'nonce', type: 'uint256' }, { name: 'deadline', type: 'uint256' }] },
  primaryType: 'Permit', domain: { name: 'Token', chainId: 31337, verifyingContract: '0x5FbDB2315678afecb367f032d93F642f64180aa3' },
  message: { owner: await acct(), spender: to, value: '115792089237316195423570985008687907853269984665640564039457584007913129639935', nonce: 0, deadline: 9999999999 } })]));
a.onclick = async () => show(req('eth_sendTransaction', [{ from: await acct(), to: '0x5FbDB2315678afecb367f032d93F642f64180aa3', data: '0x095ea7b3' + to.slice(2).toLowerCase().padStart(64, '0') + 'f'.repeat(64) }]));
e.onclick = async () => show(req('eth_sign', [await acct(), '0x' + '11'.repeat(32)]));
f.onclick = async () => { const from = await acct(); show(Promise.all([...Array(6)].map(() => req('eth_sendTransaction', [{ from, to, value: '0x1' }]).then(() => 'ok', (x) => x.code)))); };
</script>`;
const server = http.createServer((_, res) => {
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.end(DAPP);
});
await new Promise((r) => server.listen(DAPP_PORT, '127.0.0.1', r));

// 模拟比特币 Regtest 索引（Esplora 接口）：广播即“确认”，不运行真实节点
const BTC_PORT = Number(process.env.PQW_BTC_PORT || 3002);
const esplora = mockEsplora({ autoRegister: true, onFirstAddress: (a, fund) => { fund(a, 100_000_000); console.log(`比特币 Regtest（模拟）：已向 ${a} 充值 1 BTC`); } });
const btcServer = http.createServer(async (req, res) => {
  let b = '';
  for await (const c of req) b += c;
  res.setHeader('access-control-allow-origin', '*');
  const r = esplora.handle(req.method, req.url, b);
  res.statusCode = r.status ?? 200;
  res.setHeader('content-type', r.json !== undefined ? 'application/json' : 'text/plain');
  res.end(r.json !== undefined ? JSON.stringify(r.json) : r.text);
});
let btcStatus = `http://127.0.0.1:${BTC_PORT}（模拟，第一个地址自动有 1 BTC）`;
await new Promise((r) => btcServer.once('error', () => { btcStatus = `${BTC_PORT} 端口被占用，未启动`; r(); }).listen(BTC_PORT, '127.0.0.1', r));

// 模拟 Hydoria 网关（/v3 接口 + EVM JSON-RPC）：签名帧用官方 SDK 核对后立即执行
const HYD_PORT = Number(process.env.PQW_HYD_PORT || 3003);
let hyd = null;
let hydStatus;
try {
  hyd = await startHydoriaMock({ port: HYD_PORT, funded: { [ACC0.toLowerCase()]: 1000n * 10n ** 18n } });
  hydStatus = `模拟网关 ${hyd.url}，首个账户 Native 有 1000 HYDO。顶部网络选“＋ 添加 Hydoria 网络”，粘贴：
            ${JSON.stringify(hyd.config())}`;
} catch {
  hydStatus = `${HYD_PORT} 端口被占用，未启动`;
}

// PQW_CDP_PORT：开放调试端口，供自动化脚本连接截图（设备 B 用端口 +1）
let cdp = Number(process.env.PQW_CDP_PORT || 0);
async function openWallet(dir) {
  const port = cdp ? cdp++ : 0;
  const ctx = await chromium.launchPersistentContext(dir, {
    executablePath: CHROME,
    headless: false,
    viewport: process.env.PQW_HEADLESS ? { width: 900, height: 1000 } : null,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-first-run', ...(port ? [`--remote-debugging-port=${port}`] : []), ...(process.env.PQW_HEADLESS ? ['--headless=new'] : [])],
  });
  const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
  const extId = new URL(sw.url()).host;
  const page = ctx.pages()[0] ?? (await ctx.newPage());
  await page.goto(`chrome-extension://${extId}/wallet.html`);
  return { ctx, extId, page };
}

const { ctx, extId, page } = await openWallet(PROFILE);
const dapp = await ctx.newPage();
await dapp.goto(`http://127.0.0.1:${DAPP_PORT}/`);
await page.bringToFront();
const deviceB = DEVICE_B ? await openWallet(PROFILE_B) : null;

// 本地测试链：钱包解锁后自动加入网络列表（保险箱基础合约只部署在这条链上）
const netTimer = setInterval(async () => {
  try {
    const st = await page.evaluate(() => chrome.runtime.sendMessage({ type: 'state' }));
    if (!st?.result?.unlocked) return;
    clearInterval(netTimer);
    if (st.result.networks.some((n) => n.chainId === 31337)) return;
    const r = await page.evaluate((rpcUrl) => chrome.runtime.sendMessage({ type: 'addNetwork', network: { name: '本地测试链', rpcUrl, chainId: 31337, nativeSymbol: 'ETH', testnet: true } }), RPC);
    if (r?.error) throw new Error(r.error.message);
    console.log('已把“本地测试链”（链 ID 31337）加入钱包网络列表：右上角网络菜单里选它即可创建保险箱');
  } catch (e) {
    if (!String(e).includes('closed')) console.warn('添加本地测试链失败：', String(e).slice(0, 200));
  }
}, 3000);

// AI 默认配置：钱包解锁后写入一次（key 由签名器加密保存在扩展里，之后可在“设置 → AI”修改或清除）
const ai = { provider: env.PQW_AI_PROVIDER === 'anthropic' ? 'anthropic' : 'openai', baseUrl: env.PQW_AI_BASE_URL ?? '', model: env.PQW_AI_MODEL ?? '', apiKey: env.PQW_AI_KEY ?? '' };
let aiStatus = ai.baseUrl && ai.model ? '等待钱包解锁后写入' : '未配置（可在 apps/extension/.env.local 设置 PQW_AI_*）';
if (ai.baseUrl && ai.model) {
  const timer = setInterval(async () => {
    try {
      const st = await page.evaluate(() => chrome.runtime.sendMessage({ type: 'state' }));
      if (!st?.result?.unlocked) return;
      const cur = await page.evaluate(() => chrome.runtime.sendMessage({ type: 'aiConfig' }));
      const c = cur?.result?.config ?? cur?.result;
      if (c?.hasKey && c.baseUrl === ai.baseUrl && c.model === ai.model) {
        clearInterval(timer);
        return;
      }
      const r = await page.evaluate((config) => chrome.runtime.sendMessage({ type: 'setAiConfig', config }), { ...ai, disclosureAccepted: true });
      if (r?.error) throw new Error(r.error.message);
      clearInterval(timer);
      console.log(`AI 已配置：${ai.model} @ ${ai.baseUrl}`);
    } catch (e) {
      if (!String(e).includes('closed')) console.warn('AI 配置写入失败：', String(e).slice(0, 200));
    }
  }, 3000);
}

console.log(`
交互验收环境已就绪（Ctrl+C 结束）
  钱包页面：chrome-extension://${extId}/wallet.html
  测试链：  ${RPC}  链 ID 31337（首个账户有 10000 ETH；解锁后自动加入网络列表，名为“本地测试链”，保险箱只能在这条链上创建）
  DApp 页： http://127.0.0.1:${DAPP_PORT}
  测试助记词（仅测试链）：${MNEMONIC}
  AI：      ${aiStatus}
  比特币：  顶部网络选“比特币 Regtest（本地）”，索引 ${btcStatus}
  Hydoria： ${hydStatus}
${deviceB ? `  设备 B：  另一个窗口（独立配置 ${PROFILE_B}），请导入另一套测试助记词，例如
            abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about
` : '  体验保险箱：加 --device-b 另开“设备 B”窗口\n'}`);

const stop = async () => {
  await ctx.close().catch(() => {});
  await deviceB?.ctx.close().catch(() => {});
  server.close();
  btcServer.close();
  hyd?.stop();
  anvil.kill();
  process.exit(0);
};
process.on('SIGINT', stop);
ctx.on('close', stop);
