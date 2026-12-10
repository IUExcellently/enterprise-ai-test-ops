// @ts-check
// 仅由隔离安装验收调用。合成应用和故障评分器不复制到消费者目录。
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { startPilotFixture } from '../examples/independent-api-pilot/app.mjs';
import { hashTree } from './lib/dist-check.mjs';

/** @typedef {{kind:string,id:string,review?:unknown,automation?:unknown}} Asset */
/** @typedef {{outcome:string,executed:boolean,sha256:string}} Preview */
/** @typedef {{run:{dir:string,id:string,state:string},counts:Record<string,number>}} Run */
/** @typedef {{valid:boolean,gate:{outcome:string}}} Gate */
/** @typedef {{candidates:{id:string,evidence:string[]}[],businessAcceptance:string}} Report */
/** @typedef {{description?:string,digest:string,id:string,size:number,location:{path:string}}} Evidence */

const root = fileURLToPath(new URL('../',import.meta.url));
const fixtureDir = join(root,'examples','independent-api-pilot');
const exec = promisify(execFile);
const [bin, consumerPath] = process.argv.slice(2);
assert(bin && consumerPath && existsSync(bin),'必须提供实际安装后的 CLI 和空消费者目录');
const cliBin = bin;
const consumer = realpathSync(consumerPath);
assert.deepEqual(readdirSync(consumer),[],'消费者目录必须为空');
const assets = join(consumer,'assets');
const input = join(consumer,'inputs');
const runs = join(consumer,'runs');
const caseId = 'tc-returns-sit';
const gateId = 'gate-library-sit';
const noPublishMarker = 'fixture-private-note-must-not-leak';
mkdirSync(input);mkdirSync(runs);
for (const name of ['requirements.md','outline.json']) cpSync(join(fixtureDir,name),join(input,name));

/** @param {string[]} args @param {number} expected */
async function cli(args,expected=0) {
  try {
    const out = await exec(process.execPath,[cliBin,...args],{cwd:consumer,timeout:20000,maxBuffer:1024*1024});
    assert.equal(expected,0,`命令 ${args[0]} 本应拒绝或报告故障`);
    return out.stdout;
  } catch (error) {
    const err = /** @type {{code?:number,stdout?:string,stderr?:string}} */ (error);
    if (typeof err.code !== 'number' || err.code !== expected || typeof err.stdout !== 'string') {
      throw new Error(`命令 ${args[0]} 退出异常：${err.stdout ?? err.stderr ?? String(error)}`,{cause:error});
    }
    return err.stdout;
  }
}

/** @template T @param {string} data @returns {T} */
function json(data) {
  const raw = /** @type {unknown} */ (JSON.parse(data));
  assert(raw !== null && typeof raw === 'object','期望 JSON 对象');
  return /** @type {T} */ (raw);
}
/** @param {string} file */
const digest = file => createHash('sha256').update(readFileSync(file)).digest('hex');

const draft = join(input,'outline.json');
// 所有生成资产均由安装后的 CLI 生产；批准是仅限合成验收的人工审核替身，不声称真的获得用户批准记录。
await cli(['draft',draft,'--out',assets,'--dry-run','--json']);
assert(!existsSync(assets),'草稿预演不应写入资产目录');
await cli(['draft',draft,'--out',assets,'--json']);
await cli(['validate',assets,'--json']);
const trace = await cli(['trace',assets,'--json']);
assert([caseId,'ac-return-policy','ac-returns-complete'].every(id=>trace.includes(id)),'应可追溯到两项验收标准与 API 用例');

const stamp = new Date().toISOString();
const reviewer = {status:'approved',approval:{by:{type:'human',id:'pilot-test-review-fixture'},at:stamp,scope:'single'}};
const records = readdirSync(assets,{recursive:true}).map(String).filter(n=>n.endsWith('.json') && !n.startsWith('.'));
const chosen = records.find(p=>p.endsWith(caseId+'.json'));
assert(chosen,'草稿中缺少期望的 API 用例');
const casePath = join(assets,chosen);
const planned = /** @type {Asset} */ (json(readFileSync(casePath,'utf8')));
const beforeReview = JSON.stringify({...planned,automation:{status:'automated',entry:'declarative-api.spec.mjs'}},null,2)+'\n';
writeFileSync(casePath,beforeReview);
// Playwright 是消费者的开发依赖，不从产品包中取，也不把仓库完整 node_modules 暴露给消费者。
const modules = join(assets,'node_modules');
for (const name of ['@playwright/test','playwright','playwright-core']) {
  const target = join(modules,name);
  mkdirSync(dirname(target),{recursive:true});
  cpSync(join(root,'node_modules',name),target,{recursive:true});
}

const gateFile = join(assets,'quality-gates',gateId+'.json');
mkdirSync(dirname(gateFile));
writeFileSync(gateFile,JSON.stringify({
  schemaVersion:1,kind:'QualityGatePolicy',id:gateId,version:1,title:'合成图书馆 SIT 质量门禁',
  rules:[{id:'no-failed',type:'status-limit',level:'blocking',params:{status:'Failed',max:0}}],
  origin:{method:'manual',createdBy:{type:'human',id:'pilot-test-review-fixture'},createdAt:stamp},review:reviewer,
}));

const app = await startPilotFixture();
try {
  const planFile = join(input,'returns.plan.json');
  const raw = JSON.stringify({version:1,target:app.target,steps:[
    {id:'catalog-policy',path:'/api/catalog/policy',expect:{status:200,json:{field:'canReturn',value:true}}},
    {id:'returns-summary',path:'/api/returns/summary',expect:{status:200,json:{field:'pendingReturns',value:0}}},
  ]},null,2)+'\n';
  writeFileSync(planFile,raw);
  const review = /** @type {Preview} */ (json(await cli(['api-plan',planFile,'--preview'])));
  assert.equal(review.outcome,'review-required');
  assert.equal(review.executed,false);
  assert.equal(review.sha256,digest(planFile));
  const runArgs = ['run',assets,'--declarative-api-plan',planFile,'--approved-sha256',review.sha256,
    '--runs-dir',runs,'--purpose','formal','--case',caseId,'--gate',gateId,'--timeout','30','--json'];
  const unapproved = await cli(runArgs,1);
  assert.match(unapproved,/未批准/);
  assert.equal(readFileSync(casePath,'utf8'),beforeReview);
  assert.deepEqual(app.traffic(),[]);
  assert.deepEqual(readdirSync(runs),[]);
  for (const rel of records) {
    const file = join(assets,rel);
    const record = /** @type {Asset} */ (json(readFileSync(file,'utf8')));
    if (!['TestCase','AcceptanceCriterion','Requirement'].includes(record.kind)) continue;
    record.review = reviewer;
    writeFileSync(file,JSON.stringify(record,null,2)+'\n');
  }
  await cli(['validate',assets,'--json']);
  writeFileSync(planFile,raw+'\n');
  assert.match(await cli(runArgs,1),/摘要/);
  assert.deepEqual(app.traffic(),[]);
  assert.deepEqual(readdirSync(runs),[]);
  writeFileSync(planFile,raw);
  const results = [];
  /** @type {Map<string,string>|undefined} */
  let historical;
  const scenarios = [
    {variant:'normal',status:'Passed',expectedGate:'passed'},
    {variant:'fault',status:'Failed',expectedGate:'blocked'},
    {variant:'recovered',status:'Passed',expectedGate:'passed'},
  ];
  for (const {variant,status,expectedGate} of scenarios) {
    app.setVariant(variant);
    const pass = status==='Passed';
    const started = performance.now();
    const run = /** @type {Run} */ (json(await cli(runArgs,pass?0:1)));
    assert.equal(run.run.state,'completed');
    assert.equal(run.counts[status],1);
    assert.equal(relative(runs,dirname(run.run.dir)),'');
    const gate = /** @type {Gate} */ (json(await cli(['gate',run.run.dir,'--json'],pass?0:1)));
    assert.equal(gate.valid,true);
    assert.equal(gate.gate.outcome,expectedGate);
    const reportText = await cli(['report',run.run.dir,'--format','json']);
    assert(!reportText.includes(noPublishMarker));
    const report = /** @type {Report} */ (json(reportText));
    assert.equal(report.businessAcceptance,'not-assessed');
    assert.equal(report.candidates.length,pass?0:1);
    if (!pass) assert(report.candidates[0]?.evidence.length);
    const evidenceDir = join(run.run.dir,'evidence');
    const evidence = readdirSync(evidenceDir).filter(x=>x.endsWith('.json')).map(x=>/** @type {Evidence} */(json(readFileSync(join(evidenceDir,x),'utf8'))));
    const observations = evidence.filter(e=>e.description?.includes('declarative-api-observations'));
    assert.equal(observations.length,1);
    for (const ev of evidence) {
      const path = join(run.run.dir,ev.location.path);
      const bytes = readFileSync(path);
      assert.equal(ev.size,bytes.length);
      assert.equal(ev.digest,'sha256:'+digest(path));
      assert(!bytes.includes(noPublishMarker));
    }
    const observationDoc = observations[0];
    assert(observationDoc);
    const observation = /** @type {{steps:{httpStatus:number,jsonMatched:boolean}[]}} */
      (json(readFileSync(join(run.run.dir,observationDoc.location.path),'utf8')));
    assert.deepEqual(observation.steps.map(x=>[x.httpStatus,x.jsonMatched]),[[200,true],[200,pass]]);
    if (!pass) historical = hashTree(run.run.dir);
    results.push({variant,status,gate:gate.gate.outcome,evidence:evidence.length,candidates:report.candidates.length,
      elapsedMs:Math.round(performance.now()-started),id:run.run.id,dir:run.run.dir});
  }
  assert.deepEqual(app.traffic(),Array.from({length:3},()=>['GET /api/catalog/policy','GET /api/returns/summary']).flat());
  const failure = results[1], restored = results[2];
  assert(failure && restored && historical);
  const recovery = /** @type {{outcome:string}} */ (json(await cli(['regression',failure.dir,restored.dir,
    '--case',caseId,'--configuration','declarative-api','--json'])));
  assert.equal(recovery.outcome,'observed-recovery');
  assert.deepEqual(hashTree(failure.dir),historical);
  console.log(JSON.stringify({
    ok:true,synthetic:true,hostModel:'not-run',approval:'test-fixture',preflightRequests:0,requests:app.traffic().length,
    runs:results.map(({dir:_dir,...rest})=>rest),regression:recovery.outcome,historicalEvidenceUnchanged:true,
  }));
} finally {
  await app.stop();
}
