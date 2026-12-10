// Playwright 执行器（design D3、D9）：从用户项目解析 Playwright、生成包装配置、在独立进程组中执行并在超时或取消时终止整个进程组。
// 本模块不判断结果，只负责把 Reporter 事件文件交给核心层。
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export class PlaywrightMissingError extends Error {}

export interface PlaywrightInstall {
  readonly cli: string;
  readonly version: string;
}

/** 从 Playwright 配置所在项目解析 @playwright/test。AI TestOps 不自带 Playwright（design D13）。 */
export function resolvePlaywright(configFile: string): PlaywrightInstall {
  const require = createRequire(configFile);
  try {
    const cli = require.resolve('@playwright/test/cli');
    const pkg = JSON.parse(readFileSync(require.resolve('@playwright/test/package.json'), 'utf8')) as { version?: unknown };
    return { cli, version: typeof pkg.version === 'string' ? pkg.version : 'unknown' };
  } catch {
    throw new PlaywrightMissingError(
      '在 Playwright 配置所在的项目中找不到 @playwright/test。请在该项目中运行：npm install --save-dev @playwright/test，然后运行 npx playwright install chromium',
    );
  }
}

const here = dirname(fileURLToPath(import.meta.url));
/**
 * Reporter 的位置：安装后与本文件同目录的 reporter.js。
 * 从源码运行（单元测试）时没有 .js，改用 reporter.ts，由 Playwright 自带的 TypeScript 加载器处理。
 */
export const REPORTER_PATH = existsSync(join(here, 'reporter.js')) ? join(here, 'reporter.js') : join(here, 'reporter.ts');

/**
 * 生成包装配置：导入用户配置，只覆盖 Reporter、输出目录、重试次数和证据采集设置，相对路径改为基于用户配置目录的绝对路径。
 * 用户项目中的文件不被修改（零侵入）。
 */
export function writeWrapperConfig(workDir: string, userConfig: string, options: { outputDir: string; retries: number; reporter?: string; approvedWebEvidenceOnly?: boolean }): string {
  const file = join(workDir, 'playwright.config.mjs');
  const j = JSON.stringify;
  const source = `// 由 AI TestOps 生成的包装配置，运行结束后删除。只覆盖 Reporter、输出目录、重试次数与证据采集设置。
import { isAbsolute, resolve } from 'node:path';
import * as mod from ${j(pathToFileURL(userConfig).href)};
const user = mod.default ?? {};
const dir = ${j(dirname(userConfig))};
const abs = (p) => (typeof p === 'string' ? (isAbsolute(p) ? p : resolve(dir, p)) : p);
const force = (use) => ({ ...(use ?? {}), ...${j(options.approvedWebEvidenceOnly ? {screenshot:'off',trace:'off',video:'off'} : {screenshot:'on',trace:'retain-on-failure'})} });
const project = (p) => {
  const { outputDir: _o, ...rest } = p;
  return { ...rest, ...(p.testDir ? { testDir: abs(p.testDir) } : {}), retries: ${j(options.retries)}, use: force(p.use) };
};
const servers = (w) => (Array.isArray(w) ? w.map(server) : server(w));
const server = (w) => (w && typeof w === 'object' ? { ...w, cwd: abs(w.cwd ?? dir) } : w);
export default {
  ...user,
  testDir: abs(user.testDir ?? '.'),
  ...(user.globalSetup ? { globalSetup: Array.isArray(user.globalSetup) ? user.globalSetup.map(abs) : abs(user.globalSetup) } : {}),
  ...(user.globalTeardown ? { globalTeardown: Array.isArray(user.globalTeardown) ? user.globalTeardown.map(abs) : abs(user.globalTeardown) } : {}),
  ...(user.webServer ? { webServer: servers(user.webServer) } : {}),
  reporter: [[${j(options.reporter ?? REPORTER_PATH)}]],
  outputDir: ${j(options.outputDir)},
  retries: ${j(options.retries)},
  use: force(user.use),
  ...(Array.isArray(user.projects) ? { projects: user.projects.map(project) } : {}),
};
`;
  writeFileSync(file, source, { mode: 0o600 });
  return file;
}

export interface ExecutionOutcome {
  readonly code: number | null;
  readonly signal: string | null;
  readonly timedOut: boolean;
  readonly cancelled: boolean;
  /** 子进程的标准输出与标准错误（截断），只用于诊断。 */
  readonly output: string;
}

const MAX_OUTPUT = 256 * 1024;
const KILL_GRACE_MS = 5000;

/**
 * 在独立进程组中运行 Playwright。超时或 signal 取消时先 SIGTERM 整个进程组，宽限期后 SIGKILL。
 */
export function executePlaywright(options: {
  cli: string;
  cwd: string;
  args: readonly string[];
  env: NodeJS.ProcessEnv;
  timeoutMs: number;
  signal?: AbortSignal;
}): Promise<ExecutionOutcome> {
  return new Promise((resolve) => {
    const isWindows = process.platform === 'win32';
    const child = spawn(process.execPath, [options.cli, ...options.args], {
      cwd: options.cwd,
      env: options.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      // POSIX 上独立进程组，便于连同浏览器等孙进程一起终止
      detached: !isWindows,
    });
    let output = '';
    const collect = (d: Buffer) => {
      if (output.length < MAX_OUTPUT) output += d.toString('utf8').slice(0, MAX_OUTPUT - output.length);
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    let timedOut = false;
    let cancelled = false;
    let killTimer: NodeJS.Timeout | undefined;
    const killTree = (sig: NodeJS.Signals) => {
      if (child.pid === undefined) return;
      try {
        // Windows 没有进程组信号：taskkill /T 终止整棵进程树（未在 Windows 上验证）
        if (isWindows) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
        else process.kill(-child.pid, sig);
      } catch {
        // 进程组已经退出
      }
    };
    const stop = () => {
      killTree('SIGTERM');
      killTimer = setTimeout(() => killTree('SIGKILL'), KILL_GRACE_MS);
    };
    const timer = setTimeout(() => {
      timedOut = true;
      stop();
    }, options.timeoutMs);
    const onAbort = () => {
      cancelled = true;
      stop();
    };
    options.signal?.addEventListener('abort', onAbort, { once: true });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (killTimer) clearTimeout(killTimer);
      // 主进程已退出，但浏览器等孙进程可能仍在进程组中，统一清理（Windows 上主进程退出后无法再按树终止）
      if (!isWindows) killTree('SIGKILL');
      options.signal?.removeEventListener('abort', onAbort);
      resolve({ code, signal, timedOut, cancelled, output });
    });
  });
}
