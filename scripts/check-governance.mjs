#!/usr/bin/env node
// @ts-check
// 规范完整性检查入口：只读本地文件，不访问网络，不依赖 AI 模型。
import { fileURLToPath } from 'node:url';

import { runGovernanceChecks } from './lib/governance.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const result = runGovernanceChecks(root);

for (const issue of result.issues) {
  process.stderr.write(`[${issue.check}] ${issue.message}\n`);
}
process.stdout.write(
  `规范完整性检查：已检查 ${result.topicCount} 个必需主题以及 ADR、路线图、OpenSpec 上下文、AGENTS.md，发现 ${result.issues.length} 个问题。\n`,
);
process.exitCode = result.ok ? 0 : 1;
