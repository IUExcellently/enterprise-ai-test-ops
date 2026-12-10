import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { it, expect } from 'vitest';
import { prepareDraft } from '../../core/drafting/index.js';
import { makeReviewedBookingTemplates } from '../../adapters/playwright/reviewed-api.js';

const stamp = '2026-12-10T00:00:00.000Z';
const reviewer = { by: { type: 'human', id: 'maintainer' }, at: stamp, scope: 'single' };
const outline = new TextEncoder().encode(JSON.stringify({
  outlineVersion: 1, sourceId: 'DOC-1',
  requirements: [{ key: 'inventory', title: '合成库存验证' }],
  criteria: [{ key: 'value', requirement: 'inventory', title: '余量', statement: '余量为 1', verification: 'automated' }],
  cases: [{ key: 'inventory', title: '查询合成余量', testType: 'api', covers: ['value'], steps: [{ key: 'check', action: '查询合成数据', expected: '余量为 1' }], automation: 'planned' }],
}));
const benign = [
  "import assert from 'node:assert/strict';",
  "const response = await fetch(new URL('/api/availability?date=2026-12-10', process.env.APP_ORIGIN), {method:'GET',redirect:'error'});",
  "const payload=await response.json(); assert.equal(payload.remaining,1);",
].join('\n');
const rootRepo = fileURLToPath(new URL('../../../', import.meta.url));
const bin = join(rootRepo, 'bin/testops.js');

it.skipIf(process.env.TESTOPS_REVIEWED_API_LIVE !== '1')('可信合成 Playwright：乱摘要拒绝，正常/缺陷/恢复产生正式执行、证据、门禁', async () => {
  const root = mkdtempSync(join(tmpdir(), 'testops-reviewed-qa-'));
  let remaining = 1;
  let requests = 0;
  const server = createServer((req, res) => {
    requests++;
    if (req.method !== 'GET' || req.url !== '/api/availability?date=2026-12-10') { res.writeHead(404).end(); return; }
    res.writeHead(200, {'content-type':'application/json'}).end(JSON.stringify({remaining, privateValue:'report-must-not-copy-this'}));
  });
  try {
    await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('合成服务未绑定到本机端口');
    const target = 'http://127.0.0.1:' + address.port + '/';
    const assets = join(root, 'assets');
    const runs = join(root, 'runs');
    const project = join(root, 'project');
    mkdirSync(assets); mkdirSync(runs); mkdirSync(project);
    symlinkSync(join(rootRepo, 'node_modules'), join(project, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
    cpSync(join(rootRepo, 'package-lock.json'), join(project, 'package-lock.json'));
    const templates = makeReviewedBookingTemplates({adapterPath: join(rootRepo, 'dist/adapters/playwright/reviewed-api.js'), caseId:'tc-inventory'});
    writeFileSync(join(project, 'reviewed-api.spec.mjs'), templates.wrapper);
    writeFileSync(join(project, 'reviewed-api.config.mjs'), templates.config);
    writeFileSync(join(project, 'approved-api.mjs'), benign);
    writeFileSync(join(project, 'outline.json'), outline);
    writeFileSync(join(project, 'requirements.md'), '# 合成库存需求\n查询时余量为 1。\n');
    writeFileSync(join(project, 'review.json'), JSON.stringify({
      reviewVersion:1, mode:'script-only', caseId:'tc-inventory', target,
      operations:['http-get'], includeScript:true, includeRequirements:true,
    }));
    for (const entry of prepareDraft(outline, stamp).entries) {
      const file = join(assets, entry.path);
      mkdirSync(dirname(file), {recursive:true});
      const record = JSON.parse(new TextDecoder().decode(entry.bytes)) as Record<string, unknown>;
      record.review = { status:'approved', approval:reviewer };
      if (record.kind === 'TestCase') record.automation = {status:'automated',entry:'reviewed-api.spec.mjs'};
      writeFileSync(file, JSON.stringify(record));
    }
    mkdirSync(join(assets, 'quality-gates'));
    writeFileSync(join(assets, 'quality-gates/gate-booking.json'), JSON.stringify({
      schemaVersion:1, kind:'QualityGatePolicy',id:'gate-booking',version:1,title:'合成 API 质量门禁',
      rules:[{id:'no-failed',type:'status-limit',level:'blocking',params:{status:'Failed',max:0}}],
      origin:{method:'manual',createdBy:{type:'human',id:'maintainer'},createdAt:stamp},review:{status:'approved',approval:reviewer},
    }));
    const cli = (argv: string[]) => new Promise<{status: number; stdout: string}>((resolve, reject) => {
      execFile(process.execPath, [bin,...argv], {cwd:project,timeout:20000}, (error,stdout,stderr) => {
        if (error && typeof error.code !== 'number') { reject(new Error(stderr || error.message)); return; }
        resolve({status:typeof error?.code === 'number' ? error.code : 0,stdout});
      });
    });
    const argv = ['run',assets,'--playwright-config',join(project,'reviewed-api.config.mjs'),'--base-url',target,
      '--runs-dir',runs,'--project','reviewed-api','--case','tc-inventory','--gate','gate-booking','--purpose','formal','--timeout','30','--json'];
    const preview = await cli([...argv,'--api-review-preview']);
    expect(preview.status,preview.stdout).toBe(0);
    expect(requests).toBe(0);
    expect(readdirSync(runs)).toEqual([]);
    const {apiReview} = JSON.parse(preview.stdout) as {apiReview:{sha256:string}};
    const wrong = await cli([...argv,'--reviewed-api','f'.repeat(64)]);
    expect(wrong.status).toBe(1);
    expect(requests).toBe(0);
    expect(readdirSync(runs)).toEqual([]);
    const rawPath = join(project,'approved-api.mjs');
    writeFileSync(rawPath,benign + '\n// 审核后发生漂移');
    const drift = await cli([...argv,'--reviewed-api',apiReview.sha256]);
    expect(drift.status).toBe(1);
    expect(requests).toBe(0);
    expect(readdirSync(runs)).toEqual([]);
    writeFileSync(rawPath,benign);
    const runDirs: string[] = [];
    let priorEvidence: {file: string; bytes: Buffer} | undefined;
    for (const [stock, exit, outcome] of [[1,0,'passed'],[0,1,'blocked'],[1,0,'passed']] as const) {
      remaining = stock;
      const executed = await cli([...argv,'--reviewed-api',apiReview.sha256]);
      expect(executed.status,executed.stdout).toBe(exit);
      const json = JSON.parse(executed.stdout) as {run:{dir:string;state:string};counts:Record<string,number>};
      expect(json.run.state).toBe('completed');
      expect(json.counts[exit === 0 ? 'Passed' : 'Failed']).toBe(1);
      runDirs.push(json.run.dir);
      const gate = await cli(['gate',json.run.dir,'--json']);
      expect(gate.stdout).toContain('"'+outcome+'"');
      const report = await cli(['report',json.run.dir,'--format','json']);
      expect(report.stdout).toContain('bindingDigest');
      if (exit) expect(report.stdout).toContain('candidate:');
      const evidenceDir = join(json.run.dir,'evidence');
      const docs = readdirSync(evidenceDir).map((n) => JSON.parse(readFileSync(join(evidenceDir,n),'utf8')) as {description:string;location:{path:string}});
      const proof = docs.find((d) => d.description.includes('reviewed-api-observations'));
      expect(proof).toBeDefined();
      const evidenceFile = join(json.run.dir, proof!.location.path);
      expect(readFileSync(evidenceFile,'utf8')).not.toContain('report-must-not-copy-this');
      if (exit) priorEvidence = {file:evidenceFile,bytes:readFileSync(evidenceFile)};
    }
    expect(requests).toBe(3);
    const comparison = await cli(['regression',runDirs[1]!,runDirs[2]!,'--case','tc-inventory','--configuration','reviewed-api','--json']);
    expect(comparison.status,comparison.stdout).toBe(0);
    expect(comparison.stdout).toContain('observed-recovery');
    expect(priorEvidence).toBeDefined();
    expect(readFileSync(priorEvidence!.file)).toEqual(priorEvidence!.bytes);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    rmSync(root,{recursive:true,force:true});
  }
},100000);
