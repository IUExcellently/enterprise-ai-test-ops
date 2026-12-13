import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runCli } from './main.js';

async function invoke(args: string[]) {
  let out = '';
  let err = '';
  const code = await runCli(args, { name: 'testops', version: 'test' }, {
    stdout: s => { out += s; },
    stderr: s => { err += s; },
  });
  return { code, out, err };
}

describe('六主线只读消费者入口', () => {
  it('诊断不将当前宿主标记为正式就绪，也拒绝任意命令参数', async () => {
    const result = await invoke(['product-review', 'worker', '--json']);
    expect(result.code).toBe(0);
    expect(JSON.parse(result.out)).toMatchObject({ formalReady: false, protocol: 'testops-worker/1' });
    expect((await invoke(['product-review', 'worker', '任意参数'])).code).toBe(2);
  });

  it('固定子进程诊断只报告状态且不创建正式记录', async () => {
    const result = await invoke(['product-review', 'worker', '--probe', '--json']);
    expect(result.code).toBe(0);
    expect(JSON.parse(result.out)).toMatchObject({ formalReady: false });
  });

  it('OpenAPI 草稿保留文档来源但不接受远程引用或运行授权', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'testops-openapi-review-'));
    try {
      const name = join(dir, 'catalog.json');
      const manifest = {
        openapi: '3.1.0', info: { version: '1.0' },
        paths: { '/courses': { get: { responses: { '200': { description: '合成目录' } } } } },
      };
      writeFileSync(name, JSON.stringify(manifest));
      const args = ['product-review', 'openapi', name, '--format', 'json', '--source', 'sample', '--json'];
      const imported = await invoke(args);
      expect(imported.code).toBe(0);
      expect(JSON.parse(imported.out)).toMatchObject({ executionAuthorized: false, operations: [
        { expectedSource: 'document', testCase: { kind: 'TestCase', review: { status: 'draft' } } },
      ] });
      writeFileSync(name, JSON.stringify({ ...manifest, paths: { '/courses': { $ref: 'https://example.invalid/spec#courses' } } }));
      const rejected = await invoke(args);
      expect(rejected.code).toBe(1);
      expect(rejected.out).not.toContain('example.invalid');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('固定任务实际回传资源结果，不创建正式记录', async () => {
    const result=await invoke(['product-review','resource-task','--json']);
    expect(result.code).toBe(0);
    expect(JSON.parse(result.out)).toMatchObject({observations:{count:3,total:10},formalReady:false,nativeRun:null});
  });

  it('API 工程入口拒绝任意目标和缺失合成开关', async () => {
    expect((await invoke(['product-review','api-lab','https://example.invalid','normal','--synthetic-only'])).code).toBe(2);
    expect((await invoke(['product-review','api-lab','rooms','normal'])).code).toBe(2);
  });

  it('CSV 行号与防御草案通过消费者入口保留，不授予访问或执行', async () => {
    const dir=mkdtempSync(join(tmpdir(),'testops-product-drafts-'));
    try {
      const csv=join(dir,'dataset.csv'), inventory=join(dir,'inventory.json');
      writeFileSync(csv,'id,quantity\nminimum,0\nmaximum,5\n');
      const dataset=await invoke(['product-review','api-dataset',csv,'--format','csv','--json']);
      expect(dataset.code).toBe(0);
      expect(JSON.parse(dataset.out)).toMatchObject({executionAuthorized:false,rows:[{sourceRow:2,quantity:0},{sourceRow:3,quantity:5}]});
      const pin='sha256:'+'a'.repeat(64);
      writeFileSync(inventory,JSON.stringify({version:1,sourceDigest:pin,inventoryDigest:pin,
        surfaces:[{surface:'logging',present:true}],facts:[]}));
      const defensive=await invoke(['product-review','defensive-cases',inventory,'--json']);
      expect(defensive.code).toBe(0);
      expect(JSON.parse(defensive.out)).toMatchObject({executionStatus:'Not Run',executionAuthorized:false,
        cases:[{testType:'manual',review:{status:'draft'}}]});
    } finally {rmSync(dir,{recursive:true,force:true});}
  });

  it('防御样本缺失不算通过，拒绝软链接且不回显数据', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'testops-product-review-'));
    try {
      const source = join(dir, 'samples.json');
      const link = join(dir, 'link.json');
      writeFileSync(source, JSON.stringify({ version: 1, fixture: 'synthetic-directory-v1', sourceDigest: 'sha256:'+'3'.repeat(64), samples:[] }));
      symlinkSync(source, link);
      const result = await invoke(['product-review', 'defensive-samples', source, '--json']);
      expect(result.code).toBe(1);
      expect(JSON.parse(result.out)).toMatchObject({ conclusion: 'incomplete', formalExecution: 'not-run' });
      expect(JSON.parse((await invoke(['product-review', 'defensive-samples', link, '--json'])).out))
        .toMatchObject({ conclusion: 'invalid-input', formalEvidence: false });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
