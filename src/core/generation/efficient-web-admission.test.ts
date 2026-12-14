import {generateKeyPairSync,createHash,sign} from 'node:crypto';
import {expect,it} from 'vitest';
import {prepareEfficientWebAdmissionV2 as prepare,verifyEfficientWebAdmissionV2 as verify} from './efficient-web-admission.js';

const docs=[{source:'PRD',bytes:Buffer.from('AC1 申请人应可见')}] as const;
const digest='sha256:'+createHash('sha256').update(docs[0].bytes).digest('hex');
const target={by:'label',name:'申请人'};
const plan={version:1,caseId:'demo',steps:[{op:'navigate',path:'/booking'},
  {op:'expect-visible',target,expected:true,source:'PRD',ref:'AC1',digest}]};
const scope=Buffer.from(JSON.stringify({version:2,profile:'synthetic-readonly',target:'http://127.0.0.1:8192/',
  browser:'chromium',viewport:'1280x720',evidence:'none',steps:[
    {step:1,op:'navigate',path:'/booking',effect:'local-navigation'},{step:2,op:'expect-visible',target,effect:'observe'}]}));
const binding={projectId:'pilot',runId:'run-1',fixtureDigest:digest,executorDigest:digest,isolationDigest:digest,
  evidencePolicyDigest:digest,nonce:'a'.repeat(64),notBeforeMs:1000,expiresMs:4000,timeoutMs:1000,maxRequests:3};
const a=generateKeyPairSync('ed25519'), b=generateKeyPairSync('ed25519');
const pins={reviewer:{author:'alice',key:a.publicKey},authorizer:{author:'bob',key:b.publicKey}};
function setup(){
  const packet=prepare(plan,scope,docs,binding,pins);
  const signatures={reviewer:sign(null,packet.reviewerMessage,a.privateKey),authorizer:sign(null,packet.authorizerMessage,b.privateKey)};
  return {packet,signatures};
}
it('独立双签只形成候选；同一项目运行不能借新随机数改变消费身份',()=>{
  const {packet,signatures}=setup();
  expect(verify(plan,scope,docs,binding,pins,signatures,3000)).toMatchObject({executionAllowed:false,consumed:false,evidenceAuthorized:false});
  const next=prepare(plan,scope,docs,{...binding,nonce:'b'.repeat(64)},pins);
  expect(next.packageKey).not.toBe(packet.packageKey);
  expect(next.replayKey).toBe(packet.replayKey);
});
it('拒绝密钥复用、同人、签名上下文错配及自签替代',()=>{
  const {packet,signatures}=setup();
  for(const authorizer of [{author:'alice',key:b.publicKey},{author:'bob',key:a.publicKey}]){
    expect(()=>prepare(plan,scope,docs,binding,{...pins,authorizer})).toThrow();
  }
  for(const reviewer of [sign(null,packet.authorizerMessage,a.privateKey),sign(null,packet.reviewerMessage,generateKeyPairSync('ed25519').privateKey)]){
    expect(()=>verify(plan,scope,docs,binding,pins,{...signatures,reviewer},1000)).toThrow();
  }
});
it('材料、时窗、预算、隔离、资源及执行器必须逐一匹配',()=>{
  const {signatures}=setup();
  for(const now of [999,3001,NaN])expect(()=>verify(plan,scope,docs,binding,pins,signatures,now)).toThrow();
  for(const key of Object.keys(binding) as (keyof typeof binding)[]){
    const value=binding[key];
    const changed=typeof value==='number'?value+1:key.endsWith('Digest')?'sha256:'+'f'.repeat(64):value+'z';
    expect(()=>verify(plan,scope,docs,{...binding,[key]:changed},pins,signatures,1500)).toThrow();
  }
  expect(()=>verify(plan,Buffer.concat([scope,Buffer.from(' ')]),docs,binding,pins,signatures,1500)).toThrow();
  expect(()=>verify(plan,scope,[],binding,pins,signatures,1500)).toThrow();
});
