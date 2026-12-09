#!/usr/bin/env node
// @ts-check
// npm run build:dist：重新生成入库的 dist/。dist/ 只能由本命令生成，禁止人工修改。
import { join } from 'node:path';

import { buildTo, repoRoot } from './lib/build.mjs';

const result = buildTo(join(repoRoot, 'dist'));
if (result.output) process.stdout.write(result.output);
if (result.ok) {
  process.stdout.write('dist/ 已重新生成。请将 dist/ 的变化与源码一起提交。\n');
} else {
  process.stderr.write('构建失败。\n');
  process.exitCode = 1;
}
