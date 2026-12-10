#!/usr/bin/env node
// @ts-check
// CLI 入口：先检查 Node 版本，再加载编译后的主逻辑。
// 版本检查必须放在动态导入之前，避免在旧版本 Node 上因语法或 API 不兼容而报出难以理解的错误。
import { readFileSync } from 'node:fs';

import { isSupportedNodeVersion, MIN_NODE_VERSION } from './node-version.js';

/** @typedef {typeof import('../src/interfaces/cli/main.js')} CliModule */

if (!isSupportedNodeVersion(process.versions.node)) {
  process.stderr.write(
    `错误：当前 Node.js 版本为 ${process.versions.node}，AI TestOps 需要 ${MIN_NODE_VERSION} 或更高版本。\n`,
  );
  process.exit(1);
}

/** @type {unknown} */
const rawPkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const pkg = /** @type {{ name: string, version: string }} */ (rawPkg);

// 通过 URL 字符串动态导入编译产物；类型取自源码，避免类型检查依赖 dist/ 是否已构建
const mainUrl = new URL('../dist/interfaces/cli/main.js', import.meta.url).href;
/** @type {unknown} */
const cliModule = await import(mainUrl);
const { runCli } = /** @type {CliModule} */ (cliModule);

// 长任务（例如 run）在收到 SIGINT/SIGTERM 时通过 AbortSignal 中止：子进程组被终止，已有结果照常写入
const controller = new AbortController();
for (const sig of /** @type {const} */ (['SIGINT', 'SIGTERM'])) process.once(sig, () => controller.abort());
process.exitCode = await runCli(
  process.argv.slice(2),
  pkg,
  {
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
  },
  controller.signal,
);
// 同步命令结束后不再需要信号监听；移除后进程可以正常退出
process.removeAllListeners('SIGINT');
process.removeAllListeners('SIGTERM');
