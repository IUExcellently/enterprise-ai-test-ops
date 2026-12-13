import {prepareAssertionSemantics as prepare,verifyAssertionSemantics as verifyMapping,isVerifiedAssertionSemantics} from './assertion-semantics.js';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {expect,it} from 'vitest';
import {canonicalJson} from '../assets/digest.js';
import {buildBlackboxGraph} from '../project-blackbox-graph/index.js';
import {prepareExplorerCases} from './index.js';
import {prepareBusinessExpectation,prepareExpectationReview,verifyExpectationHistory} from './business-expectations.js';
import {mergeBusinessExpectations as merge} from './expectation-merge.js';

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

const m=merge(packet,['first','second','third'].map(s=>proof(s,'exp-'+s,'字段可见且必填')),120);
const assertions=m.bindings.flatMap(b=>['visible','required'].map(kind=>({id:b.stepId+'-'+kind,stepId:b.stepId,kind,label:'主题',expected:true})));
const plan={version:2,packetId:m.packetId,mergeDigest:m.mergeDigest,caseId:'case-menu',caseVersion:m.caseDraft.version,roleId:m.roleId,
  targetId:m.targetId,viewportId:m.viewportId,maxDurationMs:100,maxOperations:8,evidence:[],stopConditions:[],assertions};
const bytes=Buffer.from(JSON.stringify(plan));
const mapping={version:1,steps:m.bindings.map(b=>({stepId:b.stepId,expectationId:b.expectationId,uncovered:[] as string[],
  assertions:assertions.filter(a=>a.stepId===b.stepId).map(({stepId:_stepId,...a})=>({...a,rationale:'核对已审预期中的独立条件'}))}))};
const pair=generateKeyPairSync('ed25519'),trust={reviewerId:'semantic-reviewer',publicKeyPem:pair.publicKey.export({format:'pem',type:'spki'}).toString()};
function signed(map=mapping){const p=prepare(m,bytes,map,trust.reviewerId,100,130,'a'.repeat(32));
  return {...p.message,signature:sign(null,Buffer.from(p.signingBytesBase64,'base64'),pair.privateKey).toString('base64url')};}
it('真实独立签名绑定双断言、上下文及原始字节，未取得执行权限',()=>{
  const result=verifyMapping(m,bytes,mapping,signed(),trust,120);
  expect(result).toMatchObject({allMapped:true,executionAuthorization:'not-granted',executed:0});
  expect(isVerifiedAssertionSemantics(result)).toBe(true);
  expect(isVerifiedAssertionSemantics(structuredClone(result))).toBe(false);
  result.allMapped=false;expect(isVerifiedAssertionSemantics(result)).toBe(false);
});
it('漏项保持人工未覆盖；拒绝漏断言、换字节、旧时点、换键、不同版本和伪造合并',()=>{
  const manual=structuredClone(mapping);manual.steps[0]!.uncovered=['须人工核对业务规则'];
  expect(verifyMapping(m,bytes,manual,signed(manual),trust,120).allMapped).toBe(false);
  const omitted=structuredClone(mapping);omitted.steps[0]!.assertions.pop();
  expect(()=>signed(omitted)).toThrow();
  const r=signed();
  for(const changed of [Buffer.concat([bytes,Buffer.from(' ')]),Buffer.from(JSON.stringify({...plan,caseVersion:99})),Buffer.from(JSON.stringify({...plan,targetId:'elsewhere'}))])
    expect(()=>verifyMapping(m,changed,mapping,r,trust,120)).toThrow();
  expect(()=>verifyMapping(m,bytes,mapping,r,trust,130)).toThrow();
  expect(()=>verifyMapping(m,bytes,mapping,r,{...trust,publicKeyPem:keys.publicKey.export({format:'pem',type:'spki'}).toString()},120)).toThrow();
  expect(()=>verifyMapping(structuredClone(m),bytes,mapping,r,trust,120)).toThrow();
});
it('真正抵达独立时间窗检查；预期作者无法兼作语义审核人，原签名不适用于新解释',()=>{
  const at=(now:number)=>merge(packet,['first','second','third'].map(s=>proof(s,'exp-'+s,'字段可见且必填')),now);
  const r=signed();
  expect(()=>verifyMapping(at(130),bytes,mapping,r,trust,130)).toThrow('time-signature');
  const map=structuredClone(mapping);map.steps[0]!.assertions[0]!.rationale='另一条语义说明';
  expect(()=>verifyMapping(m,bytes,map,r,trust,120)).toThrow('signature');
  for(const [name,key] of [['reviewer',pair],['semantic-reviewer',keys]] as const){
    const p=prepare(m,bytes,mapping,name,100,130,'b'.repeat(32));
    const receipt={...p.message,signature:sign(null,Buffer.from(p.signingBytesBase64,'base64'),key.privateKey).toString('base64url')};
    expect(()=>verifyMapping(m,bytes,mapping,receipt,{reviewerId:name,publicKeyPem:key.publicKey.export({format:'pem',type:'spki'}).toString()},120)).toThrow('signature');
  }
});
