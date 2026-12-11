import { contentDigest,createAssetId,type AssetScan,type ExecutionRecord,type TestCase,type TestRun,type QualityGatePolicy } from '../assets/index.js';
import { prepareTableCases,readCsv } from '../table-intake/index.js';
import { digestTableBytes,parseIntakeManifest,TABLE_ASSERTION,TABLE_CONFIG,TABLE_REVIEW } from '../table-intake/review.js';
import { projectBatchResults,renderBatchResultsCsv,renderBatchResultsXlsx } from './index.js';
import { expect,it } from 'vitest';
// 用独立内存资产构造缺证据和缺断言；不创建正式运行或读取历史记录。
function fixture(sheet='CSV'){
  const at='2026-12-11T00:00:00Z', actor={type:'program' as const,id:'fixture'};
  const source=Buffer.from('编号,标题,步骤,预期\n@合成,目录,"打开\n选中\n发送","可见\n正确名称\n已发送"\n');
  const m=Buffer.from(JSON.stringify({version:1,sourceId:'contract',sheet,headerRow:1,
    columns:{caseId:'编号',title:'标题',steps:'步骤',expected:'预期'},scope:{description:'审核样例',stopCondition:'确认名称',
      excludedActions:['发送'],rows:[{row:2,throughStep:2,expectedByStep:[{step:1,line:1},{step:2,line:2}]}]}}));
  const intake=prepareTableCases(source,m,[{...readCsv(source),name:sheet}],at);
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
  const binding={batchId:'batch-r',sourceSha256:parsed.source.sha256,manifestDigests:[parsed.digest],
    cases:[{caseId:c.id,runId:run.id,configurations:['desktop','mobile']}]};
  return {binding,run,intakeBytes,scan,all,parsed,c};
}
it('关联正式快照，分别保留原预期、末轮观测、排除动作和未映射项',()=>{
  const f=fixture(), result=projectBatchResults(f.binding,[f.intakeBytes],[f.scan()]);
  expect(result).toMatchObject({gate:'blocked',requiredSlots:4,observedSlots:3,executed:1,included:1,pendingReview:2});
  expect(result.caseRows).toMatchObject([{status:'Blocked'}]);
  expect(result.rows.filter(r=>r.status==='范围排除')).toHaveLength(2);
  expect(result.rows.find(r=>r.configuration==='mobile'&&r.key==='table-step-2-line-2')).toMatchObject({status:'未观测',expected:'正确名称',actual:''});
  expect(result.rows.find(r=>r.status==='Passed')).toMatchObject({checkedExpected:'合成预期',actual:'合成观测',runId:f.run.id});
  expect(renderBatchResultsCsv(result)).toContain("'@合成");
  expect(renderBatchResultsXlsx(result).subarray(0,2).toString()).toBe('PK');
});
it('未执行用例不从其他视口和先前运行补通过',()=>{
  const f=fixture(), binding={...f.binding,cases:f.binding.cases.map(c=>({...c,runId:null}))};
  const r=projectBatchResults(binding,[f.intakeBytes],[]);
  expect(r).toMatchObject({gate:'blocked',executed:0,observedSlots:0,caseRows:[{status:'Not Run'}]});
  expect(()=>projectBatchResults(binding,[f.intakeBytes],[f.scan()])).toThrow();
});
it('拒绝遗漏用例、清单漂移、错配置、重复或未绑定的运行',()=>{
  const f=fixture();
  for(const b of [{...f.binding,cases:[]},{...f.binding,manifestDigests:['sha256:'+'0'.repeat(64)]},
    {...f.binding,cases:f.binding.cases.map(c=>({...c,configurations:['desktop']}))},
    {...f.binding,cases:f.binding.cases.map(c=>({...c,runId:'other'}))}])
    expect(()=>projectBatchResults(b,[f.intakeBytes],[f.scan()])).toThrow();
  expect(()=>projectBatchResults(f.binding,[f.intakeBytes],[f.scan(),f.scan()])).toThrow();
});

it('两张表同原编号分别关联运行及缺失观测，不因首项通过宣布全表通过',()=>{
  const f=fixture('资料'),g=fixture('审计');
  const binding={...f.binding,manifestDigests:[...f.binding.manifestDigests,...g.binding.manifestDigests],cases:[...f.binding.cases,...g.binding.cases]};
  const r=projectBatchResults(binding,[f.intakeBytes,g.intakeBytes],[g.scan(),f.scan()]);
  expect(r).toMatchObject({originalInMappedSheets:2,included:2,executed:2,requiredSlots:8,observedSlots:6,gate:'blocked'});
  expect(new Set(r.rows.map(x=>x.runId))).toEqual(new Set([f.run.id,g.run.id]));
  expect(()=>projectBatchResults(binding,[g.intakeBytes,f.intakeBytes],[g.scan(),f.scan()])).toThrow();
});
it('仅明确排除的未映射原预期免于待确认，不能排除已经绑定的断言',()=>{
  const f=fixture(), bind=(lines:number[])=>({...f.binding,cases:f.binding.cases.map(c=>({...c,excludedExpectedLines:lines}))});
  const r=projectBatchResults(bind([3]),[f.intakeBytes],[f.scan()]);
  expect(r.pendingReview).toBe(0);
  expect(r.rows.find(x=>x.expected==='已发送')?.status).toBe('范围排除');
  for(const lines of [[1],[3,3],[22]])expect(()=>projectBatchResults(bind(lines),[f.intakeBytes],[f.scan()])).toThrow();
});
it('账本的依赖阻塞和未知结果不同于业务失败，安全状态未知阻断门禁',()=>{
  const f=fixture();
  for(const [why,status] of [['dependency-blocked','Blocked'],['indeterminate','Error'],['pending','Not Run']] as const){
    const binding={...f.binding,cases:f.binding.cases.map(c=>({...c,runId:null,unstarted:why}))};
    const r=projectBatchResults(binding,[f.intakeBytes],[]);
    expect(r.caseRows[0]).toMatchObject({status,executed:false});expect(r.reasons).toContain('batch-safety-not-cleared');
  }
});
it('仅同一批次全部配置、受审断言、原生门禁和证据均满足时可放行；额外证据会阻断',()=>{
  const f=fixture(), binding={...f.binding,safety:'clear' as const,cases:f.binding.cases.map(c=>({...c,excludedExpectedLines:[3]}))};
  const facts=f.scan(), get=(path:string)=>facts.entries.find(e=>e.path===path)!;
  const mobile=JSON.parse(Buffer.from(get('executions/mobile.json').bytes).toString()) as ExecutionRecord;
  const desktop=JSON.parse(Buffer.from(get('executions/desktop.json').bytes).toString()) as ExecutionRecord;
  mobile.attempts[0]!.steps[0]!.assertions=desktop.attempts[0]!.steps[0]!.assertions!;
  const encode=(v:unknown)=>Buffer.from(JSON.stringify(v));
  const receipt=encode({version:1,runId:f.run.id}), payload=encode({fixture:true}), at=f.run.createdAt;
  const file=(path:string,bytes:Uint8Array)=>({path,size:bytes.length,digest:digestTableBytes(bytes)});
  const envelope=file('table-core-binding.txt',receipt);
  const run={...f.run,labels:['supervised-table-core'],execution:{...f.run.execution,engine:{name:'playwright-core',version:'1.65.2'},scripts:[...f.run.execution!.scripts!,envelope]}};
  const docs=facts.entries.map(e=>e.path===f.run.id+'.json'?{...e,bytes:encode(run)}:e.path==='executions/mobile.json'?{...e,bytes:encode(mobile)}:e);
  const artifactDigests=new Map([[envelope.path,envelope]]);
  const makeEvidence=(e:ExecutionRecord)=>{
    const id=createAssetId('Evidence'),path='artifacts/'+id+'.json',pin=file(path,payload);
    artifactDigests.set(path,pin);
    return {schemaVersion:1,kind:'Evidence',id,run:{id:run.id},execution:{id:e.id},attempt:1,createdAt:at,recordedBy:run.recordedBy,
      type:'other',nature:'derived',description:'Playwright 附件 table-observation（已按规则脱敏）',location:{path},
      mediaType:'application/json',size:pin.size,digest:pin.digest,redaction:{status:'redacted',method:'fixture'},classification:'confidential'};
  };
  for(const e of [desktop,mobile]){const evidence=makeEvidence(e);docs.push({path:'evidence/'+evidence.id+'.json',bytes:encode(evidence)});}
  const scan=():AssetScan=>({mode:'collection',entries:docs,files:docs.length,issues:[],inspectArtifact:(_run,where)=>{
    const pin=artifactDigests.get(where);
    return pin?{status:'file',size:pin.size,digest:pin.digest}:{status:'missing'};
  }});
  const ok=projectBatchResults(binding,[f.intakeBytes],[scan()]);
  expect(ok.reasons).toEqual([]);
  expect(ok).toMatchObject({gate:'passed',observedSlots:4,evidence:{checkedRuns:1,passedRuns:1},caseRows:[{status:'Passed'}]});
  const extra=makeEvidence(mobile);
  docs.push({path:'evidence/'+extra.id+'.json',bytes:encode({...extra,execution:undefined,attempt:undefined})});
  expect(projectBatchResults(binding,[f.intakeBytes],[scan()]).reasons).toContain(f.c.id+':strict-evidence-unverified');
});
