#!/usr/bin/env node
// @ts-check
// npm run check:package：检查包清单不会在安装时触发构建，且所有入口都指向实际发布的文件。
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { repoRoot } from './lib/build.mjs';
import { checkPackageDocs } from './check-package-docs.mjs';
import { checkPackageManifest } from './lib/package-check.mjs';

const isWindows = process.platform === 'win32';

/** @type {unknown} */
const rawManifest = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));
const manifest = /** @type {Record<string, unknown>} */ (rawManifest);

// 以 npm 实际计算出的发布清单为准，而不是自己解析 files 中的 glob
/** @type {unknown} */
const rawPack = JSON.parse(
  execFileSync(isWindows ? 'npm.cmd' : 'npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: isWindows,
  }),
);
const packedFiles = /** @type {{ files: { path: string }[] }[]} */ (rawPack)[0]?.files.map((f) => f.path) ?? [];

const problems = checkPackageManifest({ manifest, packedFiles, exists: (p) => existsSync(join(repoRoot, p)) });
problems.push(...checkPackageDocs(packedFiles, (p) => readFileSync(join(repoRoot, p), 'utf8')).map((p) => '包内文档引用不可用：' + p));
for (const p of problems) process.stderr.write(`${p}\n`);
if (problems.length > 0) {
  process.stderr.write(`安装清单检查失败：${problems.length} 个问题。\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(`安装清单检查通过：无安装时构建配置，发布清单 ${packedFiles.length} 个文件，入口均已发布。\n`);
}
