import { describe, expect, it } from 'vitest';

import { ExitCode } from '../../shared/exit-codes.js';
import { runCli } from './main.js';

const ctx = { name: 'ai-testops', version: '1.2.3' };

function run(argv: string[]) {
  let stdout = '';
  let stderr = '';
  const code = runCli(argv, ctx, {
    stdout: (t) => {
      stdout += t;
    },
    stderr: (t) => {
      stderr += t;
    },
  });
  return { code, stdout, stderr };
}

describe('runCli', () => {
  it('--version 只输出版本号并以 0 退出', () => {
    const r = run(['--version']);
    expect(r.code).toBe(ExitCode.Success);
    expect(r.stdout).toBe('1.2.3\n');
    expect(r.stderr).toBe('');
  });

  it('-v 与 --version 等价', () => {
    expect(run(['-v']).stdout).toBe('1.2.3\n');
  });

  it('--help 输出用法并以 0 退出', () => {
    const r = run(['--help']);
    expect(r.code).toBe(ExitCode.Success);
    expect(r.stdout).toContain('用法');
    expect(r.stdout).toContain('--version');
  });

  it('无参数时输出帮助', () => {
    const r = run([]);
    expect(r.code).toBe(ExitCode.Success);
    expect(r.stdout).toContain('用法');
  });

  it('未知命令输出到 stderr 并以 2 退出', () => {
    const r = run(['foo']);
    expect(r.code).toBe(ExitCode.Usage);
    expect(r.stdout).toBe('');
    expect(r.stderr).toContain("'foo' 不是已知命令");
    expect(r.stderr).toContain('testops --help');
  });

  it('未知参数以 2 退出', () => {
    const r = run(['--bogus']);
    expect(r.code).toBe(ExitCode.Usage);
    expect(r.stderr).toContain('--bogus');
  });
});
