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
it('V3 独立签名展示业务动作、顺序、选中前置及参数；V2 原稿不被改写',()=>{
  const operations=m.caseDraft.steps.map((s,i)=>({stepId:s.id,kind:'select-option',label:'交接方式',
    fromOption:i===1?'配送':'自取',option:i===1?'自取':'配送'}));
  const revised={...plan,version:3,maxOperations:operations.length+assertions.length,operations};
  const pack=(value:unknown)=>Buffer.from(JSON.stringify(value));
  const source=pack(revised),p=prepare(m,source,mapping,trust.reviewerId,100,130,'a'.repeat(32));
  const receipt={...p.message,signature:sign(null,Buffer.from(p.signingBytesBase64,'base64'),pair.privateKey).toString('base64url')};
  const checked=verifyMapping(m,source,mapping,receipt,trust,120);
  expect(checked.steps.find(s=>s.stepId==='second')).toMatchObject({planStepIndex:1,operation:operations[1]});
  expect(checked.steps.every(s=>s.assertions.length===2)).toBe(true);
  expect(()=>verifyMapping(m,pack({...revised,operations:operations.map(o=>({...o,fromOption:'其他'}))}),mapping,receipt,trust,120)).toThrow();
  for(const broken of [
    {...revised,operations:[...operations].reverse()},
    {...revised,operations:operations.map(o=>({...o,selector:'#other'}))},
    {...revised,operations:operations.map(o=>({...o,kind:'submit'}))},
    {...revised,maxOperations:revised.maxOperations-1},
    {...revised,assertions:assertions.filter(a=>a.stepId!=='first')},
    {...revised,assertions:[...assertions].reverse()}
  ])expect(()=>prepare(m,pack(broken),mapping,trust.reviewerId,100,130,'a'.repeat(32))).toThrow();
  expect(verifyMapping(m,bytes,mapping,signed(),trust,120).steps[0]).not.toHaveProperty('operation');
});
it('V3 逐步视图保留人工缺口与前置；倒排映射不会颠倒业务顺序，不改变签署协议',()=>{
  const operations=m.caseDraft.steps.map(s=>({stepId:s.id,kind:'select-option',label:'交接方式',fromOption:'自取',option:'自取'}));
  const raw=Buffer.from(JSON.stringify({...plan,version:3,operations,maxOperations:operations.length+assertions.length}));
  const map=structuredClone(mapping);
  map.steps.reverse();
  map.steps.find(x=>x.stepId==='second')!.uncovered.push('人工确认文本语义');
  const prep=prepare(m,raw,map,trust.reviewerId,100,130,'a'.repeat(32));
  expect(prep.reviewView?.steps.map(s=>s.stepId)).toEqual(['first','second','third']);
  expect(prep.reviewView?.steps[1]).toMatchObject({position:2,precondition:{kind:'selected-option',label:'交接方式',expected:'自取'},
    action:{kind:'select-option',label:'交接方式',option:'自取'},requirements:[{expectationId:'exp-second',uncovered:['人工确认文本语义'],
      assertions:[{kind:'visible'},{kind:'required'}]}]});
  expect(prep.reviewView?.planDigest).toBe(prep.message.planDigest);
  expect(prep.message.allMapped).toBe(false);
  expect(prep.message).not.toHaveProperty('reviewView');
  expect(prepare(m,bytes,mapping,trust.reviewerId,100,130,'a'.repeat(32))).not.toHaveProperty('reviewView');
});
it('V4 布尔启用态语义绑定精确谓词、真值、计划字节，不继承旧版回执',()=>{
  const operations=m.caseDraft.steps.map(s=>({stepId:s.id,kind:'select-option',label:'主题',fromOption:'初始',option:'初始'}));
  const convert=<T extends {kind:string;expected:boolean}>(a:T)=>a.kind==='required'?{...a,kind:'enabled',expected:false}:a;
  const map={...mapping,steps:mapping.steps.map(s=>({...s,assertions:s.assertions.map(convert)}))};
  const v4={...plan,version:4,operations,assertions:assertions.map(convert),evidence:['structured-observation'],maxOperations:9};
  const raw=Buffer.from(JSON.stringify(v4));
  const p=prepare(m,raw,map,trust.reviewerId,100,130,'a'.repeat(32));
  const receipt={...p.message,signature:sign(null,Buffer.from(p.signingBytesBase64,'base64'),pair.privateKey).toString('base64url')};
  expect(verifyMapping(m,raw,map,receipt,trust,120)).toMatchObject({allMapped:true,executed:0,executionAuthorization:'not-granted'});
  expect(p.reviewView?.steps[0]?.requirements[0]?.assertions[1]).toMatchObject({kind:'enabled',expected:false});
  expect(()=>prepare(m,Buffer.from(JSON.stringify({...v4,version:3})),map,trust.reviewerId,100,130,'a'.repeat(32))).toThrow();
  expect(()=>verifyMapping(m,raw,map,signed(),trust,120)).toThrow();
});
