import { directoryLink } from '../../../scripts/lib/test-link-fixtures.js';
// testops run 的真实集成测试：在临时目录中构造一个独立的"用户项目"，真实启动 Playwright 执行。
// 测试不使用 page 夹具，因此不需要浏览器；Playwright 通过符号链接从本仓库的 node_modules 解析。
import * as volume from '../../adapters/fs-run-store/volume-space.js';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { contentDigest, indexAssets } from '../../core/assets/index.js';
import { scanAssetPath } from '../../adapters/fs-asset-source/index.js';
import { RunStore } from '../../adapters/fs-run-store/index.js';
import { assess } from '../../core/assessment/model.js';
import { runRun } from './run.js';

const REPO = fileURLToPath(new URL('../../..', import.meta.url));
const SECRET = 'S3cr3t-Value-For-Redaction';
let root: string;
let project: string;
let assets: string;

const approved = `review:
  status: approved
  approval: { by: { type: human, id: maintainer }, at: 2026-12-09T09:00:00+08:00, scope: single }`;
const tc = (id: string, review = approved) => `schemaVersion: 1
kind: TestCase
id: ${id}
version: 1
title: 集成测试用例 ${id}
testType: e2e
priority: high
covers: []
steps:
  - { id: run, action: 执行 }
automation: { status: automated, entry: tests/a.spec.mjs }
origin: { method: manual, createdBy: { type: human, id: maintainer }, createdAt: 2026-12-09T08:00:00+08:00 }
${review}
`;

const SPEC = `import { test, expect } from '@playwright/test';
test('通过', { tag: '@tc-pass' }, async () => { expect(1 + 1).toBe(2); });
test('重试后通过', { tag: '@tc-flaky' }, async ({}, info) => { expect(info.retry).toBeGreaterThan(0); });
test('没有断言', { tag: '@tc-noassert' }, async () => {});
test('跳过', { tag: '@tc-skip' }, async () => { test.skip(true, '只在 WebKit 上执行'); });
test('失败并输出敏感信息', { tag: '@tc-fail' }, async () => {
  console.log('Authorization: Bearer abcdefghijklmnop value=' + process.env.MY_SECRET);
  expect(process.env.MY_SECRET, 'secret is ' + process.env.MY_SECRET).toBe('other');
});
test('没有用例标签的测试不会执行', async () => { throw new Error('不应执行'); });
`;
const slowSpec = (pidPath: string) => `import { test, expect } from '@playwright/test';
import { writeFileSync } from 'node:fs';
test('很慢', { tag: '@tc-slow' }, async () => {
  writeFileSync(${JSON.stringify(pidPath)}, String(process.pid), {flag:'wx'});
  await new Promise((r) => setTimeout(r, 60000)); expect(1).toBe(1);
});
`;

function tree(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (name === 'node_modules') continue;
      if (statSync(p).isDirectory()) walk(p);
      else out.set(relative(dir, p), readFileSync(p, 'utf8'));
    }
  };
  walk(dir);
  return out;
}

async function run(args: string[]) {
  let stdout = '';
  let stderr = '';
  const code = await runRun(args, { name: 'ai-testops', version: '0.0.0-test' }, { stdout: (t) => (stdout += t), stderr: (t) => (stderr += t) });
  return { code, stdout, stderr };
}
const base = (runsDir: string, extra: string[] = []) => [
  assets,
  '--playwright-config',
  join(project, 'playwright.config.mjs'),
  '--base-url',
  'http://127.0.0.1:9',
  '--runs-dir',
  runsDir,
  '--json',
  ...extra,
];
interface Report {
  ok: boolean;
  run?: { id: string; dir: string; state: string };
  counts: Record<string, number>;
  issues: { stage: string; severity: string; message: string }[];
}
const parse = (s: string) => JSON.parse(s) as Report;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'testops-run-it-'));
  project = join(root, 'project');
  assets = join(project, 'testops');
  mkdirSync(join(project, 'tests'), { recursive: true });
  mkdirSync(join(assets, 'test-cases'), { recursive: true });
  mkdirSync(join(assets, 'quality-gates'), { recursive: true });
  directoryLink(join(REPO, 'node_modules'), join(project, 'node_modules'));
  writeFileSync(join(project, 'package.json'), '{ "name": "user-project", "private": true, "type": "module" }\n');
  writeFileSync(join(project, 'playwright.config.mjs'), "import { defineConfig } from '@playwright/test';\nexport default defineConfig({ testDir: './tests', projects: [{ name: 'node' }] });\n");
  writeFileSync(join(project, 'tests/a.spec.mjs'), SPEC);
  for (const id of ['tc-pass', 'tc-flaky', 'tc-noassert', 'tc-skip', 'tc-fail']) writeFileSync(join(assets, 'test-cases', `${id}.yaml`), tc(id));
  writeFileSync(
    join(assets, 'quality-gates/gate-it.yaml'),
    `schemaVersion: 1
kind: QualityGatePolicy
id: gate-it
version: 1
title: 集成测试门禁
rules:
  - { id: no-failed, type: status-limit, level: blocking, params: { status: Failed, max: 0 } }
origin: { method: manual, createdBy: { type: human, id: maintainer }, createdAt: 2026-12-09T08:00:00+08:00 }
${approved}
`,
  );
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('testops run：真实执行', { timeout: 120_000 }, () => {
  it('状态映射、重试保留、脱敏、记录可校验、不修改用户项目', async () => {
    const before = tree(project);
    const runs = join(root, 'runs-1');
    process.env['MY_SECRET'] = SECRET;
    const r = await run(base(runs, ['--retries', '1', '--secret-env', 'MY_SECRET', '--purpose', 'formal', '--gate', 'gate-it']));
    delete process.env['MY_SECRET'];
    expect(r.code).toBe(1);
    const report = parse(r.stdout);
    expect(report.run?.state).toBe('completed');
    expect(report.counts).toMatchObject({ Passed: 1, Flaky: 1, Error: 1, Skipped: 1, Failed: 1, 'Not Run': 0 });
    expect(report.issues.filter((i) => i.severity === 'error')).toEqual([]);

    const dir = report.run?.dir ?? '';
    const exes = readdirSync(join(dir, 'executions')).map((f) => JSON.parse(readFileSync(join(dir, 'executions', f), 'utf8')) as { testCase: { id: string }; status: string; attempts: { status: string; error?: { type: string } }[] });
    const byCase = Object.fromEntries(exes.map((e) => [e.testCase.id, e]));
    expect(byCase['tc-flaky']?.attempts.map((a) => a.status)).toEqual(['Failed', 'Passed']);
    expect(byCase['tc-noassert']?.attempts[0]?.error?.type).toBe('no-assertions');
    expect(byCase['tc-fail']?.attempts.map((a) => a.status)).toEqual(['Failed', 'Failed']);
    expect(exes).toHaveLength(5);

    // 运行目录中任何文本文件都不含声明的密钥值与 Bearer 令牌（Trace 等二进制证据不脱敏，按机密处理）
    const texts = [...tree(dir).entries()].filter(([f]) => /\.(json|ya?ml|log|md|txt)$/.test(f)).map(([, t]) => t).join('\n');
    expect([...tree(dir).keys()].some((f) => f.endsWith('.md'))).toBe(true);
    expect([...tree(dir).entries()].filter(([f, t]) => /\.(json|ya?ml|log|md|txt)$/.test(f) && t.includes(SECRET)).map(([f]) => f)).toEqual([]);
    expect(texts).not.toContain(SECRET);
    expect(texts).not.toContain('abcdefghijklmnop');
    expect(texts).toContain('[REDACTED]');

    // 生成的记录通过完整校验（含证据文件摘要）；正式运行的快照均已批准，没有审核警告
    const check = indexAssets(scanAssetPath(dir)).report;
    expect(check.issues.filter((i) => i.severity !== 'info')).toEqual([]);
    expect(existsSync(join(dir, '.work'))).toBe(false);
    expect(tree(project)).toEqual(before);
  });

  it('JSON 模式下标准输出只有一个 JSON 对象', async () => {
    const r = await run(base(join(root, 'runs-2'), ['--case', 'tc-pass']));
    expect(r.code).toBe(0);
    expect(() => parse(r.stdout)).not.toThrow();
    expect(parse(r.stdout).counts.Passed).toBe(1);
  });

  it('拒绝重复用例且不创建运行目录', async()=>{
    const dst=join(root,'runs-duplicate');
    const result=await run(base(dst,['--case','tc-pass','--case','tc-pass']));
    expect(result.code).toBe(1);expect(result.stdout).toContain('重复选择用例');
    expect(existsSync(dst)).toBe(false);
  });
  it('正式基线使用引用固定的标准与需求版本和摘要，错误摘要预检不落盘',async()=>{
    const dir=join(root,'pinned-assets');
    cpSync(assets,dir,{recursive:true});
    const origin={method:'manual',createdBy:{type:'human',id:'maintainer'},createdAt:'2026-12-09T00:00:00Z'};
    const review={status:'approved',approval:{by:{type:'human',id:'maintainer'},at:'2026-12-09T01:00:00Z',scope:'single'}};
    const req={schemaVersion:1,kind:'Requirement',id:'req-pin',version:1,title:'old',priority:'medium',origin,review};
    const reqRef={id:req.id,version:1,digest:contentDigest(req)};
    const ac={schemaVersion:1,kind:'AcceptanceCriterion',id:'ac-pin',version:1,title:'old',statement:'old criterion',requirement:reqRef,origin,review};
    const acRef={id:ac.id,version:1,digest:contentDigest(ac)};
    mkdirSync(join(dir,'history'));
    for(const d of [req,ac]){
      writeFileSync(join(dir,'history',d.id+'@1.json'),JSON.stringify(d));
      writeFileSync(join(dir,d.id+'.json'),JSON.stringify({...d,version:2,title:'new'}));
    }
    const file=join(dir,'test-cases/tc-pass.yaml');
    const select=(digest:string)=>writeFileSync(file,tc('tc-pass').replace('covers: []','covers: '+JSON.stringify([{...acRef,digest}])));
    const args=base(join(root,'runs-pinned'),['--case','tc-pass','--purpose','formal','--gate','gate-it']);args[0]=dir;
    select(acRef.digest);const result=await run(args);
    expect(result.code,result.stdout).toBe(0);
    const report=parse(result.stdout).run!;
    const manifest=JSON.parse(readFileSync(join(report.dir,report.id+'.json'),'utf8')) as {baseline:{requirements:unknown[];acceptanceCriteria:unknown[]}};
    expect(manifest.baseline.requirements).toEqual([reqRef]);expect(manifest.baseline.acceptanceCriteria).toEqual([acRef]);
    expect(readdirSync(join(report.dir,'snapshot'))).toContain('ac-pin@1.json');
    select('sha256:'+'0'.repeat(64));const rejected=join(root,'runs-bad-digest');args[6]=rejected;
    expect((await run(args)).code).toBe(1);expect(existsSync(rejected)).toBe(false);
  });
  it('预检和执行均不继承未声明的业务变量',async()=>{
    const config=join(project,'env.config.mjs');
    writeFileSync(config,"if(process.env.TESTOPS_IT_PRIVATE || process.env.TESTOPS_IT_EXPLICIT!=='shared-for-test')throw Error('env isolation mismatch'); export default {testDir:'./tests',projects:[{name:'node'}]};");
    vi.stubEnv('TESTOPS_IT_PRIVATE','not-for-child');vi.stubEnv('TESTOPS_IT_EXPLICIT','shared-for-test');
    try{
      const args=base(join(root,'runs-env'),['--case','tc-pass','--secret-env','TESTOPS_IT_EXPLICIT']);args[2]=config;
      const r=await run(args);expect(r.code,r.stdout).toBe(0);
    }finally{vi.unstubAllEnvs();}
  });
  it('正式断言通过但附件超出预算：保留断言及较小附件、拒绝严格门禁', async () => {
    const suite=join(project,'budget-tests'); mkdirSync(suite);
    const config=join(project,'budget.config.mjs');
    writeFileSync(config,"export default {testDir:'./budget-tests',projects:[{name:'node'}]};");
    writeFileSync(join(suite,'a.spec.mjs'), `import { test, expect } from '@playwright/test';
import { writeFileSync } from 'node:fs';
test('容量', {tag:'@tc-pass'}, async ({},info)=>{
  for(const [name,size] of [['big',5*1024*1024+1],['small',4]]){
    const p=info.outputPath(name+'.bin');writeFileSync(p, Buffer.alloc(size,42));
    await info.attach(name,{path:p,contentType:'application/octet-stream'});
  }
  expect(1).toBe(1);
});`);
    const args=base(join(root,'runs-budget'),['--purpose','formal','--gate','gate-it','--case','tc-pass']);args[2]=config;
    const r=await run(args), report=parse(r.stdout);
    expect(r.code).toBe(1);
    expect(report.counts.Passed).toBe(1);
    expect(report.run?.state).toBe('aborted');
    expect(report.issues.some(i=>i.stage==='evidence' && i.message.includes('单件入库预算'))).toBe(true);
    const dir=report.run!.dir;
    const ev=readdirSync(join(dir,'evidence')).map(f=>JSON.parse(readFileSync(join(dir,'evidence',f),'utf8')) as {size:number;location:{path:string}});
    expect(ev.some(e=>e.size===4 && readFileSync(join(dir,e.location.path)).equals(Buffer.alloc(4,42)))).toBe(true);
    expect(readFileSync(join(dir,report.run!.id+'.json'),'utf8')).toContain('证据采集不完整');
    expect(readFileSync(join(dir,'evidence-issues.txt'),'utf8')).toContain('单件入库预算');
    expect(['blocked','invalid']).toContain(assess(scanAssetPath(dir)).gate.outcome);
    expect(existsSync(join(dir,'.work'))).toBe(false);
  });

  it('正式用例断言通过但全局清理报错：保留观察结果，运行中止且门禁拒绝', async () => {
    const config=join(project, 'teardown.config.mjs');
    writeFileSync(config,"export default { testDir: './tests', projects: [{name:'node'}], globalTeardown:'./teardown.mjs' };");
    writeFileSync(join(project,'teardown.mjs'),"export default function teardown(){throw Error('fixture cleanup unavailable');}");
    const args=base(join(root,'runs-teardown'),['--purpose','formal','--gate','gate-it','--case','tc-pass']);
    args[2]=config;
    const r=await run(args);
    const report=parse(r.stdout);
    expect(r.code).toBe(1);
    expect(report.counts.Passed).toBe(1);
    expect(report.run?.state).toBe('aborted');
    expect(report.issues.some(i=>i.severity==='error' && i.message.includes('fixture cleanup unavailable'))).toBe(true);
    const dir=report.run?.dir??'';
    const assessment=assess(scanAssetPath(dir));
    expect(assessment.gate.outcome).toBe('blocked');
    expect(existsSync(join(dir,'.work'))).toBe(false);
  });

  it('执行记录写入失败时也清除原始工作目录，不能得到完成状态', async () => {
    // eslint-disable-next-line @typescript-eslint/unbound-method -- 调用时显式 original.call(this, ...)
    const original=RunStore.prototype.writeNew;
    const fault=vi.spyOn(RunStore.prototype,'writeNew').mockImplementation(function(this:RunStore,path,data){
      if(path.startsWith('executions/'))throw Error('fixture storage unavailable');
      return original.call(this,path,data);
    });
    try{
      const r=await run(base(join(root,'runs-store-error'),['--case','tc-pass']));
      const report=parse(r.stdout);
      expect(r.code).toBe(1);
      expect(report.run?.dir).toBeTruthy();
      const dir=report.run?.dir??'';
      expect(existsSync(join(dir,'.work'))).toBe(false);
      expect(assess(scanAssetPath(dir)).gate.outcome).not.toBe('passed');
    }finally{fault.mockRestore();}
  });

  it('整体超时：运行中止，未完成的用例为 Not Run，没有残留进程', async () => {
    const workerPidFile = join(root, 'slow-worker.pid');
    writeFileSync(join(project, 'tests/slow.spec.mjs'), slowSpec(workerPidFile));
    writeFileSync(join(assets, 'test-cases/tc-slow.yaml'), tc('tc-slow').replace('tests/a.spec.mjs', 'tests/slow.spec.mjs'));
    try {
      const started = Date.now();
      const r = await run(base(join(root, 'runs-3'), ['--case', 'tc-slow', '--timeout', '8']));
      expect(Date.now() - started).toBeLessThan(30_000);
      const report = parse(r.stdout);
      expect(r.code).toBe(1);
      expect(report.run?.state).toBe('aborted');
      expect(report.counts['Not Run']).toBe(1);
      // 确保真实 Playwright worker 已启动，再用跨平台的信号 0 核对这个特定 PID 未存活。
      const pid = Number(readFileSync(workerPidFile, 'utf8'));
      expect(Number.isSafeInteger(pid) && pid > 0 && pid !== process.pid).toBe(true);
      const workerGone = () => {
        try { process.kill(pid, 0); return false; }
        catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'ESRCH') return true;
          throw error;
        }
      };
      await expect.poll(workerGone, { timeout: 4_000 }).toBe(true);
      expect(indexAssets(scanAssetPath(report.run?.dir ?? '')).report.ok).toBe(true);
    } finally {
      rmSync(join(project, 'tests/slow.spec.mjs'));
      rmSync(join(assets, 'test-cases/tc-slow.yaml'));
    }
  });
});

describe('testops run：前置检查失败时不创建运行目录', { timeout: 60_000 }, () => {
  const noRun = async (extra: string[], expected: string, code = 1, mutateAssets?: () => () => void) => {
    const runs = join(root, `pre-${Math.random().toString(36).slice(2)}`);
    const restore = mutateAssets?.();
    try {
      const r = await run(base(runs, extra));
      expect(r.code).toBe(code);
      const text = code === 2 ? r.stderr : (parse(r.stdout).issues.map((i) => i.message).join('\n'));
      expect(text).toContain(expected);
      expect(existsSync(runs)).toBe(false);
    } finally {
      restore?.();
    }
  };

  it('低空间拒绝，不加载配置、不新建运行且不改写历史附件', async () => {
    const history = join(root, 'volume-history');
    mkdirSync(history);
    writeFileSync(join(history, 'evidence.log'), '旧失败证据');
    const runs = join(history, 'new-runs');
    const before = tree(history);
    const original = volume.checkRunSpace;
    const spy = vi.spyOn(volume, 'checkRunSpace').mockImplementation((t,r) => original(t,r,p => p === runs ? 0n : 2n ** 31n));
    try {
      const result = await run(base(runs));
      expect(result.code).toBe(1);
      const report = parse(result.stdout);
      expect(report.run).toBeUndefined();
      expect(report.issues).toHaveLength(1);
      expect(report.issues[0]).toMatchObject({stage:'preflight', severity:'error'});
      expect(report.issues[0]?.message).toContain('运行目录所在卷可用空间不足');
      expect(existsSync(runs)).toBe(false);
      expect(tree(history)).toEqual(before);
    } finally { spy.mockRestore(); }
  });
  it('生产环境', () => noRun(['--env', 'production'], '生产环境'));
  it('正式运行包含未批准用例', () =>
    noRun(['--purpose', 'formal', '--gate', 'gate-it'], '以下用例未批准', 1, () => {
      const f = join(assets, 'test-cases/tc-pass.yaml');
      const old = readFileSync(f, 'utf8');
      writeFileSync(f, tc('tc-pass', 'review:\n  status: in-review'));
      return () => writeFileSync(f, old);
    }));
  it('正式运行没有门禁', () => noRun(['--purpose', 'formal'], '必须用 --gate'));
  it('用例没有对应测试', () =>
    noRun([], 'tc-orphan', 1, () => {
      const f = join(assets, 'test-cases/tc-orphan.yaml');
      writeFileSync(f, tc('tc-orphan'));
      return () => rmSync(f);
    }));
  it('资产校验失败', () =>
    noRun([], '资产校验', 1, () => {
      const f = join(assets, 'test-cases/tc-bad.yaml');
      writeFileSync(f, 'schemaVersion: 1\nkind: TestCase\nid: tc-bad\n');
      return () => rmSync(f);
    }));
  it('项目中没有 Playwright', async () => {
    const other = join(root, 'no-pw');
    cpSync(project, other, { recursive: true, filter: (src) => !src.endsWith('node_modules') });
    const runs = join(root, 'pre-nopw');
    const r = await run([join(other, 'testops'), '--playwright-config', join(other, 'playwright.config.mjs'), '--base-url', 'http://127.0.0.1:9', '--runs-dir', runs, '--json']);
    expect(r.code).toBe(1);
    expect(parse(r.stdout).issues[0]?.message).toContain('npm install --save-dev @playwright/test');
    expect(existsSync(runs)).toBe(false);
  });
  it('用法错误', () => noRun(['--retries', '9'], '--retries', 2));
});

// 与真实 testops run 同用一套临时基准；只改测试样本，不变更任何业务审批。
describe('真实运行目录上的门禁、报告与证据校验', { timeout:120_000 },()=>{
  const cli=(args:string[])=> {
    const child=spawnSync(process.execPath,[join(REPO,'bin/testops.js'),...args],{encoding:'utf8',maxBuffer:8*1024*1024});
    return { code:child.status,out:child.stdout,err:child.stderr };
  };
  it('正式通过、未执行、无策略和中断不放行；历史快照不随当前审核变化',async()=>{
    const r=await run(base(join(root,'assessment-pass'),['--case','tc-pass','--purpose','formal','--gate','gate-it']));
    expect(r.code).toBe(0);
    const result=parse(r.stdout);const dir=result.run?.dir??'';
    const args=['gate',dir,'--json'];
    expect(cli(args).code).toBe(0);
    const old=tree(dir);
    for(const f of ['json','markdown','html','junit'])expect(cli(['report',dir,'--format',f]).code).toBe(0);
    expect(tree(dir)).toEqual(old);
    const mfile=join(dir,(result.run?.id??'')+'.json');
    const manifest=JSON.parse(readFileSync(mfile,'utf8')) as {purpose:string;state:string;baseline:{qualityGatePolicy?:unknown};plan:unknown[]};
    const original=readFileSync(mfile,'utf8');
    const put=()=>writeFileSync(mfile,JSON.stringify(manifest));
    manifest.purpose='exploratory';delete manifest.baseline.qualityGatePolicy;put();
    expect(cli(args).code).toBe(1);expect(cli(['report',dir,'--format','json']).code).toBe(0);
    manifest.state='running';put();expect(cli(args).code).toBe(1);
    manifest.plan=[];put();expect(cli(args).code).toBe(1);
    writeFileSync(mfile,original);
    const snapshot=join(dir,'snapshot','tc-pass@1.yaml');
    writeFileSync(snapshot,tc('tc-pass','review:\n  status: in-review'));
    expect(cli(args).code).toBe(1);expect(cli(args).out).toContain('run:approval');
  });
  it('断言失败生成候选，重试和多个配置不重复计数，篡改证据后拒绝',async()=>{
    const config=join(project,'dual.config.mjs');
    writeFileSync(config,"export default {testDir:'./tests',projects:[{name:'left'},{name:'right'}]};");
    const opts=base(join(root,'assessment-fail'),['--case','tc-fail','--case','tc-flaky','--retries','1','--purpose','formal','--gate','gate-it']);
    opts[2]=config;
    const rr=await run(opts);expect(rr.code).toBe(1);
    const dir=parse(rr.stdout).run?.dir??'';
    const g=cli(['gate',dir,'--json']);expect(g.code).toBe(1);expect(g.out).toContain('no-failed');
    const out=cli(['report',dir,'--format','json']);expect(out.code).toBe(0);
    const model=JSON.parse(out.out) as {summary:{planned:number;attempts:number;counts:Record<string,number>};rows:unknown[];candidates:unknown[];businessAcceptance:string};
    expect(model.summary).toMatchObject({planned:4,attempts:8,counts:{Flaky:2,Failed:2,Passed:0}});
    expect(model.rows).toHaveLength(4);expect(model.candidates).toHaveLength(2);expect(model.businessAcceptance).toBe('not-assessed');
    const xml=cli(['report',dir,'--format','junit']);expect(xml.out).toContain('tests="4" failures="4"');expect(out.out).not.toContain('artifacts/');
    const [evfile]=readdirSync(join(dir,'evidence'));expect(evfile).toBeDefined();
    const ev=JSON.parse(readFileSync(join(dir,'evidence',evfile??''),'utf8')) as {location:{path:string}};
    writeFileSync(join(dir,ev.location.path),'tampered fixture');
    expect(cli(['gate',dir,'--json']).out).toContain('evidence-file-mismatch');
    expect(cli(['report',dir,'--format','json']).code).toBe(1);
  });
});
describe('台账由本地 run 入口固定后再求值', {timeout:120_000},()=>{
  it('区别未提供/已批准的空清单/严重未关闭；快照篡改后拒绝',async()=>{
    const ledgerAssets=join(root,'ledger-assets');mkdirSync(ledgerAssets);
    for(const id of ['tc-pass','tc-noassert','tc-flaky','tc-fail','tc-skip'])writeFileSync(join(ledgerAssets,id+'.yaml'),tc(id).replace('kind: TestCase','kind: TestCase\nproject: fixture'));
    const gate=readFileSync(join(assets,'quality-gates/gate-it.yaml'),'utf8').replace('kind: QualityGatePolicy','kind: QualityGatePolicy\nproject: fixture').replace('rules:\n','rules:\n  - { id: serious-defects, type: no-open-defects, level: blocking, params: { minSeverity: major } }\n');
    writeFileSync(join(ledgerAssets,'gate-it.yaml'),gate);
    const ledgerPath=join(root,'ledger.json');
    const ledger={schemaVersion:1,version:1,project:'fixture',source:'fixture-registry',asOf:'2026-01-01T00:00:00Z',complete:true,review:{status:'approved',approval:{by:{type:'human',id:'fixture-test'},at:'2026-01-01T00:00:00Z',scope:'single'}},defects:[] as {id:string;status:string;severity:string}[]};
    const opts=base(join(root,'ledger-runs'),['--case','tc-pass','--purpose','formal','--gate','gate-it']);opts[0]=ledgerAssets;
    const gateAt=(dir:string)=>spawnSync(process.execPath,[join(REPO,'bin/testops.js'),'gate',dir,'--json'],{encoding:'utf8'});
    const start=async(withLedger:boolean)=>{
      const r=await run([...opts,...withLedger?['--defect-ledger',ledgerPath]:[]]);expect(r.code,r.stdout).toBe(0);const manifest=parse(r.stdout).run;expect(manifest).toBeDefined();return manifest!;
    };
    const without=await start(false);expect(gateAt(without.dir).stdout).toContain('"outcome": "unknown"');
    writeFileSync(ledgerPath,JSON.stringify(ledger));const empty=await start(true);expect(gateAt(empty.dir).status).toBe(0);
    ledger.defects.push({id:'def-01jf3k8zad4w7m2n5p6r8t0v1d',severity:'major',status:'open'});writeFileSync(ledgerPath,JSON.stringify(ledger));
    expect(gateAt(empty.dir).status).toBe(0);
    const open=await start(true);expect(gateAt(open.dir).status).toBe(1);
    const f=join(open.dir,open.id+'.json');const m=JSON.parse(readFileSync(f,'utf8')) as {baseline:{defectLedger:{snapshot:{defects:unknown[]}}}};
    m.baseline.defectLedger.snapshot.defects=[];writeFileSync(f,JSON.stringify(m));expect(gateAt(open.dir).stdout).toContain('defect-ledger-invalid');
    ledger.complete=false;writeFileSync(ledgerPath,JSON.stringify(ledger));
    const rejected=await run([...opts,'--defect-ledger',ledgerPath]);expect(rejected.code).toBe(1);expect(parse(rejected.stdout).run).toBeUndefined();
  });
});
