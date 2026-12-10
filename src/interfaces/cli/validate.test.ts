import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VALID_DIR } from '../../core/assets/__fixtures__/helpers.js';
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

let tmp: string;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'aitestops-cli-'));
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
  vi.unstubAllGlobals();
});

describe('testops validate', () => {
  it('合法目录：--json 输出 ok 为 true 的 JSON，退出码 0', () => {
    const r = run(['validate', VALID_DIR, '--json']);
    expect(r.code).toBe(ExitCode.Success);
    expect(r.stderr).toBe('');
    const report = JSON.parse(r.stdout) as Record<string, unknown>;
    expect(Object.keys(report)).toEqual(['reportVersion', 'tool', 'target', 'ok', 'summary', 'references', 'issues']);
    expect(report).toMatchObject({
      reportVersion: 1,
      tool: { name: 'ai-testops', version: '1.2.3' },
      target: { path: VALID_DIR, mode: 'collection' },
      ok: true,
      summary: { files: 15, documents: 15, validDocuments: 15, errors: 0, warnings: 0, infos: 2 },
      references: { checked: true, total: 22, resolved: 22, unresolved: 0, notChecked: 0, external: 2 },
    });
  });

  it('存在错误：逐行列出问题和汇总，退出码 1', () => {
    const dir = join(tmp, 'assets');
    cpSync(VALID_DIR, dir, { recursive: true });
    const tc = join(dir, 'test-cases', 'tc-login-002.yaml');
    writeFileSync(tc, readFileSync(tc, 'utf8').replace('id: ac-login-002', 'id: ac-login-404'));
    const r = run(['validate', dir]);
    expect(r.code).toBe(ExitCode.Failure);
    const lines = r.stdout.trimEnd().split('\n');
    expect(lines).toContain('错误  test-cases/tc-login-002.yaml /covers/0  [reference-dangling] 引用的 AcceptanceCriterion ac-login-404 在校验范围内不存在');
    expect(lines.at(-1)).toMatch(/^校验结果：不通过。模式：目录；文件 15 个.*错误 1，/);
  });

  it('单文件模式在汇总中声明引用未检查', () => {
    const r = run(['validate', join(VALID_DIR, 'test-cases', 'tc-login-001.yaml')]);
    expect(r.code).toBe(ExitCode.Success);
    expect(r.stdout).toContain('单文件模式未检查引用（1 个）');
  });

  it('路径不存在：标准错误提示，退出码 2', () => {
    const r = run(['validate', './no-such-dir']);
    expect(r.code).toBe(ExitCode.Usage);
    expect(r.stdout).toBe('');
    expect(r.stderr).toContain('路径不存在');
  });

  it('缺少路径、多余参数、未知选项、不支持的扩展名：退出码 2', () => {
    writeFileSync(join(tmp, 'a.txt'), 'x');
    for (const argv of [['validate'], ['validate', 'a', 'b'], ['validate', VALID_DIR, '--fix'], ['validate', join(tmp, 'a.txt')]]) {
      const r = run(argv);
      expect(r.code, argv.join(' ')).toBe(ExitCode.Usage);
      expect(r.stdout, argv.join(' ')).toBe('');
      expect(r.stderr, argv.join(' ')).toContain('用法：testops validate <path> [--json]');
    }
    expect(run(['validate']).stderr).toContain('缺少要校验的路径');
  });

  it('--json 模式下用法错误仍写标准错误', () => {
    const r = run(['validate', '--json']);
    expect(r.code).toBe(ExitCode.Usage);
    expect(r.stdout).toBe('');
  });

  it('输出可重复：连续两次完全相同', () => {
    expect(run(['validate', VALID_DIR, '--json']).stdout).toBe(run(['validate', VALID_DIR, '--json']).stdout);
  });

  it('validate --help 输出说明，全局帮助列出 validate', () => {
    const r = run(['validate', '--help']);
    expect(r.code).toBe(ExitCode.Success);
    expect(r.stdout).toContain('退出码');
    expect(run(['--help']).stdout).toContain('validate <path> [--json]');
  });

  it('命令参数中的控制字符在错误输出中被转义（所有平台）', () => {
    const r = run(['validate', VALID_DIR, 'bad\u001b[31m']);
    expect(r.code).toBe(ExitCode.Usage);
    expect(r.stderr).not.toContain('\u001b');
    expect(r.stderr).toContain('bad\\u001b[31m');
  });

  // Windows 文件名不能包含 ESC；保留支持这种文件名的平台上的实际文件扫描测试。
  it.skipIf(process.platform === 'win32')('文件名中的控制字符在校验报告中被转义', () => {
    const dir = join(tmp, 'ctl');
    cpSync(join(VALID_DIR, 'test-cases'), dir, { recursive: true });
    writeFileSync(join(dir, 'bad\u001b[31m.yaml'), 'a: [\n');
    const r = run(['validate', dir]);
    expect(r.stdout).not.toContain('\u001b');
    expect(r.stdout).toContain('bad\\u001b[31m.yaml');
  });

  it('外部地址不会被访问：校验过程中没有任何网络调用', () => {
    const fetchSpy = vi.fn(() => {
      throw new Error('不应访问网络');
    });
    vi.stubGlobal('fetch', fetchSpy);
    const r = run(['validate', VALID_DIR, '--json']);
    expect(r.code).toBe(ExitCode.Success);
    expect(fetchSpy).not.toHaveBeenCalled();
    const report = JSON.parse(r.stdout) as { references: { external: number } };
    expect(report.references.external).toBe(2);
  });

  it('校验相关源码不引入任何网络模块', () => {
    const src = fileURLToPath(new URL('../..', import.meta.url));
    const dirs = ['core/assets', 'adapters/fs-asset-source', 'interfaces/cli'].map((d) => join(src, d));
    const files: string[] = [];
    const walk = (d: string) => {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (statSync(p).isDirectory()) walk(p);
        else if (p.endsWith('.ts') && !p.endsWith('.test.ts')) files.push(p);
      }
    };
    dirs.forEach(walk);
    for (const f of files) {
      const text = readFileSync(f, 'utf8');
      expect(text, relative(src, f)).not.toMatch(/from ['"](node:)?(http|https|http2|net|tls|dns|dgram|child_process)['"]|\bfetch\(/);
    }
  });
});
