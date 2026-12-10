import { expect,it } from 'vitest';
import { makeWebFormalBinding } from './web-formal-binding.js';
import { verifyWebRoundApproval,type WebRoundApproval } from './web-round-authorization.js';

const digest='sha256:'+'a'.repeat(64);
const binding=makeWebFormalBinding(Buffer.from(JSON.stringify({planVersion:1,fixture:'profile-v1',steps:[{op:'expect-text',role:'status',text:'Ready'}]})),{
  target:'http://127.0.0.1:4173/profile',viewports:['375x900','1280x900'],caseRef:{id:'tc-profile',version:1,digest},
  gateRef:{id:'gate-web',version:1,digest},playwrightVersion:'1.65.2',runnerDigest:digest,timeoutMs:90000,
  rounds:3,evidence:'failure-screenshot',actorApprovedOperations:['navigation'],
});
const approved:WebRoundApproval={version:1,approvalId:'individualproof123456789',approvedAt:'2026-12-10T00:00:00.000Z',
  expiresAt:'2026-12-10T00:30:00.000Z',fixtureDigest:digest,destinationDigest:digest,scope:{target:binding.target,executionDigest:binding.executionDigest,reviewDigest:binding.reviewDigest,
    caseRef:binding.caseRef,gateRef:binding.gateRef,configurations:binding.configurations,budget:binding.budget,evidence:binding.evidence,evidencePolicyDigest:binding.evidencePolicyDigest,
    actorApprovedOperations:binding.actorApprovedOperations}};
const now=Date.parse('2026-12-10T00:10:00.000Z');
const input={binding,round:1,now,fixtureDigest:digest,destinationDigest:digest,approvalBytes:Buffer.from(JSON.stringify(approved))};
it('轮次键独立且有有效期，匹配材料也不自证授权',()=>{
  expect(verifyWebRoundApproval(input)).toMatchObject({roundKey:'individualproof123456789-r1',sourceAuthorityVerified:false,executionAuthorized:false});
  expect(verifyWebRoundApproval({...input,round:3}).roundKey).toBe('individualproof123456789-r3');
  expect(()=>verifyWebRoundApproval({...input,round:4})).toThrow();
  expect(()=>verifyWebRoundApproval({...input,now:Date.parse(approved.expiresAt)})).toThrow();
});
it('漂移、缺字段、重复键和审查回执不能当作审批',()=>{
  for (const value of [{...approved,scope:{...approved.scope,target:'http://127.0.0.1:4174/profile'}},
    {...approved,scope:{...approved.scope,evidence:'summary'}},{...approved,scope:{...approved.scope,evidencePolicyDigest:digest}},{...approved,scope:{...approved.scope,reviewDigest:'a'.repeat(64)}},
    {...approved,expiresAt:'2026-12-10T02:00:00.000Z'},{...approved,fixtureDigest:'bad'},{...approved,destinationDigest:'bad'},binding.review]) {
    expect(()=>verifyWebRoundApproval({...input,approvalBytes:Buffer.from(JSON.stringify(value))})).toThrow();
  }
  expect(()=>verifyWebRoundApproval({...input,approvalBytes:Buffer.from(JSON.stringify(approved).replace('{','{"version":1,'))})).toThrow();
});
