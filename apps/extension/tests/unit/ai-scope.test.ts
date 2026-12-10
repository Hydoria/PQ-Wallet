import { describe, expect, it } from 'vitest';
import { SCOPE_ABILITIES, SCOPE_SUGGESTIONS, SCOPE_TOOLS, parseScope, scopeKey, scopeNetworkKey } from '../../lib/ai-scope';
import { TOOLS, toolByName } from '../../lib/ai-tools';

const VAULT = '0x' + 'ab'.repeat(20);

describe('AI 对话范围', () => {
  it('严格解析范围，不认识的格式返回 null', () => {
    expect(parseScope({ chain: 'evm', networkId: 'eip155:1', accountIndex: 2 })).toEqual({ chain: 'evm', networkId: 'eip155:1', accountIndex: 2 });
    expect(parseScope({ chain: 'btc', network: 'regtest', accountIndex: 0 })).toEqual({ chain: 'btc', network: 'regtest', accountIndex: 0 });
    expect(parseScope({ chain: 'vault', networkId: 'eip155:31337', vault: VAULT })).toEqual({ chain: 'vault', networkId: 'eip155:31337', vault: VAULT });
    expect(parseScope({ chain: 'hydoria', networkId: 'h1', accountIndex: 1, extra: 'x' })).toEqual({ chain: 'hydoria', networkId: 'h1', accountIndex: 1 });
    for (const bad of [null, 'evm', {}, { chain: 'evm', networkId: 'x' }, { chain: 'evm', networkId: 'x', accountIndex: -1 }, { chain: 'evm', networkId: 'x', accountIndex: 1.5 },
      { chain: 'evm', networkId: 'a|b', accountIndex: 0 }, { chain: 'vault', networkId: 'x', vault: '0x12' }, { chain: 'sol', networkId: 'x', accountIndex: 0 }, { chain: 'btc', accountIndex: 0 }])
      expect(parseScope(bad)).toBeNull();
  });

  it('每个网络的每个账户是不同的范围键；保险箱地址不分大小写', () => {
    const keys = new Set([
      scopeKey({ chain: 'evm', networkId: 'eip155:1', accountIndex: 0 }),
      scopeKey({ chain: 'evm', networkId: 'eip155:1', accountIndex: 1 }),
      scopeKey({ chain: 'evm', networkId: 'eip155:11155111', accountIndex: 0 }),
      scopeKey({ chain: 'hydoria', networkId: 'eip155:1', accountIndex: 0 }),
      scopeKey({ chain: 'btc', network: 'regtest', accountIndex: 0 }),
      scopeKey({ chain: 'vault', networkId: 'eip155:1', vault: VAULT }),
    ]);
    expect(keys.size).toBe(6);
    expect(scopeKey({ chain: 'vault', networkId: 'n', vault: VAULT.toUpperCase().replace('0X', '0x') })).toBe(scopeKey({ chain: 'vault', networkId: 'n', vault: VAULT }));
    expect(scopeNetworkKey({ chain: 'vault', networkId: 'eip155:1', vault: VAULT })).toBe(scopeNetworkKey({ chain: 'evm', networkId: 'eip155:1', accountIndex: 3 }));
  });

  it('各范围只开放适用的工具，且工具都存在', () => {
    for (const [chain, names] of Object.entries(SCOPE_TOOLS)) {
      for (const n of names) expect(toolByName(n), `${chain}:${n}`).toBeTruthy();
      expect(SCOPE_ABILITIES[chain as keyof typeof SCOPE_ABILITIES].length).toBeGreaterThan(0);
      expect(SCOPE_SUGGESTIONS[chain as keyof typeof SCOPE_SUGGESTIONS].length).toBeGreaterThan(0);
    }
    expect(SCOPE_TOOLS.btc).not.toContain('getBalances');
    expect(SCOPE_TOOLS.btc).not.toContain('createTransferIntent');
    expect(SCOPE_TOOLS.evm).not.toContain('getBtcBalance');
    expect(SCOPE_TOOLS.vault).not.toContain('createTransferIntent');
    expect(SCOPE_TOOLS.hydoria).not.toContain('getBalances');
    expect(SCOPE_TOOLS.evm).toContain('draftPage');
    // 所有已定义的工具至少属于一个范围（listAccounts 除外：对话已绑定账户；fetchUrl 除外：由联网总开关决定，不属于某个范围）
    const used = new Set(Object.values(SCOPE_TOOLS).flat());
    expect(TOOLS.map((t) => t.name).filter((n) => !used.has(n))).toEqual(['listAccounts', 'fetchUrl']);
  });
});
