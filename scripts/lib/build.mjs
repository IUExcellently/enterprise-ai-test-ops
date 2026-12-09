// @ts-check
// 构建 dist/ 的共用逻辑：npm run build:dist 与构建产物一致性检查都调用这里，保证两者构建方式完全相同。
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

/**
 * 用项目锁定版本的 tsc 构建到指定目录。构建前先清空输出目录，防止遗留文件混入产物。
 * 通过 require.resolve 定位 tsc，避免误用开发者全局安装的 TypeScript。
 * @param {string} outDir 绝对路径
 * @returns {{ ok: boolean, output: string }}
 */
export function buildTo(outDir) {
  rmSync(outDir, { recursive: true, force: true });
  const require = createRequire(import.meta.url);
  const tsc = require.resolve('typescript/bin/tsc');
  const r = spawnSync(process.execPath, [tsc, '-p', 'tsconfig.build.json', '--outDir', outDir], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
  return { ok: r.status === 0, output: `${r.stdout}${r.stderr}` };
}
