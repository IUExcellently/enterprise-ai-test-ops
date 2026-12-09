#!/usr/bin/env node
// @ts-check
// 统一验证入口：npm run verify。各步骤复用 package.json 中的脚本，保证单独运行与统一运行的行为一致。
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { runVerifySteps } from './lib/verify-steps.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const isWindows = process.platform === 'win32';

const { ok } = runVerifySteps(
  (step) =>
    spawnSync(isWindows ? 'npm.cmd' : 'npm', ['run', '--silent', step.name], {
      cwd: root,
      stdio: 'inherit',
      // Windows 上 .cmd 必须经由 shell 启动
      shell: isWindows,
    }).status,
  (line) => process.stdout.write(`${line}\n`),
);

process.exitCode = ok ? 0 : 1;
