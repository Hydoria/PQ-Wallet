import { describe, expect, it } from 'vitest';
import { describeError } from '../../ui/components';

describe('比特币索引服务的错误说明', () => {
  it('限流、超时、服务端故障各有说法', () => {
    expect(describeError(new Error('ESPLORA_HTTP_429: slow down'))).toMatch(/请求过多/);
    expect(describeError(new Error('ESPLORA_TIMEOUT'))).toMatch(/超时/);
    expect(describeError(new Error('ESPLORA_HTTP_503: '))).toMatch(/暂时不可用/);
  });
  it('4xx 不说成“暂时不可用”，保留状态码和索引服务的原话（如广播被拒的原因）', () => {
    const text = describeError(new Error('ESPLORA_HTTP_400: sendrawtransaction RPC error: min relay fee not met'));
    expect(text).not.toMatch(/暂时不可用/);
    expect(text).toMatch(/400/);
    expect(text).toMatch(/min relay fee not met/);
    expect(describeError(new Error('ESPLORA_HTTP_404: Not Found'))).toMatch(/404/);
  });
});
