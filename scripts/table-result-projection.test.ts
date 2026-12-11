import { contentDigest,createAssetId,type AssetScan,type ExecutionRecord,type TestCase,type TestRun,type QualityGatePolicy } from '../src/core/assets/index.js';
import { assess } from '../src/core/assessment/model.js';
import { prepareTableCases,readCsv } from '../src/core/table-intake/index.js';
import { digestTableBytes,parseIntakeManifest,TABLE_ASSERTION,TABLE_CONFIG,TABLE_REVIEW } from '../src/core/table-intake/review.js';
import { renderTableResults } from '../src/core/table-results/index.js';
import { expect,it } from 'vitest';

// 仅内存契约对照：不向磁盘写正式事实，也不代表用户批准或真实浏览器执行。
it('固定快照关联原行；一端缺预期、无证据和来源漂移时绝不放行',()=>{
  const at='2026-12-11T00:00:00Z', actor={type:'program' as const,id:'fixture'};
  const source=Buffer.from('编号,标题,步骤,预期\n@合成,目录,"打开\n选中\n发送","可见\n正确名称\n已发送"\n');
  const m=Buffer.from(JSON.stringify({version:1,sourceId:'contract',sheet:'CSV',headerRow:1,
    columns:{caseId:'编号',title:'标题',steps:'步骤',expected:'预期'},scope:{description:'审核样例',stopCondition:'确认名称',
      excludedActions:['发送'],rows:[{row:2,throughStep:2,expectedByStep:[{step:1,line:1},{step:2,line:2}]}]}}));
  const intake=prepareTableCases(source,m,[readCsv(source)],at);
  const intakeBytes=intake.entries.at(-1)!.bytes;
  const parsed=parseIntakeManifest(intakeBytes);
  const script={path:'selection.spec.mjs',digest:digestTableBytes(Buffer.from('fixture-script')),size:14};
  const config={path:'playwright.config.mjs',digest:digestTableBytes(Buffer.from('fixture-config')),size:14};
  const approve={status:'approved' as const,approval:{by:{type:'human' as const,id:'negative-contract-fixture'},at,scope:'single' as const}};
  const origin={method:'manual' as const,createdBy:actor,createdAt:at};
  const draft=JSON.parse(Buffer.from(intake.entries[0]!.bytes).toString('utf8')) as TestCase;
  const c:TestCase={...draft,automation:{status:'automated',entry:script.path},review:approve,links:[
    {system:TABLE_REVIEW,key:parsed.digest+'/'+script.digest.slice(7)},{system:TABLE_CONFIG,key:config.digest},
    ...['table-step-1-line-1','table-step-2-line-2'].map(key=>({system:TABLE_ASSERTION,key})),
  ]};
  const gate:QualityGatePolicy={schemaVersion:1,kind:'QualityGatePolicy',id:'gate-fixture',version:1,title:'内存契约',
    rules:[{id:'no-failure',type:'status-limit',level:'blocking',params:{status:'Failed',max:0}}],origin,review:approve};
  const ref=(d:TestCase|QualityGatePolicy)=>({id:d.id,version:d.version,digest:contentDigest({...d})});
  const run:TestRun={schemaVersion:1,kind:'TestRun',id:createAssetId('TestRun'),purpose:'formal',title:'内存契约',state:'completed',
    createdAt:at,startedAt:at,finishedAt:at,recordedBy:actor,trigger:{type:'manual',by:actor},
    environment:{id:'local'},configurations:[{id:'desktop',browser:{name:'chromium'},viewport:{width:1440,height:900}},{id:'mobile',browser:{name:'chromium'},viewport:{width:390,height:844}}],
    plan:[{testCase:ref(c),configurations:['desktop','mobile']}], baseline:{qualityGatePolicy:ref(gate)},
    execution:{engine:{name:'playwright',version:'1.65.2'},scripts:[script,config]}};
  const exe=(setup:string,covered:string[]):ExecutionRecord=>({schemaVersion:1,kind:'ExecutionRecord',id:createAssetId('ExecutionRecord'),
    run:{id:run.id},testCase:ref(c),configuration:setup,status:'Passed',executedBy:actor,recordedAt:at,startedAt:at,finishedAt:at,
    attempts:[{number:1,startedAt:at,finishedAt:at,status:'Passed',steps:[{title:'合成断言',id:'s1',status:'Passed',assertions:covered.map((description,i)=>({
      id:'a'+(i+1),description,expected:'合成预期',actual:'合成观测',passed:true}))}]}]});
  const all={[run.id+'.json']:run,'snapshot/case.json':c,'snapshot/gate.json':gate,
    'executions/desktop.json':exe('desktop',['table-step-1-line-1','table-step-2-line-2']),
    'executions/mobile.json':exe('mobile',['table-step-1-line-1'])};
  const scan=(a=all):AssetScan=>({mode:'collection',files:Object.keys(a).length,issues:[],
    entries:Object.entries(a).map(([path,d])=>({path,bytes:Buffer.from(JSON.stringify(d))}))});
  const result=assess(scan());
  expect(result.valid,JSON.stringify(result)).toBe(true);
  expect(result.gate.outcome).not.toBe('passed');
  if(result.valid)expect(result.gate.reasons).toContain('run:table-required-assertions');
  const csv=renderTableResults(scan(),intakeBytes);
  expect(csv.startsWith('\uFEFF')).toBe(true);
  expect(csv).toContain("'\x40合成");
  expect(csv).toContain('范围内通过');expect(csv).toContain('不可判定');
  expect(csv).toContain(run.id);expect(csv).toContain('390×844');
  expect(()=>renderTableResults(scan(),Buffer.concat([intakeBytes,Buffer.from(' ')]))).toThrow();
  expect(()=>renderTableResults(scan({...all,[run.id+'.json']:{...run,execution:{...run.execution!,scripts:[script]}}}),intakeBytes)).toThrow();
});
