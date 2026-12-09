#!/usr/bin/env node
// @ts-check
// 第三方依赖许可证检查入口。只检查随产品分发的依赖（--omit=dev），不联网。
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { evaluateLicenses, flattenNpmTree } from './lib/licenses.mjs';

/**
 * 读取当前仓库的生产依赖树。
 * npm ls 在依赖树有问题时会以非零码退出，但仍输出 JSON，这里保留其输出继续判断。
 * @param {string} cwd
 */
export function readProductionTree(cwd) {
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  try {
    const out = execFileSync(npm, ['ls', '--all', '--omit=dev', '--long', '--json'], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: process.platform === 'win32',
      maxBuffer: 64 * 1024 * 1024,
    });
    return /** @type {unknown} */ (JSON.parse(out));
  } catch (error) {
    const e = /** @type {{ stdout?: string }} */ (error);
    if (e.stdout) return /** @type {unknown} */ (JSON.parse(e.stdout));
    throw error;
  }
}

function main() {
  const root = fileURLToPath(new URL('..', import.meta.url));
  /** @type {unknown} */
  const rawPolicy = JSON.parse(readFileSync(new URL('../license-policy.json', import.meta.url), 'utf8'));
  const policy = /** @type {import('./lib/licenses.mjs').LicensePolicy} */ (rawPolicy);
  const packages = flattenNpmTree(readProductionTree(root));
  const result = evaluateLicenses(packages, policy);

  for (const f of result.findings.filter((x) => x.verdict === 'exception')) {
    process.stdout.write(`[例外] ${f.pkg.name}@${f.pkg.version}：${f.detail}\n`);
  }
  for (const f of result.failures) {
    process.stderr.write(
      `[失败] ${f.pkg.name}@${f.pkg.version}：${f.detail}\n       引入路径：${f.pkg.via.join(' > ')}\n`,
    );
  }
  process.stdout.write(
    `许可证检查：共 ${result.findings.length} 个生产依赖，${result.failures.length} 个不通过。\n`,
  );
  process.exitCode = result.ok ? 0 : 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
