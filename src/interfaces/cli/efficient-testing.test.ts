import { mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';
import { runCli } from './main.js';

const roots: string[] = [];
function fixture() {
  const root = mkdtempSync(join(realpathSync.native(tmpdir()), 'efficient-testing-'));
  roots.push(root);
  return {
    root,
    write(name: string, value: string) { const file = join(root, name); writeFileSync(file, value); return file; },
    json(name: string, value: unknown) { return this.write(name, JSON.stringify(value)); },
  };
}
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

async function cli(...args: string[]) {
  let out = '', error = '';
  const code = await runCli(['efficient-test', ...args], { name: 'testops', version: 'test' }, {
    stdout: text => { out += text; }, stderr: text => { error += text; },
  });
  return { code, out, error };
}

describe('高效测试规划入口', () => {
  it('有源码优先离线索引；目标只是可选路由，不能授予访问', async () => {
    const f = fixture();
    const plan = f.json('route.json', { source: true, target: true, prd: true, reviewedAsset: true });
    expect(JSON.parse((await cli('route', plan)).out)).toMatchObject({
      primary: 'source-driven', optionalStages: ['runtime-structure'],
      independentExpectationSources: ['PRD'], canExecute: false, canAccessTarget: false,
    });
    f.json('route.json', { reviewedAsset: true, unchangedBinding: true });
    expect(JSON.parse((await cli('route', plan)).out) as unknown).toMatchObject({ primary: 'deterministic-regression' });
    f.json('route.json', { target: true });
    expect(JSON.parse((await cli('route', plan)).out)).toMatchObject({
      primary: 'runtime-structure', optionalStages: ['independent-expectation-required'], canAccessTarget: false,
    });
    f.json('route.json', { authorized: true });
    expect((await cli('route', plan)).code).toBe(1);
  });

  it('只重新解析变化的内容并沿依赖传播影响；删去的源码仍保留回归提示', async () => {
    const f = fixture();
    f.write('a.ts', "import { save } from './b.js'; save();");
    f.write('b.ts', 'export function save() {}');
    f.write('c.ts', 'const unrelated = 1;');
    const args = ['source', '--project', f.root];
    const fresh = await cli(...args, 'c.ts', 'b.ts', 'a.ts');
    expect(fresh.error).toBe('');
    const prior = f.write('prior.json', fresh.out);
    f.write('b.ts', 'export function save() { return 42; }');
    const next: unknown = JSON.parse((await cli(...args, '--prior', prior, 'a.ts', 'b.ts', 'c.ts')).out);
    expect(next).toMatchObject({
      cache: { reused: 2, indexed: 1 },
      impact: { changed: ['b.ts'], affected: ['a.ts', 'b.ts'], maySkipRegression: false },
      canExecute: false,
    });
    const deleted: unknown = JSON.parse((await cli(...args, '--prior', prior, 'a.ts', 'c.ts')).out);
    expect(deleted).toMatchObject({ impact: { affected: ['a.ts', 'b.ts'] } });
    f.write('prior.json', fresh.out.replace('save', 'evil'));
    expect((await cli(...args, '--prior', prior, 'a.ts')).code).toBe(1);
  });

  it('拒绝路径穿越和符号链接；不打印真实路径', async () => {
    const f = fixture();
    const args = ['source', '--project', f.root];
    expect((await cli(...args, '../private.ts')).code).toBe(1);
    if (process.platform === 'win32') return;
    symlinkSync(f.write('real.ts', 'const name = "sensitive";'), join(f.root, 'link.ts'));
    const result = await cli(...args, 'link.ts');
    expect(result.code).toBe(1);
    expect(result.error).not.toContain(f.root);
    expect(result.out).toBe('');
  });

  it('只接收最小运行时投影；编译独立预期时不授予运行或采证', async () => {
    const f = fixture();
    const projection = { version: 1, controls: [{ node: 1, tag: 'button', role: 'button',
      visible: true, enabled: true, listeners: ['mouseover'] }], resources: ['Script'], sourceMapCount: 0 };
    const runtime = await cli('runtime', f.json('projection.json', projection));
    expect(JSON.parse(runtime.out)).toMatchObject({ formalReady: false,
      controls: [{ direct: ['hover'], events: ['click', 'hover'] }], expectations: [] });
    expect((await cli('runtime', f.json('invalid.json', { ...projection, rawUrl: 'private' }))).code).toBe(1);
    const batch = { catalog: { id: 'demo', tabs: ['A', 'B'], field: 'mode', options: ['X', 'Y'] },
      steps: [{ kind: 'tab', from: 'A', to: 'B' }], expectations: [{ source: 'PRD', ref: 'AC1', expected: 'B' }] };
    const result = JSON.parse((await cli('compile', f.json('batch.json', batch))).out) as { script: unknown };
    expect(result).toMatchObject({ executionAuthorized: false, evidenceAuthorized: false, formalReady: false });
    expect(result.script).toContain('runSemanticBatch');
    batch.expectations[0]!.expected = 'A';
    expect((await cli('compile', f.json('batch.json', batch))).code).toBe(1);
  });
});

it('清单跨分片传播变更，复用未变化的文件，别名变化不继承旧图', async () => {
  const f = fixture();
  const files = Array.from({ length: 53 }, (_, i) => 'part' + String(i).padStart(2, '0') + '.ts');
  for (const [i, file] of files.entries()) {
    f.write(file, i === files.length - 1 ? 'export const leaf = 1;' : "import './" + files[i + 1] + "';");
  }
  const manifest = f.json('manifest.json', { version: 1, files });
  const args = ['source-manifest', manifest, '--project', f.root];
  const initial = await cli(...args);
  expect(initial.error).toBe('');
  expect(JSON.parse(initial.out) as unknown).toMatchObject({
    graph: { formalReady: false }, cache: { reused: 0, indexed: 53, batches: 3 },
  });
  const prior = f.write('snapshot.json', initial.out);
  f.write(files[52]!, 'export const leaf = 2;');
  const warm = await cli(...args, '--prior', prior);
  expect(warm.error).toBe('');
  expect(JSON.parse(warm.out) as unknown).toMatchObject({
    cache: { reused: 52, indexed: 1, batches: 1 },
    impact: { changed: ['part52.ts'], affected: files, maySkipRegression: false },
  });
  f.json('manifest.json', { version: 1, files, aliases: { '@': 'src' } });
  expect((await cli(...args, '--prior', prior)).code).toBe(1);
  f.json('manifest.json', { version: 1, files: [...files, '../other.ts'] });
  expect((await cli(...args)).code).toBe(1);
  f.write('manifest.json', '{"version":1,"files":[],"files":["part00.ts"]}');
  expect((await cli(...args)).code).toBe(1);
});

it('Web 编译入口仅产出待审核脚本，不授予执行权限', async () => {
  const f = fixture();
  const path = f.json('web.json', { version: 1, caseId: 'visit', steps: [
    { op: 'click', target: { by: 'testid', name: 'open' } },
    { op: 'expect-text', target: { by: 'testid', name: 'result' }, expected: 'OK', source: 'PRD',
      ref: 'AC-1', digest: 'sha256:' + 'a'.repeat(64) },
  ] });
  const result = await cli('compile-web', path);
  expect(result.error).toBe('');
  expect(JSON.parse(result.out) as unknown).toMatchObject({ executionAuthorized: false, formalReady: false });
});
