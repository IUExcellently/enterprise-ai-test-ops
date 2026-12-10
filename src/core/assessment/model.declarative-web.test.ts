import { expect,it } from 'vitest';
import type { Evidence } from '../assets/index.js';
import { assessWebEvidence,type Row } from './model.js';

const run='run-synthetic',cfg=['web-375x812','web-1280x900'];
const row=(i:number,status:Row['status']):Row=>({caseId:'tc-synthetic',version:1,configuration:cfg[i]!,executionId:'exe-'+i,
  status,title:'合成用例',attempts:[{number:1,status,steps:[]}],evidence:[]});
const ev=(i:number,shot=false):Evidence=>({kind:'Evidence',schemaVersion:1,id:'ev-'+i+String(shot),
  run:{id:run},execution:{id:'exe-'+i},attempt:1,createdAt:'2026-12-10T00:00:00Z',recordedBy:{type:'program',id:'fixture'},
  digest:'sha256:'+'a'.repeat(64),classification:'confidential',location:{path:'artifacts/fixture'},size:50,
  ...(shot?{description:'Playwright 附件 approved-web-failure',mediaType:'image/png',type:'screenshot',nature:'raw',redaction:{status:'unredacted'}} as const:
    {description:'Playwright 附件 declarative-web-observations（已按规则脱敏）',mediaType:'application/json',type:'other',nature:'derived',redaction:{status:'redacted'}} as const)});
it('独立核对证据及结果：两视口都通过才可放行；已留证的失败也不放行',()=>{
  const attachments=[ev(0),ev(1)],passed=[row(0,'Passed'),row(1,'Passed')],failed=[row(0,'Failed'),row(1,'Passed')];
  expect(assessWebEvidence(run,cfg,passed,attachments)).toMatchObject({eligible:true,evidenceComplete:true});
  expect(assessWebEvidence(run,cfg,failed,[...attachments,ev(0,true)])).toMatchObject({eligible:false,evidenceComplete:true});
  const missing=assessWebEvidence(run,cfg,failed,attachments);
  expect(missing.evidenceComplete).toBe(false);expect(missing.claims[0]?.failureScreenshot).toBe('missing');
});
it('额外错挂观测、重试记录或原始状态与尝试不一致时证据不完整',()=>{
  const passed=[row(0,'Passed'),row(1,'Passed')],attachments=[ev(0),ev(1)];
  expect(assessWebEvidence(run,cfg,passed,[...attachments,{...ev(0),attempt:2}]).evidenceComplete).toBe(false);
  expect(assessWebEvidence(run,cfg,passed,[...attachments,ev(0,true)]).evidenceComplete).toBe(false);
  expect(assessWebEvidence(run,cfg,passed,[...attachments,{...ev(0),description:'未授权页面摘要',mediaType:'text/markdown'}]).evidenceComplete).toBe(false);
  for(const attempts of [[...passed[0]!.attempts,...passed[0]!.attempts],row(0,'Failed').attempts]){
    expect(assessWebEvidence(run,cfg,[{...passed[0]!,attempts},passed[1]!],attachments).evidenceComplete).toBe(false);
  }
});
