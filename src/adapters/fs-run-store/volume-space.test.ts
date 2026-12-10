import { existsSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { availableBytes, checkRunSpace } from './volume-space.js';

const minimum = 1536n * 1024n * 1024n;
it('逐卷检查：恰好足够可启动，任一卷不足都拒绝', () => {
  expect(checkRunSpace('temp', 'runs', () => minimum)).toBeUndefined();
  for (const [bad, label] of [['temp','临时'], ['runs','运行']]) {
    expect(checkRunSpace('temp', 'runs', p => p === bad ? minimum - 1n : minimum)).toContain(label+'目录所在卷可用空间不足');
  }
});
it('统计抛错或无效均拒绝，不泄露原始路径', () => {
  expect(checkRunSpace('temp','runs', () => { throw Error('/secret'); })).toBe('临时目录所在卷可用空间无法核实，已拒绝启动。');
  expect(checkRunSpace('temp','runs', () => -1n)).toContain('无法核实');
});
it('不存在的后代按祖先卷取值，不创建目录，拒绝悬空链接', () => {
  const root = mkdtempSync(join(tmpdir(), 'testops-volume-'));
  try {
    const absent = join(root, 'absent');
    expect(availableBytes(join(absent,'runs'))).toBeGreaterThanOrEqual(0n);
    expect(existsSync(absent)).toBe(false);
    if (process.platform !== 'win32') {
      symlinkSync(absent, join(root, 'broken'));
      expect(() => availableBytes(join(root, 'broken', 'runs'))).toThrow();
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
});
