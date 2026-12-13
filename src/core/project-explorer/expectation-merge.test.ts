import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {expect,it} from 'vitest';
import {canonicalJson} from '../assets/digest.js';
import {buildBlackboxGraph} from '../project-blackbox-graph/index.js';
import {prepareExplorerCases} from './index.js';
import {prepareBusinessExpectation,prepareExpectationReview,verifyExpectationHistory} from './business-expectations.js';
import {isRecomputedExpectationMerge,mergeBusinessExpectations as merge} from './expectation-merge.js';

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
    steps:['first','second','third'].map(id=>({id,action:'检查'+id,claimId:'show'}))}]})),'2026-01-01T00:00:00Z');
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
const a=proof('first','exp-a','显示目录'), b=proof('second','exp-b','展示标题');
it('调换顺序、精确重复不影响合并摘要；原稿不变、仍留待审步骤且未授权',()=>{
  const before=canonicalJson(packet),m=merge(packet,[a,b],120);
  expect(merge(packet,[b,a,b],140).mergeDigest).toBe(m.mergeDigest);
  expect(m).toMatchObject({missingStepIds:['third'],caseDraft:{version:2,automation:{status:'none'},
    steps:[{id:'first',expected:'显示目录'},{id:'second',expected:'展示标题'},{id:'third'}]},
    reviewStatus:'draft-only',productionTrustEstablished:false,executionAuthorization:'not-granted',passed:0});
  expect(m.bindings.map(x=>x.expectationId)).toEqual(['exp-a','exp-b']);expect(canonicalJson(packet)).toBe(before);
});
it('同一步同文的两份独立确认均可追溯，不多计已覆盖步骤；冲突绝不取后一条',()=>{
  expect(merge(packet,[a,proof('first','exp-another','显示目录')],120)).toMatchObject({missingStepIds:['second','third']});
  const conflict=proof('first','exp-alt','另一预期');
  for(const input of [[a,conflict],[conflict,a],[a,proof('second','exp-a','重复编号')],[a,proof('second','exp-b','标题','confirm','other')]])
    expect(()=>merge(packet,input,120)).toThrow();
});
it('拒绝假链头、错误密钥、错稿、篡改、过期及未确认决定；不接受已有视图作为凭证',()=>{
  const saved=merge(packet,[a],120);
  for(const item of [{...a,head:b.head},{...a,trust:{...a.trust,publicKeyPem:generateKeyPairSync('ed25519').publicKey.export({format:'pem',type:'spki'}).toString()}},
    {...a,asset:saved},{...a,history:[]},{...a,asset:{...a.asset,projectId:'other'}},proof('first','exp-defer','暂缓','defer')])
    expect(()=>merge(packet,[item],120)).toThrow();
  expect(()=>merge({...packet,data:{...data,extra:true}},[a],120)).toThrow();
  expect(()=>merge(packet,[a],500)).toThrow();expect(()=>merge(packet,[],120)).toThrow();
  expect(()=>merge(packet,[a,proof('second','exp-rekey','标题','confirm','catalog',generateKeyPairSync('ed25519'))],120)).toThrow();
});

it('进程内来源防冒用和原地篡改；换进程必须重验',()=>{
  const result=merge(packet,[a],120);
  expect(isRecomputedExpectationMerge(result)).toBe(true);
  expect(isRecomputedExpectationMerge(structuredClone(result))).toBe(false);
  result.verifiedAtMs++;
  expect(isRecomputedExpectationMerge(result)).toBe(false);
});
