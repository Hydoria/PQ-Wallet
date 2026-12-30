import { afterEach, expect, it, vi } from 'vitest';
import { gatewayAccess } from '../../lib/gateway-access';

afterEach(() => vi.unstubAllGlobals());

function setup(granted: boolean) {
  const contains = vi.fn().mockResolvedValue(granted);
  const fetch = vi.fn();
  vi.stubGlobal('chrome', { permissions: { contains } });
  vi.stubGlobal('fetch', fetch);
  return { contains, fetch };
}

it.each(['127.0.0.1', 'localhost'])('已授权的 %s 连接失败时只提供重试，保留端口', async host => {
  const { contains, fetch } = setup(true);
  const origin = 'http://' + host + ':29703';
  expect(await gatewayAccess(origin)).toMatchObject({ origin, address: origin, needsGrant: false });
  expect(contains).toHaveBeenCalledWith({ origins: [origin + '/*'] });
  expect(fetch).not.toHaveBeenCalled();
});

it('尚未授权且网关未启动时不误报缺权限', async () => {
  const { contains, fetch } = setup(false);
  fetch.mockRejectedValue(new TypeError('Failed to fetch'));
  expect((await gatewayAccess('http://localhost:29703')).needsGrant).toBe(false);
  expect(contains.mock.invocationCallOrder[0]).toBeLessThan(fetch.mock.invocationCallOrder[0]!);
});

it('服务可达但缺权限时只申请对应 origin，保留端口和用于提示的路径', async () => {
  const { contains, fetch } = setup(false);
  fetch.mockResolvedValue({ type: 'opaque' });
  const address = 'https://example.org:8443/rpc';
  const result = await gatewayAccess(address);
  expect(result).toEqual({ origin: 'https://example.org:8443', address, origins: ['https://example.org:8443/*'], needsGrant: true });
  expect(contains).toHaveBeenCalledWith({ origins: result.origins });
  expect(fetch).toHaveBeenCalledWith(address, expect.objectContaining({ method: 'HEAD', credentials: 'omit', mode: 'no-cors' }));
});
