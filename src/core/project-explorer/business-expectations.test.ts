import {generateKeyPairSync,sign} from 'node:crypto';
import {expect,it} from 'vitest';
import {canonicalJson} from '../assets/digest.js';
import {buildBlackboxGraph} from '../project-blackbox-graph/index.js';
import {prepareBusinessExpectation,prepareExpectationReview,verifyExpectationHistory} from './business-expectations.js';

const fixture=buildBlackboxGraph({version:1,targetId:'catalog',maxStates:3,maxSteps:2,
  observations:[{routeId:'home',roleId:'reader',viewportId:'compact',regions:[],facets:[],controls:['topic']},
    {routeId:'detail',roleId:'reader',viewportId:'compact',regions:[],facets:['expanded'],controls:['topic','info']}],actions:['navigate-topic']});
const artifact='sha256:'+'a'.repeat(64), grouping={version:1,features:[{featureId:'topic-detail',moduleId:'catalog',
  anchors:[{stateId:fixture.checkpoint.states[0]!.stateId,controlId:'topic'}]}]};
const input={expectationId:'EXP-1',projectId:'CAT',caseId:'CASE-1',moduleId:'catalog',featureId:'topic-detail',edgeIndex:0,inference:'展开后显示资料。'};
const asset=prepareBusinessExpectation(fixture.checkpoint,artifact,grouping,input);
const keys=generateKeyPairSync('ed25519'),trust={reviewerId:'human-1',publicKeyPem:keys.publicKey.export({format:'pem',type:'spki'}).toString()};
const d=(action:string,text:string,sourceRef='interview')=>({action,text,sourceRef});
type D=ReturnType<typeof d>;
function receipt(history:unknown,decision:D,issued=100,nonceByte='a'){
  const prep=prepareExpectationReview(asset,history,decision,trust.reviewerId,issued,500,nonceByte.repeat(32));
  const bytes=Buffer.from(prep.signingBytesBase64,'base64');
  expect(bytes.toString()).toBe(canonicalJson(prep.message));
  return {decision,receipt:{...prep.message,signature:sign(null,bytes,keys.privateKey).toString('base64url')}};
}
it('来源绑定实际边、状态、角色、视口及观测变化；业务解释只是原始推断',()=>{
  expect(asset.originalObservation).toMatchObject({from:fixture.checkpoint.states[0]!.stateId,to:fixture.checkpoint.states[1]!.stateId,
    roleId:'reader',viewportId:'compact',controlId:'topic',change:{addedControls:['info']}});
  expect(verifyExpectationHistory(asset,[],trust,120)).toMatchObject({status:'pending',confirmedBusinessExpectation:false});
  for(const x of [{edgeIndex:1},{featureId:'missing'},{inference:''},{inference:'含有\u202e不可见字符'},
    {executionAuthorization:'granted'}])expect(()=>prepareBusinessExpectation(fixture.checkpoint,artifact,grouping,{...input,...x})).toThrow();
});
it('签署修改生成新版本，保留原始事实、推断、此前审核及独立期限',()=>{
  const first=receipt([],d('confirm',input.inference));const revised=receipt([first],d('modify','显示已选主题的说明。'),170,'b');
  const copy=JSON.stringify([first,revised]),out=verifyExpectationHistory(asset,[first,revised],trust,180);
  expect(out).toMatchObject({revision:2,status:'modified-confirmed',expectationText:'显示已选主题的说明。',confirmedBusinessExpectation:true,
    scopeAuthorization:'not-granted',planAdmission:'not-granted',executionAuthorization:'not-granted',evidenceAuthorization:'not-granted',executed:0,passed:0,
    asset:{originalInference:input.inference,originalObservation:asset.originalObservation}});
  expect(out.revisions.map(x=>x.decision.text)).toEqual([input.inference,'显示已选主题的说明。']);
  expect(JSON.stringify([first,revised])).toBe(copy);
  expect(()=>verifyExpectationHistory(asset,[first],trust,180,out.headDigest)).toThrow();
  expect(verifyExpectationHistory(asset,[first,revised],trust,180,out.headDigest).headDigest).toBe(out.headDigest);
});
it.each([['reject','rejected'],['defer','deferred'],['characterize','characterization-only']])('%s 不形成已确认业务规则', (act,status)=>{
  const r=receipt([],d(act,'仅记录当前工程状态。'));expect(verifyExpectationHistory(asset,[r],trust,101)).toMatchObject({status,confirmedBusinessExpectation:false});
});
it('正式需求引用仅接受摘要，并单独记录审核决定',()=>{
  expect(()=>receipt([],d('requirement','选中项保持。','notes'))).toThrow();
  const r=receipt([],d('requirement','选中项保持。',artifact));
  expect(verifyExpectationHistory(asset,[r],trust,100)).toMatchObject({status:'requirement-linked',
    confirmedBusinessExpectation:false,independentHeadMatched:false});
  expect(()=>receipt([],d('confirm','悄悄替换原推断。'))).toThrow();
});
it('拒绝错误公钥、私钥、时间、用例/观察/推断漂移、签署目的错用及额外授权字段',()=>{
  const first=receipt([],d('confirm',input.inference));
  const other=generateKeyPairSync('ed25519').publicKey.export({format:'pem',type:'spki'}).toString();
  for(const t of [{...trust,publicKeyPem:other},{...trust,publicKeyPem:keys.privateKey.export({format:'pem',type:'pkcs8'}).toString()},
    {...trust,reviewerId:'other'}])expect(()=>verifyExpectationHistory(asset,[first],t,120)).toThrow();
  for(const time of [0,500,NaN])expect(()=>verifyExpectationHistory(asset,[first],trust,time)).toThrow();
  for(const change of [{caseId:'OTHER'},{originalInference:'被修改。'},{originalObservation:{...asset.originalObservation,to:asset.originalObservation.from}},
    {executionAuthorization:'granted'}])expect(()=>verifyExpectationHistory({...asset,...change},[first],trust,120)).toThrow();
  for(const change of [{purpose:'ai-testops-project-scope-D-only-v1'},{reviewerId:'other'},{signature:'a'.repeat(86)},{scopeAuthorization:'granted'}])
    expect(()=>verifyExpectationHistory(asset,[{...first,receipt:{...first.receipt,...change}}],trust,120)).toThrow();
  expect(()=>verifyExpectationHistory(asset,[{...first,decision:d('defer','稍后确认。')}],trust,120)).toThrow();
});
it('拒绝重放、删序、重复 nonce、倒退时间、跨资产或超过版本预算',()=>{
  const a=receipt([],d('confirm',input.inference));const b=receipt([a],d('defer','待补充材料。'),110,'b');
  for(const h of [[a,a],[b],[b,a],Array.from({length:65},()=>a)])expect(()=>verifyExpectationHistory(asset,h,trust,120)).toThrow();
  expect(()=>receipt([a],d('defer','再审。'),120,'a')).toThrow();expect(()=>receipt([a],d('defer','再审。'),90,'c')).toThrow();
  const other=prepareBusinessExpectation(fixture.checkpoint,artifact,grouping,{...input,projectId:'OTHER'});
  expect(()=>verifyExpectationHistory(other,[a],trust,120)).toThrow();
});
