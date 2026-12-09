#!/usr/bin/env node
// @ts-check
// npm run check:dist：校验入库的 dist/ 与干净重新构建的结果逐字节一致。
// 本检查没有跳过或忽略差异的选项；发现差异时唯一正确的处理是运行 npm run build:dist 并提交结果。
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { buildTo, repoRoot } from './lib/build.mjs';
import { compareTrees, describeProblems, hashTree, parsePorcelain } from './lib/dist-check.mjs';

const strictGit = process.env['CI'] === 'true';
const tmp = mkdtempSync(join(tmpdir(), 'aitestops-dist-'));

try {
  const fresh = join(tmp, 'dist');
  const built = buildTo(fresh);
  if (!built.ok) {
    process.stderr.write(`重新构建失败，无法比较：\n${built.output}\n`);
    process.exitCode = 1;
  } else {
    const committed = hashTree(join(repoRoot, 'dist'));
    const diff = compareTrees(hashTree(fresh), committed);

    // git check-ignore 在有文件被忽略时退出码为 0，没有时为 1
    const files = [...committed.keys()].map((f) => `dist/${f}`);
    const ignoredRun = spawnSync('git', ['check-ignore', '--stdin'], { cwd: repoRoot, input: files.join('\n'), encoding: 'utf8' });
    const ignored = ignoredRun.status === 0 ? ignoredRun.stdout.split('\n').filter(Boolean) : [];

    // 本地开发时，重新构建后、提交前存在未暂存修改是正常的；只在 CI 中要求 dist/ 与提交完全一致
    const gitChanges = strictGit
      ? parsePorcelain(
          spawnSync('git', ['status', '--porcelain', '--untracked-files=all', '--', 'dist'], { cwd: repoRoot, encoding: 'utf8' }).stdout,
        )
      : undefined;

    const problems = describeProblems(diff, ignored, gitChanges);
    for (const p of problems) process.stderr.write(`${p}\n`);
    if (problems.length > 0) {
      process.stderr.write('构建产物一致性检查失败。请运行 npm run build:dist，并把 dist/ 的变化与源码一起提交；不要手工修改 dist/。\n');
      process.exitCode = 1;
    } else {
      process.stdout.write(
        `构建产物一致性检查通过：dist/ 中 ${committed.size} 个文件与重新构建的结果一致${strictGit ? '，且与 Git 提交一致' : ''}。\n`,
      );
    }
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
