// Sepolia 实网验收：抗量子保险箱 = 标准 Safe（官方 SafeL2 1.4.1 + 官方工厂），提案与签名经 Safe 官方交易服务传递。
// 两个浏览器配置文件分别是成员 A（本机兼任 C）与成员 B。流程：
//   部署 → 自检 → 充值 → 提案 1（B 用待签包首次加入并签名，A 经服务收到 B 的签名）→ 执行
//   → 提案 2（B 经服务收到，不用文件）→ 签名 → 执行 → 代币（tUSD）付款 → 轮换 A 的成员密钥 → 改门限 2/4 → 3/4（执行即生效）→ 服务端可见（Safe 网页数据源）。
// 需要（都不入库）：
//   ~/.pqw/sepolia-deployer.key      只放测试币的部署账户私钥（给测试钱包和保险箱充值）
//   ~/.pqw/sepolia-test-mnemonics.json  {"A": "...", "B": "..."} 两套测试助记词
// 运行：pnpm build:all && node --test tests/e2e/sepolia.live.test.mjs
import { test as nodeTest, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import os, { tmpdir } from 'node:os';
import path, { join } from 'node:path';
import { PASSWORD, launch, pickNetwork, rpc } from './harness.mjs';

const RPC = process.env.PQW_SEPOLIA_RPC || 'https://ethereum-sepolia-rpc.publicnode.com';
const SERVICE = 'https://api.safe.global/tx-service/sep';
const NET = 'eip155:11155111';
// 测试代币 tUSD（6 位小数，任何人可铸造，无价值）：contracts/src/test/PqwTestToken.sol 部署在 Sepolia
const TOKEN = process.env.PQW_SEPOLIA_TOKEN || '0x65Ff292CE366eAcEcEa2C3cf08F8254De9C20694';
const CAST = process.env.CAST_PATH || path.join(os.homedir(), '.foundry/bin/cast');
const SECRET_DIR = path.join(os.homedir(), '.pqw');
const DEPLOYER_KEY = readFileSync(join(SECRET_DIR, 'sepolia-deployer.key'), 'utf8').trim();
const DEPLOYER = readFileSync(join(SECRET_DIR, 'sepolia-deployer.addr'), 'utf8').trim();
const MN = JSON.parse(readFileSync(join(SECRET_DIR, 'sepolia-test-mnemonics.json'), 'utf8'));
const OUT = process.env.PQW_SHOTS || join(tmpdir(), 'pqw-sepolia-shots');
mkdirSync(OUT, { recursive: true });

let A, B, vaultAddr, accA;
let broken = false;
const test = (name, fn, timeout = 15 * 60_000) => nodeTest(name, { timeout }, async (t) => {
  if (broken) return t.skip('前一步失败');
  try { await fn(t); } catch (e) { broken = true; throw e; }
});
const dirs = [mkdtempSync(join(tmpdir(), 'pqw-sep-a-')), mkdtempSync(join(tmpdir(), 'pqw-sep-b-'))];
const tid = (id) => `[data-testid="${id}"]`;
const report = [];
const log = (k, v) => { report.push([k, v]); console.log(`# ${k}: ${v}`); };

before(async () => {
  A = await profile(dirs[0]);
  B = await profile(dirs[1]);
});

after(async () => {
  writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  await A?.ctx.close();
  await B?.ctx.close();
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

async function profile(dir) {
  const { ctx, extId } = await launch(dir);
  const queue = [];
  const waiters = [];
  ctx.on('page', (p) => {
    if (!p.url().includes('/confirm.html')) return;
    const w = waiters.shift();
    if (w) w(p);
    else queue.push(p);
  });
  const nextConfirm = (timeout = 180_000) => {
    if (queue.length) return Promise.resolve(queue.shift());
    return new Promise((res, rej) => {
      const w = (p) => { clearTimeout(t); res(p); };
      const t = setTimeout(() => {
        const i = waiters.indexOf(w); // 超时的等待者要移除，否则会吞掉下一个确认窗口
        if (i >= 0) waiters.splice(i, 1);
        rej(new Error('确认窗口未出现'));
      }, timeout);
      waiters.push(w);
    });
  };
  const wallet = await ctx.newPage();
  await wallet.setViewportSize({ width: 1280, height: 860 });
  return { ctx, extId, wallet, nextConfirm, ext: (p) => `chrome-extension://${extId}/${p}` };
}

const send = (P, msg) => P.wallet.evaluate((m) => chrome.runtime.sendMessage(m), msg);
async function ok(P, msg) {
  const r = await send(P, msg);
  if (r?.error) throw new Error(`${msg.type}: ${r.error.message}`);
  return r.result;
}

async function waitFor(fn, what, timeout = 300_000, every = 3000) {
  const t0 = Date.now();
  for (;;) {
    const v = await fn().catch(() => null);
    if (v) return v;
    if (Date.now() - t0 > timeout) throw new Error(`超时：${what}`);
    await new Promise((r) => setTimeout(r, every));
  }
}

async function approve(page, { tail } = {}) {
  await page.bringToFront();
  await page.waitForSelector(tid('risk-level'), { timeout: 60_000 });
  for (const cb of await page.$$('[data-testid^="ack-"]')) await cb.check();
  if (await page.$(tid('tail-input'))) {
    assert.ok(tail, `确认窗口要求尾号核对：${(await page.textContent('body')).slice(0, 300)}`);
    await page.fill(tid('tail-input'), tail.slice(-4));
  }
  await page.waitForSelector(`${tid('approve')}:not([disabled])`, { timeout: 60_000 });
  await page.click(tid('approve'));
  const pw = await page.waitForSelector(tid('confirm-password'), { timeout: 5_000 }).catch(() => null);
  if (pw) {
    await pw.fill(PASSWORD);
    await page.click(tid('approve'));
  }
  await page.waitForSelector(`${tid('result')}, ${tid('error')}`, { timeout: 180_000 });
  const err = await page.$(tid('error'));
  if (err) throw new Error(`确认失败：${await err.textContent()}`);
  return page.textContent(tid('result'));
}

const balance = async (a) => BigInt(await rpc(RPC, 'eth_getBalance', [a, 'latest']));
function fund(to, wei) {
  // 私钥只经命令行参数交给本机 cast，不打印、不写入任何文件
  const out = execFileSync(CAST, ['send', '--rpc-url', RPC, '--private-key', DEPLOYER_KEY, '--json', to, '--value', wei.toString()], { encoding: 'utf8' });
  const h = JSON.parse(out).transactionHash;
  log(`充值 ${to}`, `${wei} wei，交易 ${h}`);
  return h;
}
const svc = async (p) => {
  const r = await fetch(`${SERVICE}${p}`);
  return r.status === 200 ? r.json() : null;
};
async function proposals(P) {
  await send(P, { type: 'safeStatus', vault: vaultAddr }); // 刷新链上状态（执行结果、nonce）
  return (await ok(P, { type: 'safeList' })).proposals.filter((p) => p.vault.toLowerCase() === vaultAddr.toLowerCase());
}

async function setupWallet(P, mnemonic) {
  const w = P.wallet;
  await w.goto(P.ext('wallet.html'));
  await w.click(tid('go-import'));
  await w.fill(tid('phrase'), mnemonic);
  await w.fill(tid('pw'), PASSWORD);
  await w.fill(tid('pw2'), PASSWORD);
  await w.click(tid('import'));
  await w.click(tid('skip-auth'));
  await w.click(tid('start-testnet'));
  await w.waitForSelector(tid('tab-assets'));
  await pickNetwork(w, NET);
  await w.waitForFunction((v) => document.querySelector('[data-testid="network"]')?.getAttribute('data-value') === v, NET);
}

test('Sepolia 上的基础合约：官方 Safe + 本项目验签合约与适配器工厂都有代码', async () => {
  const d = JSON.parse(readFileSync(new URL('../../../../contracts/deployments/11155111.json', import.meta.url), 'utf8'));
  for (const k of ['verifier', 'f1600Helper', 'ownerFactory', 'singleton', 'proxyFactory']) {
    const code = await rpc(RPC, 'eth_getCode', [d[k], 'latest']);
    assert.notEqual(code, '0x', `${k} ${d[k]} 应有代码`);
  }
  assert.equal(d.singleton, '0x29fcB43b46531BcA003ddC8FCB67FFE91900C762', '使用官方 SafeL2 1.4.1');
  log('部署表', JSON.stringify(d));
});

test('两台“设备”导入测试助记词并切到 Sepolia；部署账户给 A 充值', async () => {
  await setupWallet(A, MN.A);
  await setupWallet(B, MN.B);
  accA = (await ok(A, { type: 'state' })).accounts[0].address;
  log('A 账户 1', accA);
  if ((await balance(accA)) < 3n * 10n ** 15n) fund(accA, 5n * 10n ** 15n);
  await waitFor(async () => (await balance(accA)) >= 3n * 10n ** 15n, 'A 到账');
});

test('创建 2/4 保险箱（A 本机、B 对方公钥、C 与 D 本机兼任），逐笔确认最多 5 笔部署，自检通过', async () => {
  const memberB = await ok(B, { type: 'safeMemberExport' });
  const st = await ok(A, { type: 'state' });
  const v = await ok(A, { type: 'safePrepare', networkId: st.settings.networkId, label: 'Sepolia 验收', memberB: memberB.text, memberC: '', memberCLocal: true, memberD: '', memberDLocal: true, payerIndex: 0, threshold: 2 });
  vaultAddr = v.address;
  log('保险箱地址', vaultAddr);
  await ok(A, { type: 'safeDeploy', vault: vaultAddr, payerIndex: 0 });
  // 最多 5 笔（4 个成员适配器 + Safe）。同一把成员钥匙的适配器地址固定（CREATE2），已部署过的会跳过。
  for (let i = 0; i < 5; i++) {
    const c = await A.nextConfirm(120_000).catch(() => null);
    if (!c) break;
    const r = await approve(c);
    log(`部署第 ${i + 1} 笔`, (r ?? '').replace(/\s+/g, ' ').slice(0, 160));
    if ((await ok(A, { type: 'safeStatus', vault: vaultAddr })).deployed.safe) break;
  }
  const s = await waitFor(async () => {
    const x = await ok(A, { type: 'safeStatus', vault: vaultAddr });
    return x.deployed.safe && x.check ? x : null;
  }, 'Safe 部署与自检', 600_000, 5000);
  assert.ok(s.checkOk, `自检：${JSON.stringify(s.check)}`);
  log('自检', s.check.map((c) => `${c.ok ? '✓' : '✗'} ${c.name}`).join('；'));
  assert.ok(s.service?.supported && s.service.enabled, 'Sepolia 有 Safe 官方服务');
  log('Safe 网页', s.service.webUrl);
});

test('Safe 官方交易服务已索引保险箱：成员是 4 个 ML-DSA 适配器、门限 2', async () => {
  const info = await waitFor(() => svc(`/api/v1/safes/${vaultAddr}/`), 'Safe 服务索引', 600_000, 10_000);
  const v = (await ok(A, { type: 'safeList' })).vaults.find((x) => x.address === vaultAddr);
  assert.equal(info.threshold, 2);
  assert.equal(info.owners.length, 4);
  assert.deepEqual(info.owners.map((o) => o.toLowerCase()).sort(), v.members.map((m) => m.adapter.toLowerCase()).sort());
  assert.equal(info.masterCopy, '0x29fcB43b46531BcA003ddC8FCB67FFE91900C762');
  assert.deepEqual(info.modules ?? [], [], '没有启用任何模块');
  assert.equal(BigInt(info.fallbackHandler ?? 0), 0n, '没有 fallback handler');
  log('服务端 Safe 信息', JSON.stringify({ version: info.version, owners: info.owners, threshold: info.threshold, modules: info.modules }));
  // 两笔 ETH 提案共 0.0008 ETH，且都付回部署账户；只充 0.001，节省测试币
  fund(vaultAddr, 10n ** 15n);
  await waitFor(async () => (await balance(vaultAddr)) >= 10n ** 15n, '保险箱到账');
});

let p1;
test('提案 1：A 发起并签名，提案出现在 Safe 交易服务（1 个合约签名）', async () => {
  const wait = A.nextConfirm();
  const r = await ok(A, { type: 'safePropose', vault: vaultAddr, to: DEPLOYER, value: (5n * 10n ** 14n).toString(), data: '0x', note: 'Sepolia 验收 1' });
  await approve(await wait, { tail: DEPLOYER });
  p1 = r.id;
  const t = await waitFor(async () => {
    await send(A, { type: 'safeServiceSync', vault: vaultAddr });
    const x = await svc(`/api/v1/multisig-transactions/${p1}/`);
    return x && x.confirmations?.length === 1 ? x : null;
  }, '服务端收到提案 1', 180_000, 5000);
  assert.equal(t.confirmations[0].signatureType, 'CONTRACT_SIGNATURE');
  log('提案 1', `${p1}，服务端签名 ${t.confirmations.length}/${t.confirmationsRequired}`);
});

test('B 首次加入（导入一次待签包）并签名；A 不用文件，经服务收到 B 的签名后执行', async () => {
  const pkg = (await ok(A, { type: 'safeExport', id: p1 })).text;
  await ok(B, { type: 'safeImport', text: pkg });
  const wait = B.nextConfirm();
  await ok(B, { type: 'safeSign', id: p1 });
  await approve(await wait, { tail: DEPLOYER });
  await waitFor(async () => {
    if ((await svc(`/api/v1/multisig-transactions/${p1}/`))?.confirmations?.length === 2) return true;
    const mine = (await ok(B, { type: 'safeList' })).proposals.find((x) => x.id === p1);
    if (mine?.service?.error) log('B 推送失败（稍后重试）', mine.service.error);
    await send(B, { type: 'safeServiceSync', vault: vaultAddr }); // 钱包刷新时会重推未同步的签名
    return null;
  }, '服务端收到 B 的签名', 180_000, 5000);
  const got = await waitFor(async () => {
    await send(A, { type: 'safeServiceSync', vault: vaultAddr });
    return (await proposals(A)).find((x) => x.id === p1 && x.signers.length === 2);
  }, 'A 经服务收到 B 的签名', 180_000, 5000);
  assert.ok(got);
  const before1 = await balance(DEPLOYER);
  const wait2 = A.nextConfirm();
  await ok(A, { type: 'safeExecute', id: p1, payerIndex: 0 });
  log('执行提案 1', (await approve(await wait2, { tail: vaultAddr })).replace(/\s+/g, ' ').slice(0, 160));
  await waitFor(async () => (await proposals(A)).find((x) => x.id === p1 && x.status === 'executed'), '提案 1 上链', 300_000, 5000);
  const tx = await waitFor(async () => { const x = await svc(`/api/v1/multisig-transactions/${p1}/`); return x?.isExecuted ? x : null; }, '服务端显示已执行', 300_000, 10_000);
  log('提案 1 已执行', `交易 ${tx.transactionHash}，成功 ${tx.isSuccessful}`);
  assert.equal(tx.isSuccessful, true);
  assert.ok((await balance(DEPLOYER)) > before1 - 10n ** 15n);
});

let p2;
test('提案 2：A 发起；B 的钱包经 Safe 服务自动收到（不传文件）并签名；A 执行', async () => {
  const wait = A.nextConfirm();
  const r = await ok(A, { type: 'safePropose', vault: vaultAddr, to: DEPLOYER, value: (3n * 10n ** 14n).toString(), data: '0x', note: 'Sepolia 验收 2' });
  await approve(await wait, { tail: DEPLOYER });
  p2 = r.id;
  await waitFor(async () => {
    if ((await svc(`/api/v1/multisig-transactions/${p2}/`))?.confirmations?.length === 1) return true;
    await send(A, { type: 'safeServiceSync', vault: vaultAddr }); // 推送失败（如限流）时钱包刷新会重推
    return null;
  }, '服务端收到提案 2', 180_000, 5000);
  const atB = await waitFor(async () => {
    await send(B, { type: 'safeServiceSync', vault: vaultAddr });
    return (await proposals(B)).find((x) => x.id === p2 && x.signers.length === 1);
  }, 'B 经服务收到提案 2', 180_000, 5000);
  assert.equal(atB.requestedBy?.label ?? 'Safe 交易服务', 'Safe 交易服务');
  // B 的待签页显示这笔提案
  await B.wallet.bringToFront();
  await B.wallet.reload();
  const wait2 = B.nextConfirm();
  await ok(B, { type: 'safeSign', id: p2 });
  await approve(await wait2, { tail: DEPLOYER });
  await waitFor(async () => {
    await send(A, { type: 'safeServiceSync', vault: vaultAddr });
    return (await proposals(A)).find((x) => x.id === p2 && x.signers.length === 2);
  }, 'A 收到 B 对提案 2 的签名', 180_000, 5000);
  const wait3 = A.nextConfirm();
  await ok(A, { type: 'safeExecute', id: p2, payerIndex: 0 });
  await approve(await wait3, { tail: vaultAddr });
  const tx = await waitFor(async () => { const x = await svc(`/api/v1/multisig-transactions/${p2}/`); return x?.isExecuted ? x : null; }, '服务端显示提案 2 已执行', 300_000, 10_000);
  log('提案 2 已执行', `交易 ${tx.transactionHash}，签名 ${tx.confirmations.length}`);
  assert.equal(tx.isSuccessful, true);
});

const tokenBal = async (a) => BigInt(await rpc(RPC, 'eth_call', [{ to: TOKEN, data: '0x70a08231' + a.slice(2).toLowerCase().padStart(64, '0') }, 'latest']));

/** A 已发起并签名的提案：B 经服务收到并签名，A 经服务收到后执行，服务端显示成功。 */
async function viaServiceToExecuted(id, what, signTail) {
  await waitFor(async () => {
    if ((await svc(`/api/v1/multisig-transactions/${id}/`))?.confirmations?.length >= 1) return true;
    await send(A, { type: 'safeServiceSync', vault: vaultAddr });
    return null;
  }, `服务端收到${what}`, 180_000, 5000);
  await waitFor(async () => {
    await send(B, { type: 'safeServiceSync', vault: vaultAddr });
    return (await proposals(B)).find((x) => x.id === id);
  }, `B 经服务收到${what}`, 180_000, 5000);
  const w = B.nextConfirm();
  await ok(B, { type: 'safeSign', id });
  await approve(await w, { tail: signTail });
  await waitFor(async () => {
    await send(B, { type: 'safeServiceSync', vault: vaultAddr });
    await send(A, { type: 'safeServiceSync', vault: vaultAddr });
    return (await proposals(A)).find((x) => x.id === id && x.signers.length === 2);
  }, `A 收到 B 对${what}的签名`, 180_000, 5000);
  const w2 = A.nextConfirm();
  await ok(A, { type: 'safeExecute', id, payerIndex: 0 });
  await approve(await w2, { tail: vaultAddr });
  const tx = await waitFor(async () => { const x = await svc(`/api/v1/multisig-transactions/${id}/`); return x?.isExecuted ? x : null; }, `服务端显示${what}已执行`, 300_000, 10_000);
  await waitFor(async () => (await proposals(A)).find((x) => x.id === id && x.status === 'executed'), `${what}在本机标记为已执行`, 120_000, 5000);
  log(`${what}已执行`, `交易 ${tx.transactionHash}，成功 ${tx.isSuccessful}`);
  assert.equal(tx.isSuccessful, true);
  return tx;
}

test('代币付款：保险箱持有 tUSD；A 发起 12.5 tUSD 提案，B 经服务签名，A 执行；Safe 服务解析为代币转账', async () => {
  execFileSync(CAST, ['send', '--rpc-url', RPC, '--private-key', DEPLOYER_KEY, TOKEN, 'mint(address,uint256)', vaultAddr, '100000000'], { stdio: 'pipe' });
  await waitFor(async () => (await tokenBal(vaultAddr)) >= 100_000_000n, '保险箱收到 100 tUSD');
  for (const P of [A, B]) assert.equal((await ok(P, { type: 'addToken', address: TOKEN })).symbol, 'tUSD');
  const st = await ok(A, { type: 'safeStatus', vault: vaultAddr });
  assert.ok(st.tokenBalances.some((t) => t.symbol === 'tUSD' && BigInt(t.balance) >= 100_000_000n), '保险箱代币余额');
  const before = await tokenBal(DEPLOYER);
  const wait = A.nextConfirm();
  const r = await ok(A, { type: 'safePropose', vault: vaultAddr, to: DEPLOYER, amount: '12.5', token: TOKEN, note: 'Sepolia 验收 · 代币付款' });
  const c = await wait;
  await c.waitForSelector(tid('amount'));
  assert.equal((await c.textContent(tid('amount'))).trim(), '12.5 tUSD');
  await approve(c, { tail: DEPLOYER });
  const tx = await viaServiceToExecuted(r.id, '代币付款提案', DEPLOYER);
  assert.equal(tx.dataDecoded?.method, 'transfer', 'Safe 服务把它解析为代币转账');
  assert.equal((await tokenBal(DEPLOYER)) - before, 12_500_000n);
});

test('轮换 A 的成员密钥：A 派生新钥匙并部署新适配器，经服务 2-of-4 签名执行；B 的记录随后落后，仍接受新钥匙的签名，导入保险箱信息后同步', async () => {
  const before = (await ok(A, { type: 'safeList' })).vaults.find((x) => x.address === vaultAddr).members.find((m) => m.role === 'A');
  const w1 = A.nextConfirm();
  const pr = ok(A, { type: 'safeManage', vault: vaultAddr, kind: 'rotate', old: before.adapter, payerIndex: 0 });
  log('部署新适配器', (await approve(await w1)).replace(/\s+/g, ' ').slice(0, 160));
  const w2 = A.nextConfirm();
  const r = await pr;
  const c = await w2;
  await c.waitForSelector(tid('safe-change'));
  await approve(c);
  const tx = await viaServiceToExecuted(r.id, '轮换密钥提案');
  assert.equal(tx.dataDecoded?.method ?? 'swapOwner', 'swapOwner');
  const after = await waitFor(async () => { await ok(A, { type: 'safeStatus', vault: vaultAddr }); return (await ok(A, { type: 'safeList' })).vaults.find((x) => x.address === vaultAddr).members.find((m) => m.role === 'A' && m.adapter !== before.adapter); }, 'A 的记录换成新钥匙', 300_000, 5000);
  log('轮换', `成员 A 指纹 ${before.fingerprint} → ${after.fingerprint}，Safe 成员地址 ${before.adapter} → ${after.adapter}`);
  const info = await waitFor(async () => { const x = await svc(`/api/v1/safes/${vaultAddr}/`); return x?.owners?.some((o) => o.toLowerCase() === after.adapter.toLowerCase()) ? x : null; }, 'Safe 服务显示新成员地址', 300_000, 10_000);
  assert.ok(!info.owners.some((o) => o.toLowerCase() === before.adapter.toLowerCase()), '旧钥匙已移出');
  const stA = await ok(A, { type: 'safeStatus', vault: vaultAddr });
  assert.ok(stA.checkOk, `A 自检：${JSON.stringify(stA.check)}`);
  const stB = await ok(B, { type: 'safeStatus', vault: vaultAddr });
  assert.equal(stB.membersStale, true, 'B 发现链上成员已变');
  const exp = await ok(A, { type: 'safeExportVault', vault: vaultAddr });
  const imp = await ok(B, { type: 'safeImport', text: exp.text });
  assert.equal(imp.mine, true);
  const stB2 = await ok(B, { type: 'safeStatus', vault: vaultAddr });
  assert.equal(stB2.membersStale, false);
  assert.ok(stB2.checkOk, `B 自检：${JSON.stringify(stB2.check)}`);
});

test('改门限：A 发起 2/4 → 3/4，确认窗口解出改动；B 经服务签名，A 执行后立即生效', async () => {
  const w = A.nextConfirm();
  const r = await ok(A, { type: 'safeManage', vault: vaultAddr, kind: 'changeThreshold', threshold: 3 });
  const c = await w;
  await c.waitForSelector(tid('safe-change'));
  assert.match(await c.textContent(tid('safe-change')), /门限改为 3\/4/);
  await approve(c);
  const tx = await viaServiceToExecuted(r.id, '改门限提案');
  assert.equal(tx.dataDecoded?.method ?? 'changeThreshold', 'changeThreshold');
  const info = await waitFor(async () => { const x = await svc(`/api/v1/safes/${vaultAddr}/`); return x?.threshold === 3 ? x : null; }, 'Safe 服务显示门限 3', 300_000, 10_000);
  log('门限', `${info.threshold}/${info.owners.length}（执行即生效）`);
  const st = await ok(A, { type: 'safeStatus', vault: vaultAddr });
  assert.equal(st.vault.threshold, 3, '钱包同步到新门限');
  assert.ok(st.checkOk, `自检：${JSON.stringify(st.check)}`);
});

test('Safe 网页可见：保险箱页与交易记录截图', async () => {
  const s = await ok(A, { type: 'safeStatus', vault: vaultAddr });
  const page = await A.ctx.newPage();
  await page.setViewportSize({ width: 1360, height: 900 });
  await page.goto(s.service.webUrl, { waitUntil: 'domcontentloaded', timeout: 90_000 });
  await page.waitForTimeout(12_000);
  await page.screenshot({ path: join(OUT, 'safe-web-home.png') });
  await page.goto(`https://app.safe.global/transactions/history?safe=sep:${vaultAddr}`, { waitUntil: 'domcontentloaded', timeout: 90_000 });
  await page.waitForTimeout(12_000);
  await page.screenshot({ path: join(OUT, 'safe-web-history.png') });
  await A.wallet.bringToFront();
  await A.wallet.goto(A.ext('wallet.html'));
  await A.wallet.waitForSelector(tid('tab-assets'));
  log('截图目录', OUT);
});
