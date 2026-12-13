import {expect,it} from 'vitest';
import {createAssetId} from '../assets/index.js';
import {renderNativeJointAssessment} from './native-joint-report.js';
import {assessNativeJointBatch,jointAdmissionDigest,type JointAdmission,type JointContext,type NativeJointReadback} from './native-joint-gate.js';

const H='sha256:'+'a'.repeat(64);
function fixture(){
  const context:JointContext={project:'sample',application:'staff',environment:'local-fixture',buildDigest:H,targetDigest:H,
    actorRole:'guest',page:'directory',state:'search-results',browser:'chromium-fixture',width:1280,height:720,dpr:1};
  const admission:JointAdmission={version:1,kind:'same-source-joint-admission',batchId:'batch-local',context,cases:(['business','ui'] as const).map(lane=>({
    lane,caseId:'tc-test-'+lane,caseVersion:1,assetDigest:H,planDigest:H,runId:createAssetId('TestRun'),requiredAssertions:['required-one','required-two'],
  }))};
  const readbacks=admission.cases.map((c):NativeJointReadback=>{
    const evidence={id:createAssetId('Evidence'),digest:H};
    return {batchId:admission.batchId,context,lane:c.lane,caseId:c.caseId,caseVersion:c.caseVersion,assetDigest:c.assetDigest,
      planDigest:c.planDigest,runId:c.runId,status:'Passed',nativeGate:'passed',nativeDigest:H,evidence:[evidence],
      assertions:c.requiredAssertions.map(id=>({id,status:'Passed',evidenceId:evidence.id}))};
  });
  const run=(result:readonly (NativeJointReadback|null)[])=>assessNativeJointBatch(admission,jointAdmissionDigest(admission),
    c=>Promise.resolve(result[admission.cases.findIndex(row=>row.caseId===c.caseId)]??null));
  return {admission,readbacks,run};
}

it('两个独立原生回读均齐全才通过同源联合门禁',async()=>{
  const {run,readbacks}=fixture();
  const all=await run(readbacks);
  expect(all.gate).toEqual({business:'passed',ui:'passed',combined:'passed'});
  expect(all.rows.map(r=>r.requiredAssertions)).toEqual([2,2]);
  const missing=await run([readbacks[0]!,null]);
  expect(missing.gate).toEqual({business:'passed',ui:'blocked',combined:'blocked'});
  expect(missing.rows[1]?.status).toBe('Not Run');
  expect(missing.rows[1]?.requiredAssertions).toBe(2);
});

it.each(['Failed','Blocked','Skipped','Not Run','Flaky','Error'] as const)('UI 的 %s 不能被业务通过覆盖',async status=>{
  const {run,readbacks:[business,ui]}=fixture();
  const result=await run([business!,{...ui!,status,nativeGate:'blocked'}]);
  expect(result.gate).toEqual({business:'passed',ui:'blocked',combined:'blocked'});
  expect(result.rows[1]?.status).toBe(status);
});

it('业务失败独立阻断；漏断言或漏证据不能放行，即使原生状态自称通过',async()=>{
  const {run,readbacks:[business,ui]}=fixture();
  expect((await run([{...business!,status:'Failed',nativeGate:'blocked'},ui!])).gate).
    toEqual({business:'blocked',ui:'passed',combined:'blocked'});
  expect((await run([business!,{...ui!,assertions:ui!.assertions.slice(0,1)}])).gate.combined).toBe('blocked');
  expect((await run([business!,{...ui!,evidence:[],assertions:ui!.assertions.map(a=>({...a,evidenceId:null}))}])).gate.combined).toBe('blocked');
});

it('拒绝跨批次、来源或页面混搭、替换 Run、重复证据及未钉扎清单',async()=>{
  const {run,admission,readbacks:[business,ui]}=fixture();
  for(const changed of [
    {...ui!,batchId:'different'},
    {...ui!,context:{...ui!.context,targetDigest:'sha256:'+'b'.repeat(64)}},
    {...ui!,context:{...ui!.context,state:'other'}},
    {...ui!,context:{...ui!.context,width:390}},
    {...ui!,runId:createAssetId('TestRun')},
    {...ui!,evidence:business!.evidence,assertions:ui!.assertions.map(a=>({...a,evidenceId:business!.evidence[0]!.id}))},
  ])await expect(run([business!,changed])).rejects.toThrow('native-joint-admission-rejected');
  let calls=0;
  await expect(assessNativeJointBatch(admission,H,()=>{calls++;return Promise.resolve(null);})).rejects.toThrow();
  expect(calls).toBe(0);
});

it('回读器改动传入参数不会覆盖受信范围或后续用例',async()=>{
  const {admission,readbacks}=fixture();
  const x=await assessNativeJointBatch(admission,jointAdmissionDigest(admission),(c,b)=>{
    const found=readbacks.find(r=>r.runId===c.runId)!;
    Object.assign(b.context,{page:'altered'});Object.assign(c,{runId:createAssetId('TestRun')});return Promise.resolve(found);
  });
  expect(x.context.page).toBe('directory');
  expect(x.gate.combined).toBe('passed');
});

it('四格式共享已核实断言与未运行分母，不用业务通过覆盖 UI 缺项',async()=>{
  const {run,readbacks:[business]}=fixture();
  const a=await run([business!,null]);
  expect(a.rows[0]?.assertions[0]).toMatchObject({id:'required-one',status:'Passed',
    evidenceId:business?.evidence[0]?.id,evidenceDigest:H});
  expect(a.rows[1]?.assertions).toEqual(['required-one','required-two'].map(id=>({id,status:'Not Run',evidenceId:null,evidenceDigest:null})));
  const json=renderNativeJointAssessment(a,'json').toString();
  expect(JSON.parse(json)).toMatchObject({kind:'native-joint-assessment',gate:{business:'passed',ui:'blocked',combined:'blocked'},
    productionTrustEstablished:false,updatesHistoricalGates:false,replayAllowed:false});
  const html=renderNativeJointAssessment(a,'html').toString(),csv=renderNativeJointAssessment(a,'csv').toString(),xlsx=renderNativeJointAssessment(a,'xlsx');
  expect(html).toContain('Not Run');expect(html).toContain(H);
  expect(csv).toContain('证据摘要');expect(csv).toContain('Not Run');
  expect(xlsx.subarray(0,2).toString()).toBe('PK');expect(xlsx.includes(Buffer.from('Not Run'))).toBe(true);
});
