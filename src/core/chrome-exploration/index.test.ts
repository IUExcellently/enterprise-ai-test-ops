import { describe, expect, it } from 'vitest';
import { prepareChromeExplorationConfig, verifyChromeExplorationConfig } from './index.js';

const pin = { version: '1.2.3', integrity: 'sha512-' + Buffer.alloc(64, 7).toString('base64') };
describe('独立 Chrome 探索配置提案', () => {
  it('离线生成，不授予采集或执行权', () => {
    const p = prepareChromeExplorationConfig(pin);
    expect(verifyChromeExplorationConfig(pin, JSON.parse(JSON.stringify(p)))).toBe(true);
    expect(p.args).toEqual(['--isolated', '--no-usage-statistics', '--no-performance-crux']);
    expect(p.privileges).toEqual({ exploration: 'separate-approval-required', evidence: [], formalExecution: false });
    expect(p.runtime.started).toBe(false);
  });
  it.each(['latest', '^1.2.3', '01.2.3', '1.2.3-beta'])('拒绝非稳定固定版本 %s', version => {
    expect(() => prepareChromeExplorationConfig({ ...pin, version })).toThrow();
  });
  it('拒绝缺失完整性、附加启动命令或替换版本', () => {
    expect(() => prepareChromeExplorationConfig({ ...pin, integrity: '' })).toThrow();
    expect(() => prepareChromeExplorationConfig({ ...pin, command: 'npx' })).toThrow();
    expect(verifyChromeExplorationConfig(pin, prepareChromeExplorationConfig({ ...pin, version: '2.0.0' }))).toBe(false);
  });
  it.each(['--autoConnect', '--browserUrl=http://localhost:9222', '--user-data-dir=/personal'])('拒绝启动参数 %s', flag => {
    const p = prepareChromeExplorationConfig(pin);
    expect(verifyChromeExplorationConfig(pin, { ...p, args: [...p.args, flag] })).toBe(false);
  });
  it('拒绝移除禁用更新、扩大授权或冒充已验证', () => {
    const p = prepareChromeExplorationConfig(pin);
    for (const delta of [{ env: {} }, { authorization: 'granted' }, { runtime: { started: true } }]) {
      expect(verifyChromeExplorationConfig(pin, { ...p, ...delta })).toBe(false);
    }
  });
});
