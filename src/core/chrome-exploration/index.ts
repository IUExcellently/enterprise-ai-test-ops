// 生成供人工审核的宿主无关提案，不是宿主可直接执行的启动配置。
import { isDeepStrictEqual } from 'node:util';

export function prepareChromeExplorationConfig(pin: unknown) {
  if (!pin || typeof pin !== 'object' || Array.isArray(pin) ||
      !isDeepStrictEqual(Object.keys(pin).sort(), ['integrity', 'version'])) {
    throw new Error('仅允许提供确切版本及包完整性摘要');
  }
  const { version, integrity } = pin as Record<string, unknown>;
  if (typeof version !== 'string' || !/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(version) ||
      typeof integrity !== 'string' || !/^sha512-[A-Za-z0-9+/]{85}[AQgw]==$/.test(integrity) ||
      Buffer.from(integrity.slice(7), 'base64').toString('base64') !== integrity.slice(7)) {
    throw new Error('要求固定稳定版本及规范 SHA-512 SRI');
  }
  return {
    schemaVersion: 1,
    status: 'proposal-only',
    authorization: 'none',
    artifact: { name: 'chrome-devtools-mcp', version, integrity, verification: 'pending' },
    args: ['--isolated', '--no-usage-statistics', '--no-performance-crux'],
    env: { CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS: '1' },
    privileges: { exploration: 'separate-approval-required', evidence: [], formalExecution: false },
    runtime: { hostDiscovery: 'unverified', networkIsolation: 'unverified', started: false },
  } as const;
}

// 调用者必须从独立可信审核材料取得 pin，而非从待核验提案中取值。
export function verifyChromeExplorationConfig(approvedPin: unknown, candidate: unknown): boolean {
  return isDeepStrictEqual(prepareChromeExplorationConfig(approvedPin), candidate);
}
