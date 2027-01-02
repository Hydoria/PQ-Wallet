import { roundTripPayload } from './harness.mjs';
// 抗量子保险箱端到端验收（ADR-006 修订 2）：两个浏览器配置文件分别作为成员 A、B，本地 anvil 链。
// 流程：部署基础合约 → B 导出成员公钥 → A 用向导创建（C 为恢复助记词）并逐笔确认部署 → 自检 →
// 充值 → A 发起并签名 → 导出待签包 → B 导入、链上验签、签名、导出 → A 导入并执行 →
// 本机成员升级为纯 ML-DSA → 修改门限（都是 2-of-3 提案，执行后立即生效，没有额度和时间锁） → DApp 选择保险箱地址。最后从收据统计实测 gas。
// 运行：pnpm build:all && node --test tests/e2e/vault.e2e.test.mjs（需要 Chrome for Testing、anvil、forge）。
import { test as nodeTest, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os, { tmpdir } from 'node:os';
import path, { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ACC0, ACC1, MNEMONIC, PASSWORD, launch, loadCore, networkOptions, pickAccount, rpc, startAnvil, startServer, mockAiHandler } from './harness.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const CONTRACTS = path.resolve(here, '../../../../contracts');
const FORGE = process.env.FORGE_PATH || path.join(os.homedir(), '.foundry/bin/forge');
const CAST = process.env.CAST_PATH || path.join(os.homedir(), '.foundry/bin/cast');
// anvil 第 9 个默认账户：只用于部署基础合约，避免占用 A 的 nonce
const DEPLOYER_KEY = '0x2a871d0798f97d79848a013d4936a73bf4cc922c825d33c1cf7073dff6d409c6';
const MNEMONIC_B = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

let anvil, server, A, B, deployments;
// 流程前后依赖：前一步失败后，后续步骤跳过（避免连锁超时）
let broken = false;
const test = (name, fn) => nodeTest(name, async (t) => {
  if (broken) return t.skip('前一步失败');
  try { await fn(t); } catch (e) { broken = true; throw e; }
});
const dirs = [mkdtempSync(join(tmpdir(), 'pqw-vault-a-')), mkdtempSync(join(tmpdir(), 'pqw-vault-b-'))];
const tid = (id) => `[data-testid="${id}"]`;
const steps = []; // { step, hash }
let vaultAddr;

before(async () => {
  anvil = await startAnvil();
  server = await startServer({ ai: mockAiHandler([]) });
  execFileSync(FORGE, ['script', 'script/DeployLocal.s.sol', '--rpc-url', anvil.url, '--broadcast', '--private-key', DEPLOYER_KEY, '--slow'], { cwd: CONTRACTS, stdio: 'pipe' });
  deployments = JSON.parse(readFileSync(join(CONTRACTS, 'deployments/31337.json'), 'utf8'));
  A = await profile(dirs[0]);
  B = await profile(dirs[1]);
});

after(async () => {
  await A?.ctx.close();
  await B?.ctx.close();
  anvil?.stop();
  server?.stop();
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

async function profile(dir) {
  const { ctx, extId } = await launch(dir);
  // 确认窗口排队：后台连续弹出时不丢
  const queue = [];
  const waiters = [];
  ctx.on('page', (p) => {
    if (!p.url().includes('/confirm.html')) return;
    const w = waiters.shift();
    if (w) w(p);
    else queue.push(p);
  });
  const nextConfirm = (timeout = 60_000) => {
    if (queue.length) return Promise.resolve(queue.shift());
    return new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error('确认窗口未出现')), timeout);
      waiters.push((p) => { clearTimeout(t); res(p); });
    });
  };
  const wallet = await ctx.newPage();
  return { ctx, extId, wallet, nextConfirm, ext: (p) => `chrome-extension://${extId}/${p}` };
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
  await w.click(tid('start-mainnet'));
  await w.waitForSelector(tid('tab-assets'));
  // 默认网络没有保险箱基础合约：创建页说明原因并给出出路，而不是只置灰
  await pickAccount(w, 'new');
  await w.waitForSelector(tid('vault-unsupported'));
  assert.match(await w.textContent(tid('vault-unsupported')), /31337|本地测试链/);
  assert.equal(await w.getAttribute(tid('vault-choose-create'), 'aria-disabled'), 'true');
  await pickAccount(w, 'a:0');
  await w.click(tid('tab-settings'));
  await w.fill(tid('net-name'), 'Anvil');
  await w.fill(tid('net-rpc'), anvil.url);
  await w.fill(tid('net-chainid'), '31337');
  await w.click(tid('net-add'));
  // 添加后自动切换到该网络
  await w.waitForFunction(() => document.querySelector('[data-testid="network"]')?.textContent.includes('Anvil'));
  const id = (await networkOptions(w)).find(([, t]) => t.includes('Anvil'))[0];
  assert.equal(await w.getAttribute(tid('network'), 'data-value'), id);
}

/** 在确认窗口里批准（必要时勾选风险项、核对尾号、输入密码），返回确认页的结果文字。 */
async function approve(page, { tail } = {}) {
  await page.bringToFront();
  await page.waitForSelector(tid('risk-level'), { timeout: 30_000 });
  for (const cb of await page.$$('[data-testid^="ack-"]')) await cb.check();
  if (await page.$(tid('tail-input'))) {
    assert.ok(tail, `确认窗口要求尾号核对：${(await page.textContent('body')).slice(0, 300)}`);
    await page.fill(tid('tail-input'), tail.slice(-4));
  }
  await page.waitForSelector(`${tid('approve')}:not([disabled])`, { timeout: 15_000 });
  await page.click(tid('approve'));
  const pw = await page.waitForSelector(tid('confirm-password'), { timeout: 5_000 }).catch(() => null);
  if (pw) {
    await pw.fill(PASSWORD);
    await page.click(tid('approve'));
  }
  await page.waitForSelector(`${tid('result')}, ${tid('error')}`, { timeout: 60_000 });
  const err = await page.$(tid('error'));
  if (err) throw new Error(`确认失败：${await err.textContent()}`);
  return page.textContent(tid('result'));
}

const send = (P, msg) => P.wallet.evaluate((m) => chrome.runtime.sendMessage(m), msg);
const tab = async (P, name) => { await P.wallet.bringToFront(); await P.wallet.click(tid(`tab-${name}`)); };
const balance = async (a) => BigInt(await rpc(anvil.url, 'eth_getBalance', [a, 'latest']));
const hashFrom = (s) => /0x[0-9a-fA-F]{64}/.exec(s ?? '')?.[0];

async function waitFor(fn, what, timeout = 90_000) {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > timeout) throw new Error(`超时：${what}`);
    await new Promise((r) => setTimeout(r, 500));
  }
}

async function proposals(P) {
  const r = await send(P, { type: 'safeList' });
  return r.result.proposals.filter((p) => p.vault.toLowerCase() === vaultAddr.toLowerCase());
}

test('基础合约已按 CREATE2 部署，地址与扩展内置表一致', async () => {
  const gen = readFileSync(path.resolve(here, '../../lib/safe-deployments.gen.ts'), 'utf8');
  for (const k of ['verifier', 'ownerFactory', 'singleton', 'proxyFactory']) {
    assert.ok(gen.includes(deployments[k]), `${k} 地址应写入扩展地址表`);
    assert.notEqual(await rpc(anvil.url, 'eth_getCode', [deployments[k], 'latest']), '0x', `${k} 应有代码`);
  }
});

test('两台“设备”导入钱包并添加本地网络', async () => {
  await setupWallet(A, MNEMONIC);
  await setupWallet(B, MNEMONIC_B);
});

let memberB;
test('B 导出成员公钥（只含公钥）', async () => {
  await B.wallet.bringToFront();
  await pickAccount(B.wallet, 'new');
  await B.wallet.click(tid('tab-vsetup'));
  await B.wallet.click(tid('vault-choose-join'));
  await B.wallet.click(tid('vault-member-export'));
  const text = await B.wallet.inputValue(tid('vault-member-text'));
  const fp = await B.wallet.textContent(tid('vault-my-fp'));
  const o = JSON.parse(text);
  assert.ok(!/mnemonic|seed|secret|private/i.test(text), '成员公钥不得含私密材料');
  assert.ok(o.mldsaPk && o.ecdsa);
  memberB = { text, fp };
});

let memberC;
test('独立工具生成成员 C 的密钥（不在创建流程里）', async () => {
  const w = B.wallet;
  await w.click('text=← 返回选择');
  await w.click(tid('vault-choose-keygen'));
  await w.click(tid('vault-keygen-go'));
  const text = await w.inputValue(tid('vault-keygen-text'));
  const fp = await w.textContent(tid('vault-keygen-fp'));
  assert.ok(!/mnemonic/i.test(text), '公钥文本不含助记词');
  assert.equal(await w.$(tid('vault-keygen-mnemonic')), null, '助记词默认不显示');
  await w.click(tid('vault-keygen-show'));
  assert.equal((await w.$$(`${tid('vault-keygen-mnemonic')} li`)).length, 24);
  memberC = { text, fp };
  // 回到“加入”页，后面导入待签包
  await w.click('text=← 返回选择');
  await w.click(tid('vault-choose-join'));
});

test('A 用向导创建保险箱：粘贴并核对 B、C 两个公钥的指纹、逐笔确认 4 笔部署、自检全部通过', async () => {
  const w = A.wallet;
  await w.bringToFront();
  await pickAccount(w, 'new');
  await w.click(tid('tab-vsetup'));
  await w.click(tid('vault-choose-create'));
  await w.fill(tid('vault-label'), '家庭储蓄');
  await w.click(tid('vault-next'));
  assert.equal(await w.$(tid('vault-gen-c')), null, '创建流程里不再生成助记词');
  await w.fill(tid('vault-member-b'), memberB.text);
  await w.click(tid('vault-parse-b'));
  assert.equal(await w.textContent(tid('vault-b-fp')), memberB.fp, '两台设备显示的指纹一致');
  // 只有 B 时不能继续；B、C 填同一把钥匙也不能继续
  assert.equal(await w.isDisabled(tid('vault-next')), true);
  await w.fill(tid('vault-member-c'), memberB.text);
  await w.click(tid('vault-parse-c'));
  await w.waitForSelector(tid('vault-c-fp'));
  assert.equal(await w.isDisabled(tid('vault-next')), true);
  await w.fill(tid('vault-member-c'), memberC.text);
  await w.click(tid('vault-parse-c'));
  await w.waitForFunction((fp) => document.querySelector('[data-testid="vault-c-fp"]')?.textContent === fp, memberC.fp);
  await w.click(tid('vault-next'));
  assert.equal(await w.$(tid('vault-daily')), null, '创建时不再设每日额度');
  // 门限：3 位成员只有 2/3 一种（不提供 3/3）
  assert.equal(await w.isChecked(tid('vault-threshold-2')), true);
  assert.equal(await w.$(tid('vault-threshold-3')), null, '3 人保险箱不提供 3/3');
  assert.match(await w.textContent(tid('vault-summary')), /2\/3/);
  await w.click(tid('vault-deploy'));
  for (let i = 0; i < 4; i++) {
    const c = await A.nextConfirm();
    const to = i < 3 ? deployments.ownerFactory : deployments.proxyFactory;
    // 确认窗口认出内置工厂的部署调用，不再报“无法解码”
    await c.waitForSelector(tid('action'));
    assert.equal(await c.textContent(tid('action')), i < 3 ? '部署保险箱成员适配器' : '创建保险箱');
    assert.doesNotMatch(await c.textContent('body'), /无法解码/);
    if (i < 3) {
      assert.equal(await c.textContent(tid('adapter-type')), '混合（ECDSA + ML-DSA）');
      assert.match(await c.textContent(tid('adapter-member')), new RegExp(`成员 ${'ABC'[i]} · 指纹`), '对上本机登记的成员');
    } else {
      assert.equal(await c.textContent(tid('vault-threshold')), '2/3');
      assert.ok(await c.$(tid('vault-create-label')), '创建调用与本机登记的保险箱一致');
    }
    assert.equal(await c.textContent(tid('risk-level')).then((t) => /高危|阻止/.test(t)), false);
    const r = await approve(c, { tail: to });
    steps.push({ step: i < 3 ? `部署成员适配器 ${'ABC'[i]}（含 ML-DSA 公钥 SSTORE2）` : '创建 Safe（不启用模块、不设 fallback）', hash: hashFrom(r) });
  }
  await w.bringToFront();
  await w.click(tid('tab-vault'));
  await w.waitForSelector(tid('vault-check-ok'), { timeout: 90_000 });
  const st = await send(A, { type: 'state' });
  const list = await send(A, { type: 'safeList' });
  vaultAddr = list.result.vaults[0].address;
  assert.equal(list.result.vaults[0].members.length, 3);
  assert.equal(list.result.vaults[0].members.filter((m) => m.ownerIndex !== undefined).length, 1, '本机只持有成员 A');
  assert.ok(st.result);
  // 身份链：普通账户 → 成员密钥（指纹）→ Safe 成员地址 → 保险箱；Safe 成员地址必须是链上 getOwners() 里的一个
  await w.waitForSelector(tid('vault-identity'));
  const mineA = list.result.vaults[0].members.find((m) => m.ownerIndex !== undefined);
  assert.equal(await w.textContent(tid('vault-id-fingerprint')), mineA.fingerprint);
  const shownAdapter = (await w.textContent(tid('vault-id-adapter'))).trim().toLowerCase();
  const ownersHex = await rpc(anvil.url, 'eth_call', [{ to: vaultAddr, data: '0xa0e67e2b' }, 'latest']);
  const owners = ownersHex.slice(130).match(/.{64}/g).slice(0, 3).map((x) => '0x' + x.slice(24));
  assert.ok(owners.includes(shownAdapter), 'Safe 成员地址与链上 Owners 一致');
  assert.notEqual(shownAdapter, (await w.textContent(tid('vault-id-account'))).trim().toLowerCase(), '普通账户不是成员地址');
  assert.equal((await w.textContent(tid('vault-id-vault'))).trim().toLowerCase(), vaultAddr.toLowerCase());
  assert.equal((await w.$$(tid('vault-member-adapter'))).length, 3);
  if (process.env.PQW_SHOTS) {
    await (await w.$(tid('vault-identity'))).screenshot({ path: `${process.env.PQW_SHOTS}/vault-identity.png` });
    await (await w.$('.members-diagram')).screenshot({ path: `${process.env.PQW_SHOTS}/vault-members.png` });
    await w.click(tid('account'));
    await w.waitForSelector(tid('menu-vault-hint'));
    await w.waitForTimeout(400);
    await w.screenshot({ path: `${process.env.PQW_SHOTS}/account-menu.png` });
    await w.click(`[data-acct="v:${vaultAddr}"]`);
  }
});

test('充值后余额显示', async () => {
  await rpc(anvil.url, 'anvil_setBalance', [vaultAddr, '0x' + (5n * 10n ** 18n).toString(16)]);
  await A.wallet.waitForFunction(() => document.querySelector('[data-testid="vault-balance"]')?.textContent?.startsWith('5'), null, { timeout: 15_000 });
});

let pkg;
test('A 发起 1.2 ETH 提案并签名，导出待签包', async () => {
  const w = A.wallet;
  await tab(A, 'vsend');
  await w.fill(tid('vault-to'), ACC1);
  await w.fill(tid('vault-amount'), '1.2');
  const wait = A.nextConfirm();
  await w.click(tid('vault-propose'));
  const c = await wait;
  await c.waitForSelector(tid('risk-level'));
  const body = await c.textContent('body');
  assert.match(body, /1\.2/, '确认窗口显示金额');
  assert.match(body, new RegExp(vaultAddr.slice(2, 10), 'i'), '确认窗口显示保险箱地址');
  await approve(c, { tail: ACC1 });
  const p = await waitFor(async () => (await proposals(A)).find((x) => x.signers.length === 1), 'A 的签名');
  assert.equal(p.tx.nonce, '0');
  await tab(A, 'pending');
  await w.waitForSelector(tid('vault-proposal'));
  assert.equal(await w.textContent(tid('vault-sig-count')), '1/2');
  await w.click(tid('vault-export'));
  pkg = await w.inputValue(tid('vault-export-text'));
  assert.ok(pkg.length > 5000);
});

test('弹窗里的保险箱卡片：只读，显示余额和待签数；没有付款和签名入口，点“去签名”打开完整页面', async () => {
  const pop = await A.ctx.newPage();
  await pop.setViewportSize({ width: 380, height: 600 });
  await pop.goto(A.ext('popup.html'));
  await pop.waitForSelector(tid('popup-app'));
  await pickAccount(pop, `v:${vaultAddr}`).catch(async () => {
    // 地址大小写与本机记录不同时按记录里的写法选
    const list = (await send(A, { type: 'safeList' })).result.vaults;
    await pop.keyboard.press('Escape');
    await pickAccount(pop, `v:${list.find((x) => x.address.toLowerCase() === vaultAddr.toLowerCase()).address}`);
  });
  await pop.waitForFunction(() => document.querySelector('[data-testid="vault-balance"]')?.textContent?.startsWith('5'), null, { timeout: 15_000 });
  assert.match(await pop.textContent(tid('popup-vault-pending')), /1/, '显示 1 个待签提案');
  assert.ok((await pop.$(tid('vault-address'))) || (await pop.$(tid('vault-address-locked'))), '显示收款地址，或提示先备份');
  for (const id of ['vault-propose', 'vault-sign', 'vault-execute', 'vault-export', 'tab-vsend', 'tab-members', 'tab-pending']) assert.equal(await pop.$(tid(id)), null, `弹窗里不应有 ${id}`);
  const box = await pop.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(box <= 380, `宽度 ${box}`);
  for (const type of ['safeSign', 'safePropose', 'safeExecute', 'safeManage', 'safeExportVault']) {
    const r = await pop.evaluate((t) => chrome.runtime.sendMessage({ type: t, vault: 'x' }), type);
    assert.ok(r?.error, `${type} 应被拒绝`);
  }
  await pop.screenshot({ path: process.env.PQW_SHOT_DIR ? `${process.env.PQW_SHOT_DIR}/pop-vault.png` : '/dev/null' }).catch(() => {});
  const [full] = await Promise.all([A.ctx.waitForEvent('page'), pop.click(`${tid('popup-vault-pending')} button`)]);
  await full.waitForSelector('[data-testid="tab-pending"].on');
  await full.waitForSelector(tid('vault-proposal'));
  assert.match(full.url(), /wallet\.html#pending/);
  await full.close();
  if (!pop.isClosed()) await pop.close();
  await A.wallet.bringToFront();
});

test('篡改的待签包被拒绝（交易哈希重算 / 链上验签）', async () => {
  const o = JSON.parse(pkg);
  o.tx.value = (BigInt(o.tx.value) * 10n).toString();
  const r = await send(B, { type: 'safeImport', text: JSON.stringify(o) });
  assert.ok(r.error, '金额被改后签名不再有效');
});

test('B 导入待签包、链上验证 A 的签名、签名并导出', async () => {
  const w = B.wallet;
  await w.bringToFront();
  await w.fill(tid('vault-import-text'), pkg);
  await w.click(tid('vault-import'));
  await w.waitForSelector(tid('tab-pending'), { timeout: 15_000 });
  await tab(B, 'pending');
  await w.waitForSelector(tid('vault-sign'));
  const wait = B.nextConfirm();
  await w.click(tid('vault-sign'));
  await approve(await wait, { tail: ACC1 });
  await waitFor(async () => (await proposals(B)).find((x) => x.signers.length === 2), 'B 的签名');
  await w.bringToFront();
  await w.click(tid('vault-export'));
  pkg = await w.inputValue(tid('vault-export-text'));
});

test('A 导入 B 的签名并执行：链上转账 1.2 ETH', async () => {
  const w = A.wallet;
  await tab(A, 'pending');
  await w.fill(tid('vault-import-text'), pkg);
  await w.click(tid('vault-import'));
  await w.waitForFunction(() => document.querySelector('[data-testid="vault-sig-count"]')?.textContent === '2/2', null, { timeout: 15_000 });
  const before1 = await balance(ACC1);
  const wait = A.nextConfirm();
  await w.click(tid('vault-execute'));
  const r = await approve(await wait, { tail: vaultAddr });
  steps.push({ step: 'execTransaction（2 个混合签名：ECDSA + ML-DSA-44，各经 ERC-1271 验证）', hash: hashFrom(r) });
  await waitFor(async () => (await proposals(A)).find((x) => x.status === 'executed'), '执行完成');
  assert.equal((await balance(ACC1)) - before1, 1_200_000_000_000_000_000n);
  await waitFor(async () => {
    const tx = (await send(A, { type: 'history' })).result.find(e => e.txHash === hashFrom(r));
    return tx?.status === 'finalized' && tx.business?.outerStatus === 'finalized' && tx.business.businessStatus === 'executed' &&
      tx.paymentRecipient?.toLowerCase() === ACC1.toLowerCase();
  }, '外层付款和保险箱执行均已确认');
});

test('本机成员升级为纯 ML-DSA：A 发起、B 签名、A 执行，之后用纯签名仍可转账', async () => {
  const w = A.wallet;
  await tab(A, 'members');
  let wait = A.nextConfirm();
  await w.click(tid('vault-to-pure'));
  // 第一笔：部署同一 ML-DSA 公钥的纯适配器（普通交易）；第二笔：A 以成员身份签 swapOwner 提案
  const dep = await approve(await wait, { tail: deployments.ownerFactory });
  steps.push({ step: '部署纯 ML-DSA 适配器（公钥块已存在，复用 SSTORE2）', hash: hashFrom(dep) });
  await approve(await A.nextConfirm(), { tail: vaultAddr });
  const p = await waitFor(async () => (await proposals(A)).find((x) => x.status === 'collecting' && x.signers.length === 1), 'swap 提案');
  await w.bringToFront();
  await tab(A, 'pending');
  await w.click(tid('vault-export'));
  const text = await w.inputValue(tid('vault-export-text'));
  await B.wallet.bringToFront();
  await tab(B, 'pending');
  await B.wallet.fill(tid('vault-import-text'), text);
  await B.wallet.click(tid('vault-import'));
  await B.wallet.waitForSelector(tid('vault-sign'));
  wait = B.nextConfirm();
  await B.wallet.click(tid('vault-sign'));
  await approve(await wait, { tail: vaultAddr });
  await waitFor(async () => (await proposals(B)).find((x) => x.id === p.id && x.signers.length === 2), 'B 签 swap');
  await B.wallet.click(tid('vault-export'));
  const back = await B.wallet.inputValue(tid('vault-export-text'));
  await tab(A, 'pending');
  await w.fill(tid('vault-import-text'), back);
  await w.click(tid('vault-import'));
  await w.waitForSelector(tid('vault-execute'));
  wait = A.nextConfirm();
  await w.click(tid('vault-execute'));
  const r = await approve(await wait, { tail: vaultAddr });
  steps.push({ step: 'swapOwner：成员 A 换成纯 ML-DSA 适配器（2-of-3 签名，立即生效）', hash: hashFrom(r) });
  await waitFor(async () => (await proposals(A)).find((x) => x.id === p.id && x.status === 'executed'), '提案执行');
  const mine = await waitFor(async () => {
    await send(A, { type: 'safeStatus', vault: vaultAddr });
    const m = (await send(A, { type: 'safeList' })).result.vaults[0].members.find((x) => x.ownerIndex !== undefined);
    return m.hybrid === false && m;
  }, '本机成员表更新');
  assert.equal(mine.hybrid, false, '本机成员现在是纯 ML-DSA');
  await tab(A, 'vault');
  await w.waitForSelector(tid('vault-check-ok'), { timeout: 30_000 });
});

test('纯 ML-DSA（A）+ 混合（B）签名执行第二笔转账', async () => {
  const w = A.wallet;
  await tab(A, 'vsend');
  await w.fill(tid('vault-to'), ACC1);
  await w.fill(tid('vault-amount'), '0.3');
  let wait = A.nextConfirm();
  await w.click(tid('vault-propose'));
  await approve(await wait, { tail: ACC1 });
  const p = await waitFor(async () => (await proposals(A)).find((x) => x.status === 'collecting' && x.signers.length === 1), '提案');
  const r1 = await send(A, { type: 'safeExport', id: p.id });
  const imp = await send(B, { type: 'safeImport', text: r1.result.text });
  assert.ok(!imp.error, JSON.stringify(imp.error));
  wait = B.nextConfirm();
  const s = send(B, { type: 'safeSign', id: p.id });
  await approve(await wait, { tail: ACC1 });
  await s;
  await waitFor(async () => (await proposals(B)).find((x) => x.id === p.id && x.signers.length === 2), 'B 签名');
  const r2 = await send(B, { type: 'safeExport', id: p.id });
  assert.ok(!(await send(A, { type: 'safeImport', text: r2.result.text })).error);
  const before1 = await balance(ACC1);
  wait = A.nextConfirm();
  const ex = send(A, { type: 'safeExecute', id: p.id, payerIndex: 0 });
  const r = await approve(await wait, { tail: vaultAddr });
  await ex;
  steps.push({ step: 'execTransaction（纯 ML-DSA + 混合）', hash: hashFrom(r) });
  await waitFor(async () => (await proposals(A)).find((x) => x.id === p.id && x.status === 'executed'), '执行');
  assert.equal((await balance(ACC1)) - before1, 300_000_000_000_000_000n);
});

test('LK-14 成员序号不超过恢复时的搜索范围：255 可用，256 及以上不使用', async () => {
  const hi = (await send(A, { type: 'safeMemberExport', index: 255 })).result;
  assert.equal(hi.index, 255);
  // 超出范围的序号被忽略，改用下一个未用序号（不会生成换设备后找不回的成员密钥）
  const over = (await send(A, { type: 'safeMemberExport', index: 256 })).result;
  assert.ok(over.index < 256, `序号 ${over.index}`);
  assert.notEqual(over.fingerprint, hi.fingerprint);
});

test('门限只允许 2/3、2/4、3/4：3 人保险箱不能改成 3/3（界面不提供，后台与 Rust 都拒绝）', async () => {
  const w = A.wallet;
  await tab(A, 'members');
  assert.equal(await w.textContent(tid('vault-threshold-current')), '2/3');
  await w.waitForSelector(tid('vault-threshold-fixed'));
  assert.equal(await w.$(tid('vault-change-threshold')), null);
  const r = await send(A, { type: 'safeManage', vault: vaultAddr, kind: 'changeThreshold', threshold: 3, payerIndex: 0 });
  assert.match(r.error?.message ?? '', /BAD_THRESHOLD/);
  const st = await send(A, { type: 'safeStatus', vault: vaultAddr });
  assert.ok(st.result.check.some((c) => /门限组合 2\/3 在允许范围内/.test(c.name) && c.ok));
  assert.deepEqual(st.result.policy.thresholds, [2]);
});

test('单设备体验（测试网）：本机兼任成员 B、C，一台设备完成创建、两次签名与执行', async () => {
  const w = A.wallet;
  await w.bringToFront();
  await pickAccount(w, 'new');
  await w.click(tid('tab-vsetup'));
  await w.click(tid('vault-choose-create'));
  await w.fill(tid('vault-label'), '单机测试');
  await w.click(tid('vault-next'));
  await w.click(tid('vault-b-local'));
  await w.waitForSelector(tid('vault-b-fp'));
  await w.click(tid('vault-c-local'));
  await w.waitForSelector(tid('vault-c-fp'));
  assert.notEqual(await w.textContent(tid('vault-b-fp')), await w.textContent(tid('vault-c-fp')));
  await w.click(tid('vault-next'));
  assert.match(await w.$eval(tid('vault-summary'), (e) => e.parentElement.textContent), /本机兼任/);
  await w.click(tid('vault-deploy'));
  for (let i = 0; i < 4; i++) await approve(await A.nextConfirm(), { tail: i < 3 ? deployments.ownerFactory : deployments.proxyFactory });
  await w.bringToFront();
  await w.waitForSelector(tid('vault-check-ok'), { timeout: 90_000 });
  const list = (await send(A, { type: 'safeList' })).result.vaults;
  const solo = list.find((x) => x.label === '单机测试');
  assert.equal(solo.members.filter((m) => m.ownerIndex !== undefined).length, 3, '本机持有 A、B、C');
  await rpc(anvil.url, 'anvil_setBalance', [solo.address, '0x' + (10n ** 18n).toString(16)]);
  const p0 = await send(A, { type: 'safePropose', vault: solo.address, to: ACC1, value: '100000000000000000', data: '0x' });
  await approve(await A.nextConfirm(), { tail: ACC1 });
  await waitFor(async () => (await send(A, { type: 'safeList' })).result.proposals.find((x) => x.id === p0.result.id && x.signers.length === 1), '第一签');
  await tab(A, 'pending');
  await w.waitForSelector(tid('vault-sign'));
  assert.match(await w.textContent(tid('vault-sign')), /成员 B/);
  let wait = A.nextConfirm();
  await w.click(tid('vault-sign'));
  await approve(await wait, { tail: ACC1 });
  await waitFor(async () => (await send(A, { type: 'safeList' })).result.proposals.find((x) => x.id === p0.result.id && x.signers.length === 2), '第二签');
  const before1 = await balance(ACC1);
  wait = A.nextConfirm();
  await w.click(tid('vault-execute'));
  await approve(await wait, { tail: solo.address });
  await waitFor(async () => (await balance(ACC1)) - before1 === 100_000_000_000_000_000n, '到账');
});

let solo, token;
const tokenBal = async (a) => BigInt(await rpc(anvil.url, 'eth_call', [{ to: token, data: '0x70a08231' + a.slice(2).toLowerCase().padStart(64, '0') }, 'latest']));

/** 单设备保险箱：本机已作为成员 A 签过第一签 → 再以成员 B 签名 → 执行，等到上链。 */
async function soloFinish(id, execTail, signTail) {
  const w = A.wallet;
  await waitFor(async () => (await send(A, { type: 'safeList' })).result.proposals.find((x) => x.id === id && x.signers.length === 1), '第一签');
  await tab(A, 'pending');
  await w.waitForSelector(tid('vault-sign'));
  let wait = A.nextConfirm();
  await w.click(tid('vault-sign'));
  await approve(await wait, { tail: signTail });
  await waitFor(async () => (await send(A, { type: 'safeList' })).result.proposals.find((x) => x.id === id && x.signers.length === 2), '第二签');
  await w.waitForSelector(tid('vault-execute'));
  wait = A.nextConfirm();
  await w.click(tid('vault-execute'));
  await approve(await wait, { tail: execTail });
  await waitFor(async () => {
    await send(A, { type: 'safeStatus', vault: solo.address });
    return (await send(A, { type: 'safeList' })).result.proposals.find((x) => x.id === id && x.status === 'executed');
  }, '执行完成');
}

test('ERC-20 代币（6 位小数，模仿 USDT）：保险箱显示代币余额，界面选代币发起两人签名付款', async () => {
  const w = A.wallet;
  solo = (await send(A, { type: 'safeList' })).result.vaults.find((x) => x.label === '单机测试');
  const out = execFileSync(FORGE, ['create', 'src/test/PqwTestToken.sol:PqwTestToken', '--rpc-url', anvil.url, '--private-key', DEPLOYER_KEY, '--broadcast'], { cwd: CONTRACTS, encoding: 'utf8' });
  token = /Deployed to: (0x[0-9a-fA-F]{40})/.exec(out)[1];
  execFileSync(CAST, ['send', token, 'mint(address,uint256)', solo.address, '1000000000', '--rpc-url', anvil.url, '--private-key', DEPLOYER_KEY], { stdio: 'pipe' });
  const t = await send(A, { type: 'addToken', address: token });
  assert.equal(t.result.symbol, 'tUSD');
  await tab(A, 'vault');
  await w.waitForFunction(() => /1,?000 tUSD/.test(document.querySelector('[data-testid="vault-token-balances"]')?.textContent ?? ''), null, { timeout: 15_000 });

  await tab(A, 'vsend');
  await w.selectOption(tid('vault-asset'), token);
  await w.fill(tid('vault-to'), ACC1);
  await w.fill(tid('vault-amount'), '25.5');
  const wait = A.nextConfirm();
  await w.click(tid('vault-propose'));
  const c = await wait;
  await c.waitForSelector(tid('amount'));
  assert.equal((await c.textContent(tid('amount'))).trim(), '25.5 tUSD', '确认窗口按代币小数位与符号显示金额');
  await approve(c, { tail: ACC1 });
  const p = (await send(A, { type: 'safeList' })).result.proposals.find((x) => x.vault === solo.address && x.status === 'collecting');
  assert.equal(p.tx.to.toLowerCase(), token.toLowerCase(), '代币付款的目标是代币合约');
  await tab(A, 'pending');
  await w.waitForSelector(tid('vault-proposal-amount'));
  assert.match(await w.textContent(tid('vault-proposal-amount')), /25\.5 tUSD/);
  const before = await tokenBal(ACC1);
  await soloFinish(p.id, solo.address, ACC1);
  assert.equal((await tokenBal(ACC1)) - before, 25_500_000n);
  const evidence = (await send(A, { type: 'history' })).result.find(e => e.safeProposalId === p.id)?.paymentEvidence;
  assert.equal(evidence?.asset, 'erc20');
  assert.equal(evidence.token.toLowerCase(), token.toLowerCase());
  assert.equal(evidence.payer.toLowerCase(), solo.address.toLowerCase());
  assert.equal(evidence.recipient.toLowerCase(), ACC1.toLowerCase());
  assert.equal(evidence.amount, '25500000');
});

test('DApp 首次连接默认选中当前保险箱：交易进入待签队列，消息签名被拒绝', async () => {
  await A.wallet.bringToFront();
  await pickAccount(A.wallet, `v:${vaultAddr}`);
  await waitFor(async () => (await send(A, { type: 'state' })).result.selectedVault === vaultAddr, '选中同链保险箱', 5000);
  const d = await A.ctx.newPage();
  await d.goto(server.url);
  await d.waitForFunction(() => !!window.ethereum);
  const wait = A.nextConfirm();
  const acc = d.evaluate(() => window.ethereum.request({ method: 'eth_requestAccounts' }));
  const c = await wait;
  await c.bringToFront();
  await c.waitForSelector(tid('connect-account'), { timeout: 15_000 });
  assert.equal(await c.inputValue(tid('connect-account')), `v:${vaultAddr}`);
  await c.click(tid('approve'));
  const accounts = await acc;
  assert.equal(accounts[0].toLowerCase(), vaultAddr.toLowerCase());
  // 钱包切换到另一个保险箱，重新授权仍沿用原地址。
  await A.wallet.bringToFront();
  await pickAccount(A.wallet, `v:${solo.address}`);
  await waitFor(async () => (await send(A, { type: 'state' })).result.selectedVault === solo.address, '切回原保险箱', 5000);
  const again = d.evaluate(() => window.ethereum.request({ method: 'wallet_requestPermissions', params: [{ eth_accounts: {} }] }));
  const reconnect = await A.nextConfirm();
  await reconnect.bringToFront();
  assert.equal(await reconnect.inputValue(tid('connect-account')), `v:${vaultAddr}`);
  await reconnect.click(tid('approve'));
  await again;
  const before = (await proposals(A)).length;
  const sendWait = A.nextConfirm();
  const tx = d.evaluate((a) => window.ethereum.request({ method: 'eth_sendTransaction', params: [{ from: a, to: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8', value: '0x16345785d8a0000' }] }).then(() => 'ok', (e) => `${e.code}:${e.message}`), accounts[0]);
  await approve(await sendWait, { tail: ACC1 });
  assert.match(await tx, /^-32050:.*vault/i, '已排队等待联签，不是用户拒绝');
  assert.equal((await proposals(A)).length, before + 1, 'DApp 交易成为保险箱提案');
  const sig = await d.evaluate((a) => window.ethereum.request({ method: 'personal_sign', params: ['0x68656c6c6f', a] }).then(() => 'ok', (e) => String(e.code)), accounts[0]);
  assert.equal(sig, '4200', '保险箱地址不支持消息签名');
});

test('首次连接时移除预选保险箱，确认页须重选，完整页和弹窗均退出该保险箱', async () => {
  const backup = (await send(B, { type: 'safeExportVault', vault: vaultAddr })).result.text;
  const w = B.wallet;
  const popup = await B.ctx.newPage();
  const d = await B.ctx.newPage();
  try {
    await w.bringToFront();
    await pickAccount(w, 'v:' + vaultAddr);
    await tab(B, 'members');
    await popup.goto(B.ext('popup.html'));
    await popup.waitForSelector(tid('account') + '[data-value="v:' + vaultAddr + '"]');
    await waitFor(async () => (await send(B, { type: 'state' })).result.selectedVault === vaultAddr, '选中保险箱', 5000);
    await d.goto(server.url);
    await d.waitForFunction(() => !!window.ethereum);
    const pending = d.evaluate(() => window.ethereum.request({ method: 'eth_requestAccounts' }).catch(e => e.code));
    const c = await B.nextConfirm();
    await c.waitForSelector(tid('approve') + ':enabled');
    assert.equal(await c.inputValue(tid('connect-account')), 'v:' + vaultAddr);
    await w.bringToFront();
    w.once('dialog', dialog => dialog.accept());
    await w.getByRole('button', { name: '从本机移除' }).click();
    await c.bringToFront();
    await c.waitForSelector(tid('connection-unavailable'), { timeout: 5000 });
    assert.ok((await c.innerText(tid('connection-unavailable'))).includes(vaultAddr));
    assert.equal(await c.inputValue(tid('connect-account')), '');
    assert.ok(await c.isDisabled(tid('approve')));
    assert.deepEqual(await d.evaluate(() => window.ethereum.request({ method: 'eth_accounts' })), []);
    if (process.env.SHOTS) await c.screenshot({ path: process.env.SHOTS + '/initial-vault-removed.png' });
    for (const page of [w, popup]) {
      await page.bringToFront();
      await page.waitForSelector(tid('tab-assets'), { timeout: 5000 });
      assert.equal(await page.getAttribute(tid('account'), 'data-value'), 'a:0');
      await page.click(tid('account'));
      assert.equal(await page.locator('[data-acct="v:' + vaultAddr + '"]').count(), 0);
      await page.keyboard.press('Escape');
    }
    await c.bringToFront();
    await c.selectOption(tid('connect-account'), 'a:0');
    await c.click(tid('approve'));
    assert.deepEqual(await pending, [(await send(B, { type: 'state' })).result.accounts[0].address]);
    // 完整页重新导入后，已打开的弹窗同步菜单，但保留自己的选择。
    await w.bringToFront();
    await pickAccount(w, 'new');
    await w.click(tid('vault-choose-join'));
    await w.fill(tid('vault-import-text'), backup);
    await w.click(tid('vault-import'));
    await w.waitForSelector(tid('tab-members'), { timeout: 7000 });
    await popup.bringToFront();
    await popup.click(tid('account'));
    await popup.waitForSelector('[data-acct="v:' + vaultAddr + '"]', { timeout: 5000 });
    assert.equal(await popup.getAttribute(tid('account'), 'data-value'), 'a:0');
    if (process.env.SHOTS) await popup.screenshot({ path: process.env.SHOTS + '/vault-reimport.png', animations: 'disabled' });
    await w.bringToFront();
    await pickAccount(w, 'a:0');
  } finally {
    await send(B, { type: 'revokeConnection', origin: server.url });
    await popup.close();
    await d.close();
  }
});

test('移除已连接的保险箱后仍显示原地址，重新授权须主动选址', async () => {
  const d = await B.ctx.newPage();
  await d.goto(server.url);
  await d.waitForFunction(() => !!window.ethereum);
  const request = () => d.evaluate(() => window.ethereum.request({ method: 'wallet_requestPermissions', params: [{ eth_accounts: {} }] }));
  const connect = request();
  const c = await B.nextConfirm();
  await c.selectOption(tid('connect-account'), 'v:' + vaultAddr);
  await c.click(tid('approve'));
  await connect;
  const backup = (await send(B, { type: 'safeExportVault', vault: vaultAddr })).result.text;
  const pending = d.evaluate(() => window.ethereum.request({ method: 'wallet_requestPermissions', params: [{ eth_accounts: {} }] }).then(() => 0, e => e.code));
  const open = await B.nextConfirm();
  await open.waitForSelector(tid('approve') + ':enabled');
  assert.equal(await open.inputValue(tid('connect-account')), 'v:' + vaultAddr);
  try {
    assert.ok((await send(B, { type: 'safeForget', vault: vaultAddr })).result.ok);
    await open.waitForSelector(tid('connection-unavailable'), { timeout: 5000 });
    assert.equal(await open.inputValue(tid('connect-account')), '');
    assert.ok(await open.isDisabled(tid('approve')));
    await open.click(tid('reject'));
    assert.equal(await pending, 4001);
    await B.wallet.bringToFront();
    await B.wallet.reload();
    await B.wallet.click(tid('tab-connections'));
    assert.equal(await B.wallet.inputValue(tid('connection-address')), '');
    assert.ok((await B.wallet.innerText(tid('connection-unavailable'))).includes(vaultAddr));
    assert.deepEqual(await d.evaluate(() => window.ethereum.request({ method: 'eth_accounts' })), [vaultAddr]);
    const again = request();
    const w = await B.nextConfirm();
    await w.bringToFront();
    assert.equal(await w.inputValue(tid('connect-account')), '');
    assert.ok((await w.innerText(tid('connection-unavailable'))).includes(vaultAddr));
    assert.ok(await w.isDisabled(tid('approve')));
    if (process.env.SHOTS) await w.screenshot({ path: process.env.SHOTS + '/missing-vault.png' });
    await w.selectOption(tid('connect-account'), 'a:0');
    await w.click(tid('approve'));
    await again;
    assert.deepEqual(await d.evaluate(() => window.ethereum.request({ method: 'eth_accounts' })), [(await send(B, { type: 'state' })).result.accounts[0].address]);
  } finally {
    await send(B, { type: 'revokeConnection', origin: server.url });
    assert.ok((await send(B, { type: 'safeImport', text: backup })).result.mine);
    await d.close();
  }
});

test('作废卡住的提案：同序号空交易凑齐签名执行后，原提案再也不能执行，后续提案不再被卡住（审计 LK-05）', async () => {
  const list = async () => (await send(A, { type: 'safeList' })).result.proposals.filter((x) => x.vault.toLowerCase() === solo.address.toLowerCase());
  const p0 = await send(A, { type: 'safePropose', vault: solo.address, to: ACC1, value: '10000000000000000', data: '0x' });
  await approve(await A.nextConfirm(), { tail: ACC1 });
  const stuck = await waitFor(async () => (await list()).find((x) => x.id === p0.result.id && x.signers.length === 1), '待作废的提案');
  // 作废：确认窗口说清这是空交易
  let wait = A.nextConfirm();
  const rj = await send(A, { type: 'safeReject', id: stuck.id });
  assert.ok(!rj.error, JSON.stringify(rj.error));
  const c = await wait;
  await c.waitForSelector(tid('safe-rejection'));
  assert.match(await c.textContent(tid('action')), /作废/);
  await approve(c, { tail: solo.address });
  const r = await waitFor(async () => (await list()).find((x) => x.id === rj.result.id && x.signers.length === 1), '作废提案第一签');
  assert.equal(r.tx.nonce, stuck.tx.nonce, '作废提案占用同一序号');
  assert.equal(r.tx.to.toLowerCase(), solo.address.toLowerCase());
  assert.match((await send(A, { type: 'safeReject', id: r.id })).error?.message ?? '', /ALREADY_REJECTION/);
  // 本机兼任成员 B：再签一次并执行
  wait = A.nextConfirm();
  send(A, { type: 'safeSign', id: r.id });
  await approve(await wait, { tail: solo.address });
  await waitFor(async () => (await list()).find((x) => x.id === r.id && x.signers.length === 2), '作废提案第二签');
  wait = A.nextConfirm();
  send(A, { type: 'safeExecute', id: r.id, payerIndex: 0 });
  await approve(await wait, { tail: solo.address });
  await waitFor(async () => { await send(A, { type: 'safeStatus', vault: solo.address }); return (await list()).find((x) => x.id === r.id && x.status === 'executed'); }, '作废提案执行');
  const old = await waitFor(async () => (await list()).find((x) => x.id === stuck.id && x.status === 'failed'), '原提案被取代');
  assert.equal(old.status, 'failed');
  const p1 = await send(A, { type: 'safePropose', vault: solo.address, to: ACC1, value: '10000000000000000', data: '0x' });
  await approve(await A.nextConfirm(), { tail: ACC1 });
  const next = await waitFor(async () => (await list()).find((x) => x.id === p1.result.id), '后续提案');
  assert.equal(BigInt(next.tx.nonce), BigInt(stuck.tx.nonce) + 1n, '后续提案用下一个序号');
});

test('保险箱信息（恢复用）：B 导出后从本机移除保险箱，再导入即可恢复成员身份（审计 LK-07）', async () => {
  const ex = await send(B, { type: 'safeExportVault', vault: vaultAddr });
  assert.ok(!ex.error, JSON.stringify(ex.error));
  assert.doesNotMatch(ex.result.text, /mnemonic|seed|private/i, '只含公开信息');
  await send(B, { type: 'safeForget', vault: vaultAddr });
  assert.ok(!(await send(B, { type: 'safeList' })).result.vaults.some((x) => x.address.toLowerCase() === vaultAddr.toLowerCase()));
  // 篡改成员公钥：适配器地址对不上，拒绝
  const bad = JSON.parse(ex.result.text);
  bad.vault.members[0].mldsaPk = bad.vault.members[1].mldsaPk;
  assert.ok((await send(B, { type: 'safeImport', text: JSON.stringify(bad) })).error);
  const imp = await send(B, { type: 'safeImport', text: ex.result.text });
  assert.ok(!imp.error, JSON.stringify(imp.error));
  assert.equal(imp.result.id, null);
  assert.equal(imp.result.mine, true, 'B 重新认出自己是成员');
  const st = await waitFor(async () => { const x = await send(B, { type: 'safeStatus', vault: vaultAddr }); return x.result?.check && x.result; }, 'B 自检');
  assert.equal(st.checkOk, true);
});

test('强制备份：未备份时首页不显示收款地址；保存备份文件并确认后才显示；备份文件里写有恢复步骤；成员变更后要求重新备份', async () => {
  const w = A.wallet;
  await w.bringToFront();
  const before = (await send(A, { type: 'safeStatus', vault: vaultAddr })).result;
  assert.equal(before.needsBackup, true, '创建后尚未备份');
  await w.reload();
  await pickAccount(w, `v:${(await send(A, { type: 'safeList' })).result.vaults.find((x) => x.address.toLowerCase() === vaultAddr.toLowerCase()).address}`);
  await w.click(tid('tab-vault'));
  await w.waitForSelector(tid('vault-backup-required'));
  await w.waitForSelector(tid('vault-address-locked'));
  assert.equal(await w.$(tid('vault-address')), null, '未备份不显示收款地址');
  assert.equal(await w.isDisabled(tid('vault-backup-done')), true, '没保存文件不能确认');
  const [dl] = await Promise.all([w.waitForEvent('download'), w.click(tid('vault-backup-export'))]);
  assert.match(dl.suggestedFilename(), /^pqw-vault-.*\.json$/);
  const file = JSON.parse(await w.inputValue(tid('vault-backup-text')));
  assert.ok(Array.isArray(file['恢复步骤']) && file['恢复步骤'].length >= 5, '备份文件里有恢复步骤');
  assert.match(file['恢复步骤'].join(''), /助记词.*导入/s);
  assert.doesNotMatch(JSON.stringify(file.vault), /mnemonic|seed|private|ownerIndex/i, '只含公开信息');
  assert.ok(await w.isDisabled(tid('vault-backup-done')));
  const verify = w.locator(tid('vault-backup-required')).locator(tid('verify-download'));
  await verify.setInputFiles({ name: 'wrong.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
  await w.getByText('文件不匹配，请重新选择。').waitFor();
  assert.ok(await w.isDisabled(tid('vault-backup-done')));
  await verify.setInputFiles(await dl.path());
  await w.click(tid('vault-backup-done'));
  await w.waitForSelector(tid('vault-address'));
  assert.equal(await w.$(tid('vault-backup-required')), null);
  const after = (await send(A, { type: 'safeStatus', vault: vaultAddr })).result;
  assert.equal(after.needsBackup, false);
  // 带恢复步骤的备份文件照常能导入（多出的说明字段不影响）；用备份文件登记的保险箱不再要求备份
  await send(B, { type: 'safeForget', vault: vaultAddr });
  const imp = await send(B, { type: 'safeImport', text: JSON.stringify(file) });
  assert.ok(!imp.error, JSON.stringify(imp.error));
  assert.equal(imp.result.mine, true);
  assert.equal((await send(B, { type: 'safeStatus', vault: vaultAddr })).result.needsBackup, false);
});

test('完整备份文件（加密）带上保险箱：每个保险箱一份备份文本，只含公开信息，可直接导入', async () => {
  const b = (await send(A, { type: 'exportBackup' })).result;
  assert.equal(b.formatVersion, 3);
  assert.ok(b.sealed && !JSON.stringify(b).includes(vaultAddr));
  const core = await loadCore();
  const session = core.Session.unlock(Buffer.from(b.vault, 'base64'), PASSWORD, new Uint8Array());
  let records;
  try {
    records = JSON.parse(session.open('wallet-backup-v3', '', Buffer.from(b.sealed, 'base64'))).safeVaults;
  } finally {
    session.free();
  }
  assert.equal(records.length, (await send(A, { type: 'safeList' })).result.vaults.length);
  assert.doesNotMatch(records.join(''), /ownerIndex|mnemonic|private/i);
  const mine = records.find(t => JSON.parse(t).vault.address.toLowerCase() === vaultAddr.toLowerCase());
  assert.ok(mine);
  const restored = await roundTripPayload(b);
  assert.equal(restored.offlineRecovery, true);
  assert.deepEqual(restored.safeVaults, records);
  assert(restored.paths.some(x => x.family === 'safe' && x.address.toLowerCase() === vaultAddr.toLowerCase()));
  assert.doesNotMatch(mine, /ownerIndex|mnemonic|private/i);
  await send(B, { type: 'safeForget', vault: vaultAddr });
  const imp = await send(B, { type: 'safeImport', text: mine });
  assert.ok(!imp.error, JSON.stringify(imp.error));
  assert.equal(imp.result.mine, true);
});

let quad;
/** 4 人保险箱（本机兼任 B、C、D）：本机所有未签的成员依次签名，直到签够 n 个，然后执行。 */
async function quadSignAndExec(id, n, signTail, execTail) {
  const list = async () => (await send(A, { type: 'safeList' })).result.proposals.find((x) => x.id === id);
  for (let k = (await list()).signers.length; k < n; k++) {
    const wait = A.nextConfirm();
    send(A, { type: 'safeSign', id });
    await approve(await wait, { tail: signTail });
    await waitFor(async () => (await list())?.signers.length === k + 1, `第 ${k + 1} 个签名`);
  }
  const wait = A.nextConfirm();
  send(A, { type: 'safeExecute', id, payerIndex: 0 });
  await approve(await wait, { tail: execTail });
  await waitFor(async () => { await send(A, { type: 'safeStatus', vault: quad.address }); return (await list())?.status === 'executed'; }, '执行完成');
}

test('4 人保险箱：向导加成员 D、只能选 2/4 或 3/4；创建 2/4 后改为 3/4，之后 2 个签名不够、3 个才能执行', async () => {
  const w = A.wallet;
  await w.bringToFront();
  await pickAccount(w, 'new');
  await w.click(tid('tab-vsetup'));
  await w.click(tid('vault-choose-create'));
  await w.fill(tid('vault-label'), '四人测试');
  await w.click(tid('vault-next'));
  await w.click(tid('vault-b-local'));
  await w.waitForSelector(tid('vault-b-fp'));
  await w.click(tid('vault-c-local'));
  await w.waitForSelector(tid('vault-c-fp'));
  await w.click(tid('vault-four'));
  assert.equal(await w.isDisabled(tid('vault-next')), true, '勾选 D 后必须提供 D 的公钥');
  await w.click(tid('vault-d-local'));
  await w.waitForSelector(tid('vault-d-fp'));
  await w.click(tid('vault-next'));
  assert.equal(await w.isChecked(tid('vault-threshold-2')), true);
  await w.waitForSelector(tid('vault-threshold-3'));
  assert.equal(await w.$(tid('vault-threshold-4')), null, '不提供 4/4');
  assert.match(await w.textContent(tid('vault-summary')), /2\/4/);
  await w.click(tid('vault-deploy'));
  for (let i = 0; i < 5; i++) await approve(await A.nextConfirm(), { tail: i < 4 ? deployments.ownerFactory : deployments.proxyFactory });
  await w.bringToFront();
  await w.waitForSelector(tid('vault-check-ok'), { timeout: 90_000 });
  quad = (await send(A, { type: 'safeList' })).result.vaults.find((x) => x.label === '四人测试');
  assert.equal(quad.members.length, 4);
  assert.equal(quad.threshold, 2);
  const ownersHex = await rpc(anvil.url, 'eth_call', [{ to: quad.address, data: '0xa0e67e2b' }, 'latest']);
  assert.equal(Number(BigInt('0x' + ownersHex.slice(66, 130))), 4, '链上 4 个成员');
  await rpc(anvil.url, 'anvil_setBalance', [quad.address, '0x' + (10n ** 18n).toString(16)]);
  // 后台不接受 4/4
  assert.match((await send(A, { type: 'safeManage', vault: quad.address, kind: 'changeThreshold', threshold: 4, payerIndex: 0 })).error?.message ?? '', /BAD_THRESHOLD/);
  // 2/4 → 3/4（当前门限 2，签 2 个即可）
  let wait = A.nextConfirm();
  const r = await send(A, { type: 'safeManage', vault: quad.address, kind: 'changeThreshold', threshold: 3, payerIndex: 0 });
  const c = await wait;
  await c.waitForSelector(tid('safe-change'));
  assert.match(await c.textContent(tid('safe-change')), /门限改为 3\/4/);
  await approve(c, { tail: quad.address });
  await quadSignAndExec(r.result.id, 2, quad.address, quad.address);
  await waitFor(async () => BigInt(await rpc(anvil.url, 'eth_call', [{ to: quad.address, data: '0xe75235b8' }, 'latest'])) === 3n, '链上门限 3');
  const st = await waitFor(async () => { const x = await send(A, { type: 'safeStatus', vault: quad.address }); return x.result?.vault.threshold === 3 && x.result; }, '本机同步 3/4');
  const thresholdProposal = (await send(A, { type: 'safeList' })).result.proposals.find(x => x.id === r.result.id);
  const thresholdReceipt = await rpc(anvil.url, 'eth_getTransactionReceipt', [thresholdProposal.execTxHash]);
  assert.ok(BigInt(await rpc(anvil.url, 'eth_blockNumber', [])) - BigInt(thresholdReceipt.blockNumber) >= 2n, '同步门限须满足确认深度');
  assert.equal(st.checkOk, true, '3/4 自检通过');
  // 3/4 下：两个签名不够执行，第三个签名后执行成功
  const p = await send(A, { type: 'safePropose', vault: quad.address, to: ACC1, value: '10000000000000000', data: '0x' });
  await approve(await A.nextConfirm(), { tail: ACC1 });
  await waitFor(async () => (await send(A, { type: 'safeList' })).result.proposals.find((x) => x.id === p.result.id && x.signers.length === 1), '第一签');
  wait = A.nextConfirm();
  send(A, { type: 'safeSign', id: p.result.id });
  await approve(await wait, { tail: ACC1 });
  await waitFor(async () => (await send(A, { type: 'safeList' })).result.proposals.find((x) => x.id === p.result.id && x.signers.length === 2), '第二签');
  assert.match((await send(A, { type: 'safeExecute', id: p.result.id, payerIndex: 0 })).error?.message ?? '', /NOT_ENOUGH_SIGNATURES/);
  const before1 = await balance(ACC1);
  await quadSignAndExec(p.result.id, 3, ACC1, quad.address);
  assert.equal((await balance(ACC1)) - before1, 10_000_000_000_000_000n);
});

test('轮换本机成员密钥：派生新成员密钥、部署新适配器、3 人签名换掉旧钥匙；之后新钥匙能签名，旧钥匙不再是成员', async () => {
  const oldA = quad.members.find((m) => m.role === 'A');
  let wait = A.nextConfirm();
  const rot = send(A, { type: 'safeManage', vault: quad.address, kind: 'rotate', old: oldA.adapter, payerIndex: 0 });
  await approve(await wait, { tail: deployments.ownerFactory }); // 部署新适配器
  wait = A.nextConfirm();
  const r = await rot;
  assert.ok(!r.error, JSON.stringify(r.error));
  const c = await wait;
  await c.waitForSelector(tid('safe-change'));
  assert.match(await c.textContent(tid('safe-change')), /把 成员 A/);
  await approve(c, { tail: quad.address });
  await quadSignAndExec(r.result.id, 3, quad.address, quad.address);
  const v = await waitFor(async () => { await send(A, { type: 'safeStatus', vault: quad.address }); const x = (await send(A, { type: 'safeList' })).result.vaults.find((y) => y.address === quad.address); return x.members.find((m) => m.role === 'A' && m.adapter !== oldA.adapter) && x; }, '成员表更新');
  const newA = v.members.find((m) => m.role === 'A');
  assert.notEqual(newA.fingerprint, oldA.fingerprint);
  assert.notEqual(newA.ownerIndex, oldA.ownerIndex, '新序号的成员密钥');
  const ownersHex = await rpc(anvil.url, 'eth_call', [{ to: quad.address, data: '0xa0e67e2b' }, 'latest']);
  assert.ok(ownersHex.toLowerCase().includes(newA.adapter.slice(2).toLowerCase()));
  assert.ok(!ownersHex.toLowerCase().includes(oldA.adapter.slice(2).toLowerCase()), '旧钥匙已移出');
  const st = await send(A, { type: 'safeStatus', vault: quad.address });
  assert.equal(st.result.checkOk, true, JSON.stringify(st.result.check));
  // 新钥匙签名并执行一笔付款
  const p = await send(A, { type: 'safePropose', vault: quad.address, to: ACC1, value: '10000000000000000', data: '0x' });
  await approve(await A.nextConfirm(), { tail: ACC1 });
  const before1 = await balance(ACC1);
  await quadSignAndExec(p.result.id, 3, ACC1, quad.address);
  assert.equal((await balance(ACC1)) - before1, 10_000_000_000_000_000n);
  quad = v;
});

test('替换成员：用另一台设备（B 钱包）导出的成员公钥换掉成员 D；执行后 B 导入保险箱信息即认出自己是成员', async () => {
  const exp = await send(B, { type: 'safeMemberExport' });
  const oldD = quad.members.find((m) => m.role === 'D');
  let wait = A.nextConfirm();
  const rep = send(A, { type: 'safeManage', vault: quad.address, kind: 'replace', old: oldD.adapter, member: exp.result.text, payerIndex: 0 });
  await approve(await wait, { tail: deployments.ownerFactory });
  wait = A.nextConfirm();
  const r = await rep;
  assert.ok(!r.error, JSON.stringify(r.error));
  await approve(await wait, { tail: quad.address });
  await quadSignAndExec(r.result.id, 3, quad.address, quad.address);
  const v = await waitFor(async () => { await send(A, { type: 'safeStatus', vault: quad.address }); const x = (await send(A, { type: 'safeList' })).result.vaults.find((y) => y.address === quad.address); return x.members.find((m) => m.fingerprint === exp.result.fingerprint) && x; }, '成员表更新');
  assert.equal(v.members.length, 4);
  const info = await send(A, { type: 'safeExportVault', vault: quad.address });
  const imp = await send(B, { type: 'safeImport', text: info.result.text });
  assert.ok(!imp.error, JSON.stringify(imp.error));
  assert.equal(imp.result.mine, true, 'B 是新的成员 D');
  const st = await waitFor(async () => { const x = await send(B, { type: 'safeStatus', vault: quad.address }); return x.result?.check && x.result; }, 'B 自检');
  assert.equal(st.checkOk, true, JSON.stringify(st.check));
  // 换人提案里重复已有成员的公钥会被拒绝
  const dupe = JSON.stringify({ type: 'pqw-safe-member', v: 1, ecdsa: v.members[1].ecdsa, mldsaPk: v.members[1].mldsaPk });
  assert.match((await send(A, { type: 'safeManage', vault: quad.address, kind: 'replace', old: v.members[2].adapter, member: dupe, payerIndex: 0 })).error?.message ?? '', /DUPLICATE_MEMBER/);
});

test('实测 gas（来自收据）', async () => {
  const rows = [];
  for (const s of steps) {
    assert.ok(s.hash, `${s.step} 缺少交易哈希`);
    const r = await rpc(anvil.url, 'eth_getTransactionReceipt', [s.hash]);
    assert.equal(r.status, '0x1', `${s.step} 应成功`);
    rows.push({ step: s.step, gasUsed: Number(BigInt(r.gasUsed)) });
  }
  console.table(rows);
  const out = process.env.VAULT_GAS_OUT;
  if (out) writeFileSync(out, JSON.stringify({ vault: vaultAddr, rows }, null, 2));
});

