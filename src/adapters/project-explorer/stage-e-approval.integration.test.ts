import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {expect,it} from 'vitest';
import {canonicalJson} from '../../core/assets/digest.js';
import {buildBlackboxGraph} from '../../core/project-blackbox-graph/index.js';
import {prepareExplorerCases} from '../../core/project-explorer/index.js';
import {prepareBusinessExpectation,prepareExpectationReview,verifyExpectationHistory} from '../../core/project-explorer/business-expectations.js';
import {mergeBusinessExpectations as merge} from '../../core/project-explorer/expectation-merge.js';

import {digestTableBytes} from '../../core/table-intake/review.js';
import {prepareProjectScope,projectScopeReviewMessage} from '../../core/project-scope-review/index.js';
import {inspectDeclarativePreflight} from '../../core/project-scope-review/declarative-preflight.js';

const common={routeId:'home',roleId:'reader',viewportId:'pc',regions:[],controls:['topic']};
const {checkpoint}=buildBlackboxGraph({version:1,targetId:'catalog',maxStates:3,maxSteps:2,
  observations:[{...common,facets:[]},{...common,facets:['expanded']}],actions:['expand-disclosure-topic']});
const stateId=checkpoint.states[0]!.stateId,graphId='sha256:'+'a'.repeat(64);
const grouping={version:1,features:[{moduleId:'catalog',featureId:'menu',anchors:[{stateId,controlId:'topic'}]}]};
const draft=prepareExplorerCases(Buffer.from(JSON.stringify({version:1,sourceId:'DOC-1',
  sources:[{id:'origin',kind:'observation',locator:'state:'+stateId,digest:graphId}],
  features:[{id:'menu',module:'catalog',title:'目录',sourceIds:['origin']}],
  claims:[{id:'show',featureId:'menu',subject:'目录',statement:'显示条目',sourceId:'origin'}],
  cases:[{id:'case-menu',featureId:'menu',title:'目录',testType:'ui',category:'functional',priority:'high',roleIds:['reader'],viewportIds:['pc'],
    steps:['first'].map(id=>({id,action:'检查'+id,claimId:'show'}))}]})),'2026-01-01T00:00:00Z');
const data={packet:draft.packet,basis:{kind:'state-graph',id:graphId},
  assets:draft.entries.map(e=>({path:e.path,value:JSON.parse(Buffer.from(e.bytes).toString()) as unknown}))};
const packet={id:'sha256:'+createHash('sha256').update(canonicalJson({version:1,kind:'packet',data})+'\n').digest('hex'),data};
const keys=generateKeyPairSync('ed25519');
function proof(step:string,id:string,text:string,action='confirm',projectId='catalog',pair=keys){
  const trust={reviewerId:'reviewer',publicKeyPem:pair.publicKey.export({format:'pem',type:'spki'}).toString()};
  const asset=prepareBusinessExpectation(checkpoint,graphId,grouping,{expectationId:id,caseId:'case-menu',moduleId:'catalog',featureId:'menu',
    edgeIndex:0,projectId,inference:text},{packet,stepId:step});
  const decision={action,text,sourceRef:'review'};
  const p=prepareExpectationReview(asset,[],decision,trust.reviewerId,100,500,'1'.repeat(32));
  const history=[{decision,receipt:{...p.message,signature:sign(null,Buffer.from(p.signingBytesBase64,'base64'),pair.privateKey).toString('base64url')}}];
  const head=verifyExpectationHistory(asset,history,trust,120).headDigest;
  return {asset,history,trust,head};
}
const packetId=packet.id,pair=generateKeyPairSync('ed25519'),trust={key:pair.publicKey,reviewerId:'operator'};
const scope=prepareProjectScope(packetId,['case-menu','two'],{includedCases:['case-menu'],excludedCases:['two'],roles:['reader','admin'],targets:['catalog','other'],
  operations:['assert'],forbiddenOperations:[],stopConditions:['before-write'],evidence:[],maxOperations:2,maxDurationMs:450});
const msg=projectScopeReviewMessage(scope,'operator',100,200,'b'.repeat(32));
const receipt=Buffer.from(JSON.stringify({...msg,signature:sign(null,Buffer.from(canonicalJson(msg)),pair.privateKey).toString('base64url')}));
const m=merge(packet,[proof('first','exp-a','显示目录'),proof('first','exp-b','显示目录')],150);
import {prepareAssertionSemantics,verifyAssertionSemantics} from '../../core/project-explorer/assertion-semantics.js';
import {prepareStageEApproval,verifyStageEApproval,prepareStageEEngineeringPermit,verifyStageEEngineeringPermit,stageEEngineeringConsumptionKey} from '../../core/project-scope-review/stage-e-approval.js';
import {consumeStageEEngineeringPermit} from './stage-e-permit-ledger.js';
import {mkdtemp,realpath,rm,chmod} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const aa={id:'field-required',stepId:'first',kind:'required',expected:true,label:'标题'};
const raw=Buffer.from(JSON.stringify({version:2,packetId,mergeDigest:m.mergeDigest,caseId:'case-menu',caseVersion:m.caseDraft.version,
  targetId:'catalog',roleId:'reader',viewportId:'pc',maxOperations:1,maxDurationMs:200,evidence:[],stopConditions:['before-write'],assertions:[aa]}));
const map={version:1,steps:m.bindings.map(b=>({stepId:b.stepId,expectationId:b.expectationId,uncovered:[],
  assertions:[{id:aa.id,kind:aa.kind,expected:aa.expected,label:aa.label,rationale:'人工检查必填属性'}]}))};
function identity(reviewerId:string){
  const {privateKey,publicKey}=generateKeyPairSync('ed25519');
  return {principal:{reviewerId,publicKeyPem:publicKey.export({format:'pem',type:'spki'}).toString()},
    attest:(material:{signingBytesBase64:string})=>sign(null,Buffer.from(material.signingBytesBase64,'base64'),privateKey).toString('base64url')};
}
const b=identity('semantics'),e=identity('admission'),k=identity('permit');
const bs=prepareAssertionSemantics(m,raw,map,'semantics',100,190,'c'.repeat(32));
const br=verifyAssertionSemantics(m,raw,map,{...bs.message,signature:b.attest(bs)},b.principal,150);
const pf=inspectDeclarativePreflight(scope,receipt,trust,raw,digestTableBytes(raw),m,150);
const w={issuedAtMs:140,expiresAtMs:180,nonce:'d'.repeat(32)},executor=digestTableBytes(Buffer.from('本机合成适配器'));
const args=[pf,br,executor,e.principal,w] as const;
function approved(){const msg=prepareStageEApproval(...args,150);return verifyStageEApproval(...args,e.attest(msg),150);}
it('现场复核 B/C 和独立 E 签署，只准入不授权；拒绝投影、漂移、旧时点、过期上游、复用身份',()=>{
  const ap=approved();
  expect(ap).toMatchObject({planDigest:digestTableBytes(raw),semanticsDigest:br.semanticsDigest,preflightDigest:pf.preflightDigest,
    executorDigest:executor,executed:false,executionAuthorized:false,evidenceAuthorized:false});
  const sameB=prepareAssertionSemantics(m,raw,map,'operator',100,190,'e'.repeat(32));
  const aliasB=verifyAssertionSemantics(m,raw,map,{...sameB.message,signature:b.attest(sameB)},{...b.principal,reviewerId:'operator'},150);
  expect(()=>prepareStageEApproval(pf,aliasB,executor,e.principal,w,150)).toThrow('independence');
  const sameSigner={...b.principal,publicKeyPem:pair.publicKey.export({format:'pem',type:'spki'}).toString()};
  const reused=verifyAssertionSemantics(m,raw,map,{...bs.message,signature:sign(null,Buffer.from(bs.signingBytesBase64,'base64'),pair.privateKey).toString('base64url')},sameSigner,150);
  expect(()=>prepareStageEApproval(pf,reused,executor,e.principal,w,150)).toThrow('independence');
  const sig=e.attest(prepareStageEApproval(...args,150));
  expect(()=>verifyStageEApproval(structuredClone(pf),br,executor,e.principal,w,sig,150)).toThrow('live-proof');
  expect(()=>verifyStageEApproval(pf,structuredClone(br),executor,e.principal,w,sig,150)).toThrow('live-proof');
  expect(()=>verifyStageEApproval(...args,sig,151)).toThrow('binding');
  expect(()=>verifyStageEApproval(pf,br,graphId,e.principal,w,sig,150)).toThrow('signature');
  expect(()=>prepareStageEApproval(pf,br,executor,{...b.principal,reviewerId:'alias'},w,150)).toThrow('independence');
  expect(()=>prepareStageEApproval(pf,br,executor,{...e.principal,reviewerId:'operator'},w,150)).toThrow('independence');
  expect(()=>prepareStageEApproval(pf,br,executor,e.principal,{...w,expiresAtMs:191},150)).toThrow('upstream-expiry');
  expect(()=>prepareStageEEngineeringPermit(structuredClone(ap),k.principal,w,150)).toThrow('live-approval');
  expect(()=>verifyStageEEngineeringPermit(ap,k.principal,w,sig,150)).toThrow('signature');
});
it.skipIf(typeof process.getuid!=='function')('不派发运行；一次性占位跨并发与再次签发均阻断，临界过期和不安全目录拒绝',async()=>{
  const ap=approved(),kw={...w,nonce:'f'.repeat(32)};
  const permit=(window=kw)=>verifyStageEEngineeringPermit(ap,k.principal,window,k.attest(prepareStageEEngineeringPermit(ap,k.principal,window,150)),150);
  const p=permit(),dir=await realpath(await mkdtemp(join(tmpdir(),'testops-stage-e-')));
  try{
    await chmod(dir,0o755);await expect(consumeStageEEngineeringPermit(dir,p,151)).rejects.toThrow('private');await chmod(dir,0o700);
    expect(()=>stageEEngineeringConsumptionKey(p,180)).toThrow('permit');
    const results=await Promise.allSettled([consumeStageEEngineeringPermit(dir,p,151),consumeStageEEngineeringPermit(dir,p,151)]);
    expect(results.filter(x=>x.status==='fulfilled')).toHaveLength(1);expect(results.filter(x=>x.status==='rejected')).toHaveLength(1);
    await expect(consumeStageEEngineeringPermit(dir,permit({...kw,nonce:'g'.repeat(32)}),152)).rejects.toThrow('EEXIST');
  }finally{await rm(dir,{recursive:true,force:true});}
});

it('合成运行许可签发者与 D/B/E 分离，复制的审批、过期及 V2 非操作计划均拒绝派发',async()=>{
  const {assertLiveIndependentDispatchApproval}=await import('../../core/project-scope-review/stage-e-approval.js');
  const {isReviewedDispatchResult,prepareSyntheticDispatchPermit}=await import('../playwright/reviewed-dispatch.js');
  const a=approved();
  expect(()=>assertLiveIndependentDispatchApproval({...a},k.principal,151)).toThrow('live-approval');
  expect(()=>assertLiveIndependentDispatchApproval(a,k.principal,180)).toThrow('live-approval');
  expect(()=>assertLiveIndependentDispatchApproval(a,e.principal,151)).toThrow('independence');
  expect(()=>assertLiveIndependentDispatchApproval(a,b.principal,151)).toThrow('independence');
  const dPem=pair.publicKey.export({format:'pem',type:'spki'}).toString();
  expect(()=>assertLiveIndependentDispatchApproval(a,{reviewerId:'alias',publicKeyPem:dPem},151)).toThrow('independence');
  expect(assertLiveIndependentDispatchApproval(a,k.principal,151).reviewerId).toBe(k.principal.reviewerId);
  expect(isReviewedDispatchResult({runId:'run-false',assertions:[],passed:true})).toBe(false);
  const spec={mode:'normal' as const,runId:'not-a-real-run',contextDigest:executor,evidencePolicyDigest:executor,ledgerDirectory:'/private/tmp'};
  expect(()=>prepareSyntheticDispatchPermit(a,raw,spec,k.principal,w,151)).toThrow('plan-scope');
  expect(()=>prepareSyntheticDispatchPermit(a,Buffer.concat([raw,Buffer.from(' ')]),spec,k.principal,w,151)).toThrow('plan-bytes');
});
