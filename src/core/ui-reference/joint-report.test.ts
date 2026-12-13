import {expect,it} from 'vitest';
import {canonicalJson,createAssetId} from '../assets/index.js';
import {digestTableBytes} from '../table-intake/review.js';
import {prepareJointEvidenceReport,renderJointEvidenceReport} from './joint-report.js';

const S='sha256:'+'1'.repeat(64);
const bytes=(x:unknown)=>Buffer.from(canonicalJson(x)+'\n');
function examples(){
  const nativeRun=createAssetId('TestRun'),uiRun=createAssetId('TestRun');
  const native={version:1,kind:'reviewed-synthetic-batch-report',batchId:'joined-review-fixture',ledgerHead:S,gate:'passed',
    budget:{consumedCases:1,remainingCases:0,consumedUnits:1,remainingUnits:0},
    cases:[{caseId:'tc-join-report',caseVersion:1,planDigest:S,status:'Passed',reason:'passed',reservedRunId:nativeRun,
      runId:nativeRun,caseGate:'passed',evidenceId:createAssetId('Evidence'),evidenceDigest:S,candidateIds:[],
      browser:'chromium-lab',viewport:'1440x900',assertions:[{stepId:'read',step:'确认状态',expectations:'获准合成值',
        id:'ready',kind:'visible',expected:true,actual:true,passed:true,observedAt:'2026-01-01T00:00:00.000Z'}]}]};
  const observation={protocol:'ui-fidelity-observation/v1',runId:uiRun,context:{render:{width:768,height:1024,dpr:1,browser:'Chrome fixture',state:'ready',language:'zh-CN'}},
    values:[{actualId:'panel',metric:'width',actual:99}]};
  const ui={version:1,kind:'synthetic-ui-fidelity-report',formalGate:false,nativeRunStore:false,mode:'fault',viewport:'tablet',
    observationSessionId:uiRun,actualSourceDigest:S,observation,comparison:{formalGate:false,status:'failed',referenceReview:'approved',runId:uiRun,
      referenceRevision:'r1',referenceId:'ref-lab',referenceDigest:S,evidenceDigest:digestTableBytes(Buffer.from(canonicalJson(observation))),
      findings:[{component:'<panel>',actualId:'panel',metric:'width',expected:100,actual:99,tolerance:0,unit:'css-px',
        severity:'major',outcome:'different',reviewRequired:false}]}};
  return {native,ui};
}
const joined=(native:unknown,ui:unknown)=>{const n=bytes(native),u=bytes(ui);
  return prepareJointEvidenceReport(n,u,{nativeDigest:digestTableBytes(n),uiDigest:digestTableBytes(u),reviewerId:'reviewer'});};
it('联合报告保留真实业务结论和单列工程 UI 差异，不认定同一 Run 或通过',()=>{
  const f=examples(),x=joined(f.native,f.ui);
  expect(x.report.gate).toEqual({nativeRecordedOutcome:'passed',uiFormalOutcome:'not-run',combinedFormalOutcome:'not-computed'});
  expect(x.report.link.sameTargetProven).toBe(false);
  expect(x.report.ui.status).toBe('failed');
  expect(x.report.ui.findings).toHaveLength(1);
  expect(renderJointEvidenceReport(x.report,'html').toString()).toContain('&lt;panel&gt;');
  expect(renderJointEvidenceReport(x.report,'csv').toString()).toContain('UI 工程差异');
  expect(renderJointEvidenceReport(x.report,'xlsx').subarray(0,2).toString()).toBe('PK');
});
it('新算文件摘要也不能掩盖观测摘要漂移、错误判定或伪造正式 UI 门禁',()=>{
  const f=examples();
  expect(()=>joined(f.native,{...f.ui,formalGate:true})).toThrow();
  expect(()=>joined(f.native,{...f.ui,comparison:{...f.ui.comparison,status:'passed'}})).toThrow();
  expect(()=>joined(f.native,{...f.ui,observation:{...f.ui.observation,values:[{actualId:'panel',metric:'width',actual:100}]}})).toThrow();
  expect(()=>prepareJointEvidenceReport(bytes(f.native),bytes(f.ui),{nativeDigest:S,uiDigest:S,reviewerId:'reviewer'})).toThrow();
});
