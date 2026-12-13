import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {expect,it} from 'vitest';
import {canonicalJson} from '../assets/digest.js';
import {buildBlackboxGraph} from '../project-blackbox-graph/index.js';
import {prepareExplorerCases} from '../project-explorer/index.js';
import {prepareBusinessExpectation,prepareExpectationReview,verifyExpectationHistory} from '../project-explorer/business-expectations.js';
import {mergeBusinessExpectations as merge} from '../project-explorer/expectation-merge.js';

import {digestTableBytes} from '../table-intake/review.js';
import {prepareProjectScope,projectScopeReviewMessage} from './index.js';
import {inspectDeclarativePreflight} from './declarative-preflight.js';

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
const a={stepId:'first',kind:'visible',expected:true,locator:{by:'test-id',value:'demo-chip'}};
const plan={version:1,packetId,mergeDigest:m.mergeDigest,caseId:'case-menu',caseVersion:2,targetId:'catalog',roleId:'reader',viewportId:'pc',maxOperations:1,
  maxDurationMs:200,evidence:[],stopConditions:['before-write'],assertions:[a]};
function check(change:Record<string,unknown>={},merged:unknown=m,time=150){
  const bytes=Buffer.from(JSON.stringify({...plan,...change}));return inspectDeclarativePreflight(scope,receipt,trust,bytes,digestTableBytes(bytes),merged,time);
}
it('只核对离线计划，不推断业务预期与可见性的等价性，不授予执行权限',()=>{
  expect(check()).toMatchObject({assertionCount:1,businessAssertionEquivalence:'requires-independent-review',locatorVerification:'not-observed',
    admission:'review-required',executionAuthorized:false,evidenceAuthorization:'not-granted',executed:false,networkRequests:0});
});
it('拒绝字节漂移、重复键、过期回执和伪造摘要',()=>{
  const raw=Buffer.from(JSON.stringify(plan)),changed=Buffer.concat([raw,Buffer.from(' ')]);
  expect(()=>inspectDeclarativePreflight(scope,receipt,trust,changed,digestTableBytes(raw),m,150)).toThrow('bytes');
  const dup=Buffer.from('{"version":1,'+raw.toString().slice(1));
  expect(()=>inspectDeclarativePreflight(scope,receipt,trust,dup,digestTableBytes(dup),m,150)).toThrow('json');
  expect(()=>check({},m,200)).toThrow();
  expect(()=>check({},{...m,caseAssetId:'tc-other'})).toThrow('merge');
});
it('拒绝越界、换角色/目标/视口、越预算、扩大采证与丢失停止条件',()=>{
  for(const change of [{caseId:'two'},{caseVersion:1},{roleId:'admin'},{roleId:'unknown'},{targetId:'other'},{viewportId:'phone'},
    {maxDurationMs:451},{maxOperations:3},{maxOperations:0},{evidence:['structured-observation']},{stopConditions:[]},{packetId:'other'}])
    expect(()=>check(change)).toThrow();
});
it('拒绝缺步骤、未知字段、脚本/请求操作和自由选择器',()=>{
  for(const change of [{assertions:[]},{assertions:[a,a]},{command:'invalid'},{assertions:[{...a,stepId:'s2'}]},
    {assertions:[{...a,kind:'request'}]},{assertions:[{...a,script:'invalid'}]},{assertions:[{...a,expected:false}]},
    {assertions:[{...a,locator:{by:'url',value:'invalid'}}]},{assertions:[{...a,locator:{by:'test-id',value:'https://invalid.test'}}]}])
    expect(()=>check(change)).toThrow();
});
it('即便字节与摘要完全一致，静态投影仍不能代替现场复核；同一步双来源不重复计数',()=>{
  expect(()=>check({},structuredClone(m))).toThrow('provenance');
  expect(check().assertionCount).toBe(1);
});
it('V4 离线预检绑定启用态和计划版本，并继续要求选择权限及精确结构观测范围',()=>{
  const s=prepareProjectScope(packetId,['case-menu'],{includedCases:['case-menu'],excludedCases:[],roles:['reader'],targets:['catalog'],
    operations:['assert','select'],forbiddenOperations:[],stopConditions:['before-write'],evidence:['structured-observation'],maxOperations:2,maxDurationMs:450});
  const sm=projectScopeReviewMessage(s,'operator',100,200,'b'.repeat(32));
  const sr=Buffer.from(JSON.stringify({...sm,signature:sign(null,Buffer.from(canonicalJson(sm)),pair.privateKey).toString('base64url')}));
  const revised={...plan,version:4,maxOperations:2,evidence:['structured-observation'],
    operations:[{stepId:'first',kind:'select-option',label:'目录',fromOption:'默认',option:'其他'}],
    assertions:[{id:'first-enabled',stepId:'first',kind:'enabled',label:'主题',expected:false}]};
  const checkV=(version:number)=>{const raw=Buffer.from(JSON.stringify({...revised,version}));return inspectDeclarativePreflight(s,sr,trust,raw,digestTableBytes(raw),m,150);};
  expect(checkV(4)).toMatchObject({planVersion:4,executionAuthorized:false,assertionCount:1,networkRequests:0});
  expect(()=>checkV(3)).toThrow();
  expect(()=>check(revised)).toThrow('scope-operation-evidence');
});
