import { generateKeyPairSync, sign } from 'node:crypto';
import { expect, it } from 'vitest';
import { prepareTargetObservationApproval, verifyTargetObservationApproval } from './target-observation-approval.js';
const target={version:1,entry:'https://app.invalid/start',assetOrigins:[],apiOrigins:[],maxRequests:5,maxResponseBytes:512};
const now=1735689600000;
const proposal={version:1,target,projectId:'fixture',sessionId:'session',roleId:'reader',maxTotalBytes:1024,maxDurationMs:10000,
  validFrom:new Date(now).toISOString(),validUntil:new Date(now+3600000).toISOString()};
const policy={maxPages:2,maxStates:3,maxOperations:4};
const reviewer='independent',nonce='0'.repeat(32);
const prepare=()=>prepareTargetObservationApproval(proposal,policy,reviewer,now,now+15000,nonce);
const keys=generateKeyPairSync('ed25519');
const trust={reviewerId:reviewer,publicKeyPem:keys.publicKey.export({type:'spki',format:'pem'}).toString()};
const receipt=()=>{const r=prepare();return {...r.message,signature:sign(null,Buffer.from(r.signingBytesBase64,'base64'),keys.privateKey).toString('base64url')};};
it('工程审核身份真实签名且只证明指定目标、身份与观察预算，无网络或执行权',()=>{
  const r=receipt();
  expect(prepare().reviewText).toContain(target.entry);
  expect(verifyTargetObservationApproval(proposal,policy,r,trust,now)).toMatchObject({reviewStatus:'verified-observation-scope',
    status:'blocked-no-transport',networkRequests:0,grantConsumed:false,executionAuthorized:false,evidenceAuthorized:false,
    scope:{entry:target.entry,allowedActions:['observe-only'],observationKinds:['public-structure'],maxOperations:4}});
  expect(verifyTargetObservationApproval({...proposal,target:{...target,entry:'https://APP.invalid/start'}},policy,r,trust,now).message).toEqual(prepare().message);
});
it('签名的角色、项目、会话、目标、来源和任一预算不得替换',()=>{
  const r=receipt();
  for(const change of [{projectId:'other'},{sessionId:'new'},{roleId:'admin'},{target:{...target,entry:'https://app.invalid/change'}},
    {target:{...target,assetOrigins:['https://assets.invalid']}},{target:{...target,apiOrigins:['https://api.invalid']}},
    {target:{...target,maxRequests:4}},{maxTotalBytes:1000},{maxDurationMs:9000}]){
    expect(()=>verifyTargetObservationApproval({...proposal,...change},policy,r,trust,now)).toThrow();
  }
  for(const field of ['maxPages','maxStates','maxOperations'])expect(()=>verifyTargetObservationApproval(proposal,{...policy,[field]:1},r,trust,now)).toThrow();
});
it('独立目的、身份、时间窗、公钥及规范签名全部核对',()=>{
  const r=receipt(),other=generateKeyPairSync('ed25519').publicKey.export({type:'spki',format:'pem'}).toString();
  for(const change of [{purpose:'scope'},{reviewerId:'unknown'},{issuedAtMs:now-1},{expiresAtMs:now+16000},{nonce:'1'.repeat(32)},
    {signature:'x'.repeat(86)},{signature:r.signature+'='},{extra:true},{publicKeyPem:other}]){
    expect(()=>verifyTargetObservationApproval(proposal,policy,{...r,...change},trust,now)).toThrow();
  }
  for(const time of [now-1,now+15000,NaN])expect(()=>verifyTargetObservationApproval(proposal,policy,r,trust,time)).toThrow();
  expect(()=>verifyTargetObservationApproval(proposal,policy,r,{...trust,publicKeyPem:other},now)).toThrow();
});
it('不接受扩大操作、延长有效期、过大预算、零预算或私钥',()=>{
  for(const change of [{maxPages:0},{maxStates:129},{maxOperations:257},{allowedActions:['submit']}]){
    expect(()=>prepareTargetObservationApproval(proposal,{...policy,...change},reviewer,now,now+100,nonce)).toThrow();
  }
  expect(()=>prepareTargetObservationApproval(proposal,policy,reviewer,now,now+16*60*1000,nonce)).toThrow();
  expect(()=>prepareTargetObservationApproval(proposal,policy,reviewer,now-1,now+100,nonce)).toThrow();
  expect(()=>verifyTargetObservationApproval(proposal,policy,receipt(),{...trust,publicKeyPem:keys.privateKey.export({type:'pkcs8',format:'pem'}).toString()},now)).toThrow();
});
