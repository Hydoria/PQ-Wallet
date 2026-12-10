import { describe, expect, it } from 'vitest';
import { TOOLS, toolByName } from '../../lib/ai-tools';
import { fillTemplate, validatePage } from '../../lib/page-dsl';
import { validate } from '../../lib/validate';
import { narrativeAllowed } from '../../background/ai';

const transfer = toolByName('createTransferIntent')!;

describe('工具 Schema', () => {
  it('所有工具都有对象参数 Schema', () => {
    for (const t of TOOLS) expect(t.parameters.type).toBe('object');
  });
  it('严格拒绝多余字段、错误金额与地址', () => {
    const ok = { accountIndex: 0, to: '0x1111111111111111111111111111111111111111', amount: '0.1', asset: 'native' };
    expect(validate(transfer.parameters, ok)).toBeNull();
    expect(validate(transfer.parameters, { ...ok, extra: 1 })).not.toBeNull();
    expect(validate(transfer.parameters, { ...ok, amount: '1e18' })).not.toBeNull();
    expect(validate(transfer.parameters, { ...ok, amount: 0.1 })).not.toBeNull();
    expect(validate(transfer.parameters, { ...ok, to: '0x123' })).not.toBeNull();
    expect(validate(transfer.parameters, { ...ok, to: 'recipient:小王' })).toBeNull();
  });
});

const page = {
  schemaVersion: '0.1',
  title: '余额面板',
  layout: [
    { type: 'heading', text: '我的资产' },
    { type: 'stat', label: '余额', source: 'bal', field: 'nativeBalance' },
    { type: 'table', source: 'bal', columns: [{ key: 'symbol', label: '代币' }] },
    { type: 'form', id: 'f1', fields: [{ name: 'to', label: '收款', kind: 'address' }, { name: 'amt', label: '金额', kind: 'amount' }], submitLabel: '转账', action: 'send' },
  ],
  dataSources: [{ id: 'bal', tool: 'getBalances', params: { accountIndex: 0 } }],
  actions: [{ id: 'send', tool: 'createTransferIntent', template: { to: { field: 'to' }, amount: { field: 'amt' }, asset: 'native' } }],
};

describe('页面 DSL', () => {
  it('合法页面通过', () => {
    expect(validatePage(page)).toMatchObject({ ok: true });
  });
  it('拒绝脚本、未知组件、未知引用与危险动作', () => {
    expect(validatePage({ ...page, layout: [{ type: 'html', html: '<script>' }] }).ok).toBe(false);
    expect(validatePage({ ...page, layout: [{ type: 'stat', label: 'x', source: 'nope', field: 'nativeBalance' }] }).ok).toBe(false);
    expect(validatePage({ ...page, actions: [{ id: 'send', tool: 'signMessage', template: {} }] }).ok).toBe(false);
    expect(validatePage({ ...page, actions: [{ id: 'send', tool: 'createTransferIntent', template: { to: { field: 'missing' } } }] }).ok).toBe(false);
    expect(validatePage({ ...page, onload: 'x' }).ok).toBe(false);
  });
  it('模板填充后仍需通过工具 Schema', () => {
    const args = fillTemplate(page.actions[0]!.template as any, { to: ' 0x1111111111111111111111111111111111111111 ', amt: '0.5' });
    expect(validate(transfer.parameters, { accountIndex: 0, ...args })).toBeNull();
    const bad = fillTemplate(page.actions[0]!.template as any, { to: 'x', amt: '0.5' });
    expect(validate(transfer.parameters, { accountIndex: 0, ...bad })).not.toBeNull();
  });
});

describe('页面校验错误可读', () => {
  it('按 type 指出具体变体的错误，便于模型改正', () => {
    const base = { schemaVersion: '0.1', title: 't', dataSources: [{ id: 'b', tool: 'getBalances' }] };
    const r1 = validatePage({ ...base, layout: [{ type: 'stat', label: '余额', source: 'b' }] });
    expect(r1.ok).toBe(false);
    expect(!r1.ok && r1.error).toContain('$.layout[0].field: required');
    const r2 = validatePage({ ...base, layout: [{ type: 'input', label: 'x' }] });
    expect(!r2.ok && r2.error).toContain('unknown type "input"');
  });
  it('系统提示里的示例页面本身合法', async () => {
    const src = (await import('node:fs')).readFileSync(new URL('../../background/ai.ts', import.meta.url), 'utf8');
    const m = src.match(/示例：(\{.*\})\n/);
    expect(m).toBeTruthy();
    expect(validatePage(JSON.parse(m![1]!)).ok).toBe(true);
  });
});

describe('交易后总结的 AI 叙述', () => {
  const r: any = {
    status: 'included', feeWei: '21000000000000', nativeSymbol: 'ETH',
    balanceChanges: [{ symbol: 'ETH', decimals: 18, before: '2000000000000000000', after: '1499979000000000000', delta: '-500021000000000000' }],
    allowanceChanges: [],
  };
  it('只允许出现计算结果中的数字', () => {
    expect(narrativeAllowed('支付 0.000021 ETH 手续费，余额从 2 变为 1.499979。', r)).toBe(true);
    expect(narrativeAllowed('你节省了 3.5 ETH', r)).toBe(false);
  });
});
