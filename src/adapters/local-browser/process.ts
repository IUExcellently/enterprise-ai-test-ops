import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execute = promisify(execFile);
export const localBrowserEntry = fileURLToPath(new URL('../../../scripts/chrome-devtools-session.py', import.meta.url));

export async function localBrowserPythonVersion(): Promise<string | null> {
  return execute('python3', ['-I', '-S', '-B', '--version'], { timeout: 5000 })
    .then(result => result.stdout.trim()).catch(() => null);
}

export async function localBrowserRequest(argv: readonly string[], timeout: number, signal?: AbortSignal): Promise<unknown> {
  // 固定脚本路径，不走 shell；保留同目录模块，禁用用户站点、字节码与环境注入。
  const result = await execute('python3', ['-E', '-S', '-B', localBrowserEntry, ...argv],
    { timeout, maxBuffer: 2_100_000, signal });
  return JSON.parse(result.stdout) as unknown;
}
