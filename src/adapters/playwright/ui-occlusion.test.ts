import { describe, expect, it, vi } from 'vitest';
import type { Locator } from '@playwright/test';
import { probeClickReachability } from './ui-occlusion.js';

function fixture() {
  const stub = {
    click: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    count: vi.fn().mockResolvedValue(1),
    isVisible: vi.fn().mockResolvedValue(true),
    isEnabled: vi.fn().mockResolvedValue(true),
    evaluate: vi.fn().mockResolvedValue([30, 30, 100, 50, 400, 700]),
  };
  const locator = stub as unknown as Locator;
  const fail = () => stub.click.mockRejectedValue(Object.assign(new Error('未经信任的页面消息'), { name: 'TimeoutError' }));
  return { stub, locator, fail };
}

describe('无提交交互探测', () => {
  it('只请求试点按，不强制点击', async () => {
    const { locator, stub } = fixture();
    await expect(probeClickReachability(locator)).resolves.toBe('reachable');
    expect(stub.click).toHaveBeenCalledExactlyOnceWith({ trial: true, timeout: 1000 });
  });
  it.each([0, -1, 49, 10001, Infinity, NaN, 99.5])('拒绝无限或不合理的超时 %s', async timeout => {
    const { locator, stub } = fixture();
    await expect(probeClickReachability(locator, timeout)).rejects.toThrow(RangeError);
    expect(stub.click).not.toHaveBeenCalled();
  });
  it.each([[0,'missing'], [2,'ambiguous']] as const)('匹配数 %s 不诊断为遮挡', async (count, status) => {
    const { locator, stub, fail } = fixture(); fail(); stub.count.mockResolvedValue(count);
    await expect(probeClickReachability(locator)).resolves.toBe(status);
  });
  it('隐藏或禁用不是遮挡', async () => {
    const { locator, stub, fail } = fixture(); fail(); stub.isVisible.mockResolvedValueOnce(false);
    await expect(probeClickReachability(locator)).resolves.toBe('hidden');
    stub.isEnabled.mockResolvedValue(false);
    await expect(probeClickReachability(locator)).resolves.toBe('disabled');
  });
  it('不同位置、局部采样或异常均不能确认遮挡', async () => {
    const { locator, stub, fail } = fixture(); fail();
    stub.evaluate.mockResolvedValueOnce([0, 1, 2, 3, 4, 5]);
    await expect(probeClickReachability(locator)).resolves.toBe('inconclusive');
    stub.evaluate.mockResolvedValueOnce(null);
    await expect(probeClickReachability(locator)).resolves.toBe('inconclusive');
    stub.click.mockRejectedValue(new Error('intercepts pointer events；此文本不可信'));
    await expect(probeClickReachability(locator)).resolves.toBe('inconclusive');
  });
});
