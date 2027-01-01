// 模拟 Hydoria 网关（/v3）与 EVM JSON-RPC，用于端到端测试与手动体验。
// 收到的 NUP7 帧用官方 SDK 完整核对：帧格式、链身份、签名者（从钱包签名恢复）、账本版本与请求序号；
// 通过后按 GLT4 / HDT3 / HDT4 记账，立即“执行”。不模拟共识，只模拟钱包看得到的接口。
import http from 'node:http';
import * as sdk from '../../vendor/hydoria-sdk/index.js';

const u64 = (n) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64BE(BigInt(n));
  return b;
};

export function hydoriaPins(seed = 1) {
  const h = (x) => Buffer.alloc(32, x).toString('hex');
  return { chainDomain: h(0x10 + seed), protocolDomain: h(0x20 + seed), nativeAsset: h(0x30 + seed), evmChainId: 68796901 };
}

/**
 * @param {{ pins?: ReturnType<typeof hydoriaPins>, cors?: boolean, funded?: Record<string, bigint> }} opts
 *   funded：地址（小写）→ Native 余额（atoms）
 */
export async function startHydoriaMock({ pins = hydoriaPins(), cors = true, funded = {}, port = 0 } = {}) {
  const domain = { evmChainId: BigInt(pins.evmChainId), chainDomain: pins.chainDomain };
  const state = {
    height: 100,
    /** `${domain}:${account}` → bigint */
    balances: new Map(),
    evmSent: [],
    revisions: new Map(),
    nonces: new Map(),
    /** 主账户 → Map<序号, 名称>；账户 → Map<槽位, 代理> */
    subs: new Map(),
    agents: new Map(),
    /** 账户 → { revision, threshold, members } */
    multisigs: new Map(),
    actions: new Map(),
    submissions: [],
    /** 设为某个拒绝码时，下一次提交被拒绝 */
    refuseNext: null,
    /** 网关报告的链身份（可改成别的值，测试钉不一致） */
    report: { ...pins },
  };
  for (const [a, v] of Object.entries(funded)) state.balances.set(`native:${a.toLowerCase()}`, BigInt(v));
  const bal = (d, a) => state.balances.get(`${d}:${a}`) ?? 0n;
  const add = (d, a, v) => state.balances.set(`${d}:${a}`, bal(d, a) + v);

  function rules() {
    return Buffer.concat([Buffer.from('NIR4\0\x01', 'latin1'), Buffer.from(state.report.chainDomain, 'hex'), Buffer.from(state.report.protocolDomain, 'hex'), u64(3), u64(1), u64(1_000_000), u64(state.report.evmChainId), Buffer.from([8])]).toString('hex');
  }

  const name32 = (s) => Buffer.concat([Buffer.from(s), Buffer.alloc(32)]).subarray(0, 32);
  /** 已开立的子账户 → { master, index, name } */
  const subOf = (acct) => {
    for (const [master, m] of state.subs) for (const [index, name] of m) if (sdk.subAccountAddressV1(master, index) === acct) return { master, index, name };
  };
  const addr = (b) => '0x' + Buffer.from(b).toString('hex');
  const raw = (a) => Buffer.from(a.slice(2), 'hex');

  function read(keyHex) {
    const key = Buffer.from(keyHex, 'hex');
    const tag = key.subarray(0, 4).toString('latin1');
    if (tag === 'NIR4' && key.length === 4) return rules();
    if (key.toString() === 'CHR1NGP1') return state.noGas ? null :
      Buffer.concat([Buffer.from('NGP1'), u64(4), u64(1), u64(0), u64(1000)]).toString('hex');
    if (tag === 'ACQ1' && key.length === 24) {
      const sub = subOf(addr(key.subarray(4)));
      const ms = state.multisigs.get(addr(key.subarray(4)));
      if (ms && state.mode === undefined) return Buffer.concat([Buffer.from('ACQ1'), Buffer.from([0]), u64(ms.revision), Buffer.alloc(21)]).toString('hex');
      if (state.mode !== undefined || !sub) return state.mode ?? null;
      return Buffer.concat([Buffer.from('ACQ1'), Buffer.from([0]), u64(0), Buffer.from([1]), raw(sub.master)]).toString('hex');
    }
    if (tag === 'ACV1') {
      const acct = addr(key.subarray(4));
      const sub = subOf(acct);
      let bits = 0;
      for (const i of state.subs.get(acct)?.keys() ?? []) bits |= 1 << i;
      const w = Buffer.alloc(4);
      w.writeUInt32BE(bits >>> 0);
      return Buffer.concat([Buffer.from('ACV1'), Buffer.from([0, state.agents.get(acct)?.size ?? 0]), u64(state.multisigs.get(acct)?.revision ?? 0), state.multisigs.has(acct) ? Buffer.concat([Buffer.from([1]), sdk.encodeMultisigV1(state.multisigs.get(acct))]) : Buffer.from([0]),
        sub ? Buffer.concat([Buffer.from([1]), raw(sub.master), Buffer.from([sub.index]), name32(sub.name)]) : bits ? Buffer.concat([Buffer.from([2]), w]) : Buffer.alloc(0)]).toString('hex');
    }
    if (tag === 'SGV1') {
      const acct = addr(key.subarray(4, 24));
      const slot = key[24];
      const a = state.agents.get(acct)?.get(slot);
      return Buffer.concat([Buffer.from('SGV1'), raw(acct), Buffer.from([slot, 0, state.agents.get(acct)?.size ?? 0, a ? 1 : 0]),
        a ? Buffer.concat([name32(a.name), Buffer.from([1]), Buffer.from(a.key, 'hex'), u64(a.approvedMs), u64(a.expiresMs), u64(a.revokedMs)]) : Buffer.alloc(0)]).toString('hex');
    }
    if (tag === 'LRV1') {
      const acct = '0x' + key.subarray(5).toString('hex');
      const r = state.revisions.get(acct);
      return r === undefined ? null : u64(r).toString('hex');
    }
    if (tag === 'ANW1') {
      const acct = '0x' + key.subarray(4).toString('hex');
      const list = state.nonces.get(acct) ?? [];
      return list.length ? Buffer.concat([Buffer.from('ANW1'), Buffer.from([list.length]), ...list.map(u64)]).toString('hex') : null;
    }
    return null;
  }

  /** 多签账户只认成员签名，单钥账户只认自己的签名（intent_auth.rs verify_signer_v1）。 */
  function authorized(i) {
    // 子账户没有密钥，由主账户签名；主账户是多签时由它的成员签名
    if (i.signer !== i.account && subOf(i.account)?.master !== i.signer) return false;
    const ms = state.multisigs.get(i.signer);
    if (!ms) return i.proof.kind === 'key' && (i.signer === i.account || subOf(i.account)?.master === i.signer);
    if (i.proof.kind !== 'multisig') return false;
    try { sdk.verifyMultisigProofsV1(ms, sdk.actionDigestV1(domain, { ...i, payload: Buffer.from(i.canonicalIntent, 'hex') }), i.proof.proofs); return true; } catch { return false; }
  }

  /** SDK 带 domain 核对时不认多签替子账户签名，这种帧只解码，链和签名由 authorized 按节点规则核对。 */
  function inspect(frameHex, max) {
    const i = sdk.inspectSignedNativeIntentV2(frameHex, max);
    return i.proof.kind === 'multisig' && i.signer !== i.account ? i : sdk.inspectSignedNativeIntentV2(frameHex, max, domain);
  }

  function execute(frameHex) {
    const i = inspect(frameHex, 16384); // 核对链与签名
    if (i.body.kind !== 'kernel-control') return { rejected: 5 };
    if (i.gas?.policyRevision !== 4n || i.gas.maximumUnits < 1n) return { rejected: 5 };
    const acct = i.account;
    const rev = state.revisions.get(acct) ?? 0n;
    if (i.body.expectedRevision !== undefined && i.body.expectedRevision !== rev) return { rejected: 4 };
    if (!authorized(i)) return { refuse: 'bad_signature' };
    const used = state.nonces.get(i.signer) ?? []; // 序号窗口按签名者计，主账户与子账户共用
    if (used.includes(i.nonce)) return { refuse: 'nonce_used' };
    const p = Buffer.from(i.body.payload, 'hex');
    const tag = p.subarray(0, 4).toString('latin1');
    let amount;
    let apply;
    const mine = state.agents.get(acct) ?? new Map();
    const now = BigInt(Date.now());
    if (i.body.controlKind === 14 && tag === 'SUB1' && i.signer === acct) {
      amount = 0n;
      apply = () => state.subs.set(acct, new Map(state.subs.get(acct)).set(p[4], p.subarray(5).toString().replace(/\0+$/, '')));
    } else if (i.body.controlKind === 4 && i.body.controlVersion === 2 && tag === 'MSG2') {
      const { multisig, next } = sdk.decodeMultisigV1(p, 13);
      const revision = p.readBigUInt64BE(5);
      if (revision !== BigInt(state.multisigs.get(acct)?.revision ?? 0) || subOf(acct)) return { rejected: 4 };
      const proofs = [];
      for (let at = next; at < p.length;) { const r = sdk.decodeKeyProofV1(p, at); proofs.push(r.proof); at = r.next; }
      const { signingDigest } = sdk.preparePolicyAcceptanceV2({ domain, account: acct, nonce: i.nonce }, revision, multisig);
      try { sdk.verifyMultisigProofsV1(multisig, Buffer.from(signingDigest, 'hex'), proofs); } catch { return { refuse: 'bad_signature' }; }
      amount = 0n;
      apply = () => state.multisigs.set(acct, { ...multisig, revision: Number(revision) + 1 });
    } else if (i.body.controlKind === 1 && tag === 'AGA1') {
      const approval = { slot: p[4], name: p.subarray(5, 37).toString().replace(/\0+$/, ''), key: { scheme: 'secp256k1', key: p.subarray(38, 71).toString('hex') }, expiresMs: p.readBigUInt64BE(71) };
      const old = mine.get(p[4]);
      if ((old && now < (old.revokedMs || old.expiresMs) + 3n * 86_400_000n) || approval.expiresMs <= now || approval.expiresMs - now > 180n * 86_400_000n) return { rejected: 4 };
      // 授权证明必须由代理密钥对这个账户签出
      const digest = sdk.agentPossessionDigestV1(pins.chainDomain, acct, approval);
      if (!sdk.verifySchemeSignatureV1(approval.key, digest, p.subarray(80))) return { refuse: 'bad_signature' };
      amount = 0n;
      apply = () => state.agents.set(acct, new Map(mine).set(p[4], { ...approval, key: approval.key.key, approvedMs: now, revokedMs: 0n }));
    } else if (i.body.controlKind === 2 && tag === 'AGR1') {
      const a = mine.get(p[4]);
      if (!a || a.revokedMs) return { rejected: 4 };
      amount = 0n;
      apply = () => { a.revokedMs = now; };
    } else if (i.body.controlKind === 3 && p.length === 0) {
      amount = 0n;
      apply = () => { for (const a of mine.values()) a.revokedMs ||= now; };
    } else if (tag === 'GLT4') {
      if (p.subarray(4, 36).toString('hex') !== pins.nativeAsset) return { rejected: 4 };
      const to = '0x' + p.subarray(36, 56).toString('hex');
      amount = BigInt('0x' + p.subarray(56, 72).toString('hex'));
      apply = () => add('native', to, amount);
    } else if (tag === 'HDT3') {
      amount = BigInt('0x' + p.subarray(6, 22).toString('hex'));
      const d = p[5] === 1 ? 'spot' : 'perp';
      apply = () => add(d, acct, amount);
    } else if (tag === 'HDT4') {
      const dest = '0x' + p.subarray(4, 24).toString('hex');
      amount = BigInt('0x' + p.subarray(24, 40).toString('hex'));
      apply = () => add('evm', dest, amount * 1n);
    } else return { rejected: 5 };
    if (bal('native', acct) < amount + i.gas.maximumUnits * 1000n) return { rejected: 4 }; // 与节点一致：REJECT_BUSINESS
    add('native', acct, -amount - 1000n); // one simulated unit
    apply();
    state.revisions.set(acct, rev + 1n);
    state.nonces.set(i.signer, [...used, i.nonce].slice(-32));
    state.height += 1;
    return { ok: true, inspected: i };
  }

  const server = http.createServer(async (req, res) => {
    const send = (status, body) => {
      res.statusCode = status;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(body));
    };
    if (cors) {
      res.setHeader('access-control-allow-origin', '*');
      res.setHeader('access-control-allow-headers', 'content-type');
      if (req.method === 'OPTIONS') return send(204, {});
    }
    if (state.pause) await state.pause;
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    // EVM JSON-RPC（只实现钱包用到的方法）
    if (req.method === 'POST' && p === '/evm') {
      const q = JSON.parse(body.toString());
      const one = (m) => {
        if (m.method === 'eth_call') {
          const tx = m.params[0];
          const t = state.token;
          if (t && tx.to?.toLowerCase() === t.address) {
            const data = tx.data ?? tx.input;
            const word = (v) => BigInt(v).toString(16).padStart(64, '0');
            const result = data.startsWith('0x313ce567') ? word(t.decimals)
              : data.startsWith('0x95d89b41') ? word(32) + word(t.symbol.length) + Buffer.from(t.symbol).toString('hex').padEnd(64, '0')
              : data.startsWith('0x70a08231') ? word(t.balances['0x' + data.slice(-40).toLowerCase()] ?? 0n) : word(1);
            return { jsonrpc: '2.0', id: m.id, result: '0x' + result };
          }
          state.lastCall = tx;
          if (state.facility && tx.value === '0x0') return { jsonrpc: '2.0', id: m.id, error: { code: 3, message: 'execution reverted' } };
          return { jsonrpc: '2.0', id: m.id, result: '0x' };
        }
        if (m.method === 'eth_getCode' && m.params[0].toLowerCase() === state.token?.address) return { jsonrpc: '2.0', id: m.id, result: '0x6000' };
        if (m.method === 'eth_sendRawTransaction' && state.decodeSigned) {
          const tx = state.decodeSigned(m.params[0]);
          state.evmSent.push(m.params[0].toLowerCase());
          return { jsonrpc: '2.0', id: m.id, result: tx.txHash };
        }
        const height = /^0x/.test(m.params?.[0]) ? m.params[0] : '0x' + state.height.toString(16);
        const responses = { eth_getTransactionCount: '0x' + state.evmSent.length.toString(16), eth_estimateGas: '0x10000', eth_getCode: '0x',
          eth_getBlockByNumber: { baseFeePerGas: '0x1', number: height, hash: '0x' + height.slice(2).padStart(64, '0') }, eth_maxPriorityFeePerGas: '0x1' };
        if (Object.hasOwn(responses, m.method)) return { jsonrpc: '2.0', id: m.id, result: responses[m.method] };
        if (m.method === 'eth_chainId') return { jsonrpc: '2.0', id: m.id, result: '0x' + pins.evmChainId.toString(16) };
        if (m.method === 'net_version') return { jsonrpc: '2.0', id: m.id, result: String(pins.evmChainId) };
        if (m.method === 'eth_blockNumber') return { jsonrpc: '2.0', id: m.id, result: '0x' + state.height.toString(16) };
        if (m.method === 'eth_getBalance' && state.failBalance === 'evm') return { jsonrpc: '2.0', id: m.id, error: { code: -32000, message: 'unavailable' } };
        if (m.method === 'eth_getBalance') return { jsonrpc: '2.0', id: m.id, result: '0x' + bal('evm', String(m.params[0]).toLowerCase()).toString(16) };
        return { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'method not found' } };
      };
      return send(200, Array.isArray(q) ? q.map(one) : one(q));
    }
    if (req.method === 'GET' && p === '/dapp.html') {
      res.setHeader('content-type', 'text/html; charset=utf-8');
      return res.end('<!doctype html><title>Hydoria DApp</title><h1>hydoria test dapp</h1>');
    }
    if (req.method === 'GET' && p === '/v3/domains') return send(200, { chain_domain: state.report.chainDomain, protocol_domain: state.report.protocolDomain });
    if (req.method === 'GET' && p === '/v3/state') return send(200, { height: state.height, time_ms: Date.now() });
    let m = p.match(/^\/v3\/state\/(native|spot|perp)\/balance\/([0-9a-f]{40})\/([0-9a-f]{64})$/);
    if (req.method === 'GET' && m && m[1] === state.failBalance) return send(500, { error: 'unavailable' });
    if (req.method === 'GET' && m) return send(200, { height: state.height, amount: m[3] === pins.nativeAsset ? bal(m[1], '0x' + m[2]).toString() : '0' });
    m = p.match(/^\/v3\/state\/(native|spot|perp)\/read\/([0-9a-f]+)$/);
    if (req.method === 'GET' && m) return send(200, { height: state.height, value: m[1] === 'native' ? read(m[2]) : null });
    m = p.match(/^\/v3\/actions\/([0-9a-f]{64})$/);
    if (req.method === 'GET' && m) {
      const a = state.actions.get(m[1]);
      return a ? send(200, { status: a }) : send(404, { error: 'unknown_action' });
    }
    const lane = p.match(/^\/v3\/lanes\/(native|spot|perp)\/actions$/)?.[1];
    if (req.method === 'POST' && lane) {
      const id = sdk.laneActionIdV3(body);
      if (state.actions.has(id)) return send(409, { error: 'duplicate', status: state.actions.get(id) });
      if (state.refuseNext) {
        const code = state.refuseNext;
        state.refuseNext = null;
        return send(code === 'rate_limited' ? 429 : 400, { error: code });
      }
      let r;
      try {
        if (lane === 'native') r = execute(body.toString('hex'));
        else {
          const unsigned = body.subarray(0, -1);
          const i = inspect(unsigned.subarray(30).toString('hex'), 4096);
          const decoded = lane === 'spot' ? sdk.decodeNativeSpotActionV3(unsigned) : sdk.decodePerpLaneFrameV2(unsigned);
          const op = lane === 'spot' ? decoded.ops[0] : decoded;
          const used = state.nonces.get(i.signer) ?? [];
          if (body.at(-1) !== 0 || !authorized(i) || i.account !== decoded.account || i.nonce !== decoded.nonce || used.includes(i.nonce)
              || op.to !== 'native' || op.asset !== pins.nativeAsset || op.amount > bal(lane, i.account)) throw Error('invalid return');
          add(lane, i.account, -op.amount);
          add('native', i.account, op.amount);
          state.nonces.set(i.signer, [...used, i.nonce]);
          state.height++;
          r = { inspected: i };
        }
      } catch (e) {
        state.submissions.push({ id, error: e.message });
        return send(400, { error: e.message.includes('signer') || e.message.includes('proof') ? 'bad_signature' : 'malformed' });
      }
      if (r.refuse) return send(400, { error: r.refuse });
      const status = r.rejected ? { state: 'executed', height: state.height, rejected: r.rejected } : { state: 'executed', height: state.height, applied: '' };
      state.actions.set(id, status);
      state.submissions.push({ id, frame: body.toString('hex'), inspected: r.inspected, status });
      return send(200, { id, status });
    }
    return send(404, { error: 'not_found' });
  });
  await new Promise((r, j) => server.once('error', j).listen(port, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  return {
    url,
    pins,
    state,
    balance: bal,
    config: (over = {}) => ({ name: '模拟 Hydoria', kind: 'local', gateway: url, evmRpc: `${url}/evm`, ...pins, ...over }),
    stop: () => server.close(),
  };
}
