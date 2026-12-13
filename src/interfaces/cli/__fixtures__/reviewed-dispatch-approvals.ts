import {workorderTarget,workorderTransitions} from '../../../core/project-explorer/workorder-v7.js';
import {generateKeyPairSync,randomBytes,sign} from 'node:crypto';
import {canonicalJson} from '../../../core/assets/digest.js';
import type {BlackboxCheckpoint} from '../../../core/project-blackbox-graph/index.js';
import {prepareExplorerCases} from '../../../core/project-explorer/index.js';
import {prepareBusinessExpectation,prepareExpectationReview,verifyExpectationHistory} from '../../../core/project-explorer/business-expectations.js';
import {mergeBusinessExpectations} from '../../../core/project-explorer/expectation-merge.js';
import {prepareAssertionSemantics,verifyAssertionSemantics} from '../../../core/project-explorer/assertion-semantics.js';
import {digestTableBytes} from '../../../core/table-intake/review.js';
import {prepareProjectScope,projectScopeReviewMessage} from '../../../core/project-scope-review/index.js';
import {inspectDeclarativePreflight} from '../../../core/project-scope-review/declarative-preflight.js';
import {prepareStageEApproval,verifyStageEApproval} from '../../../core/project-scope-review/stage-e-approval.js';

function identity(reviewerId:string){
  const {privateKey,publicKey}=generateKeyPairSync('ed25519');
  return {key:publicKey,principal:{reviewerId,publicKeyPem:publicKey.export({format:'pem',type:'spki'}).toString()},
    attest:(message:unknown)=>sign(null,Buffer.from(canonicalJson(message)),privateKey).toString('base64url')};
}
const nonce=()=>randomBytes(16).toString('hex');
/** 工程测试专用签名者。两步设计均引用同一个真实可见转换，不虚构第二个探索动作。 */
export function buildReviewedDispatch(checkpoint:BlackboxCheckpoint,graphId:string,executorDigest:string,now=Date.now(),caseId="dispatch-choice",v6=false){
  const work=checkpoint.targetId===workorderTarget;
  const room=v6&&checkpoint.targetId==='synthetic-room-booking';
  const course=checkpoint.targetId==='synthetic-training-session',method=room?'equipment':course?'training-method':'dispatch-method',selector=work?'工单导航':room?'需要设备':course?'参加方式':'交接方式',field=room?'设备说明':course?'座位号':'配送地点';
  const edge=checkpoint.edges[0],first=checkpoint.states.find(s=>s.stateId===edge?.from),last=checkpoint.states.find(s=>s.stateId===edge?.to);
  if(!edge||!first||!last||(!work&&(checkpoint.edges.length!==1||(!course&&!room&&checkpoint.targetId!=='synthetic-loopback-dispatch')||
    edge.action!==(room?'set-checked-':'choose-option-')+method||!first.controls.includes(method)||!first.facets.includes(room?'unchecked':'field-hidden')||
    !first.facets.includes(room?'readonly':'field-optional')||!last.facets.includes(room?'checked':'field-visible')||!last.facets.includes(room?'editable':'field-required'))))throw Error('dispatch-fixture-graph');
  const roleId=first.roleId,viewportId=first.viewportId,targetId=checkpoint.targetId;
  const steps=work?workorderTransitions.map((t,i)=>({id:['menu','tab','detail'][i]!,title:t.label,expected:t.to+'可见',flag:true,option:''})):room?[{id:'equipment',title:'勾选设备',expected:'设备已选且设备说明不再只读',flag:true,option:''}]:course?[{id:'onsite',title:'选择到场',expected:'座位号显示、必填且可用',flag:true,option:'到场'}]:[{id:'pickup',title:'选择自取',expected:'配送地点隐藏且非必填',flag:false,option:'自取'},
    {id:'delivery',title:'选择配送',expected:'配送地点显示且必填',flag:true,option:'配送'}];
  const controls=['menu','tab','detail'];
  if(work&&(checkpoint.edges.length!==3||checkpoint.edges.some((e,i)=>e.action!=='navigate-'+controls[i])))throw Error('workorder-graph');
  const origins=work?checkpoint.edges.map((e,i)=>({id:'origin-'+i,kind:'observation',locator:'state:'+e.from,digest:graphId})):[{id:'origin',kind:'observation',locator:'state:'+first.stateId,digest:graphId}];
  const grouping={version:1,features:[{moduleId:'dispatch',featureId:'mode',anchors:work?checkpoint.edges.map((e,i)=>({stateId:e.from,controlId:controls[i]!})):[{stateId:first.stateId,controlId:method}]}]};
  const draft=prepareExplorerCases(Buffer.from(JSON.stringify({version:1,sourceId:'DOC-1',
    sources:origins,
    features:[{id:'mode',module:'dispatch',title:selector+'联动',sourceIds:origins.map(o=>o.id)}],
    claims:steps.map((s,i)=>({id:'check-'+s.id,featureId:'mode',subject:s.title,statement:s.expected,sourceId:origins[work?i:0]!.id})),
    cases:[{id:caseId,featureId:'mode',title:selector+'联动',testType:'ui',category:'functional',priority:'high',roleIds:[roleId],viewportIds:[viewportId],
      steps:steps.map(s=>({id:s.id,action:s.title,claimId:'check-'+s.id}))}]})),new Date(now).toISOString());
  const data={packet:draft.packet,basis:{kind:'state-graph',id:graphId},assets:draft.entries.map(e=>({path:e.path,value:JSON.parse(Buffer.from(e.bytes).toString()) as unknown}))};
  const packet={id:digestTableBytes(Buffer.from(canonicalJson({version:1,kind:'packet',data})+'\n')),data};
  const reviewer=identity('fixture-expectation'),d=identity('fixture-scope'),b=identity('fixture-semantics'),e=identity('fixture-admission');
  const proofs=steps.map((s,i)=>{
    const asset=prepareBusinessExpectation(checkpoint,graphId,grouping,{expectationId:'exp-'+s.id,caseId,moduleId:'dispatch',featureId:'mode',edgeIndex:work?i:0,
      projectId:'dispatch',inference:s.expected},{packet,stepId:s.id});
    const decision={action:'confirm',text:s.expected,sourceRef:'fixture-review'};
    const message=prepareExpectationReview(asset,[],decision,reviewer.principal.reviewerId,now,now+90000,nonce()).message;
    const history=[{decision,receipt:{...message,signature:reviewer.attest(message)}}];
    const head=verifyExpectationHistory(asset,history,reviewer.principal,now).headDigest;
    return {asset,history,trust:reviewer.principal,head};
  });
  const merge=mergeBusinessExpectations(packet,proofs,now);
  const assertions=work?steps.map((s,i)=>({id:s.id+'-visible',stepId:s.id,kind:'visible' as const,label:workorderTransitions[i]!.to,expected:true})):room?[{id:'equipment-checked',stepId:'equipment',kind:'checked' as const,label:selector,expected:true},{id:'equipment-readonly',stepId:'equipment',kind:'readonly' as const,label:field,expected:false}]:steps.flatMap(s=>(course?['visible','required','enabled'] as const:['visible','required'] as const).map(kind=>({id:s.id+'-'+kind,stepId:s.id,kind,label:field,expected:s.flag})));
  const budget=steps.length+assertions.length;
  const plan={version:work?7:v6?6:course?4:3,packetId:packet.id,caseId,caseVersion:merge.caseDraft.version,mergeDigest:merge.mergeDigest,roleId,targetId,viewportId,
    maxOperations:budget,maxDurationMs:90000,evidence:['structured-observation'],stopConditions:['before-write'],
    operations:work?workorderTransitions.map((t,i)=>({stepId:steps[i]!.id,kind:t.kind,label:t.label,from:t.from,to:t.to})):room?[{kind:'set-checked' as const,stepId:'equipment',label:selector,fromChecked:false,checked:true}]:steps.map(s=>({stepId:s.id,kind:'select-option' as const,label:selector,fromOption:course?'远程':'自取',option:s.option})),assertions};
  const planBytes=Buffer.from(JSON.stringify(plan)),map={version:1,steps:merge.bindings.map(bound=>({stepId:bound.stepId,expectationId:bound.expectationId,
    uncovered:[],assertions:assertions.filter(a=>a.stepId===bound.stepId).map(({stepId:_stepId,...a})=>({...a,rationale:a.kind==='readonly'?'独立检查只读状态':a.kind==='checked'?'独立检查选中状态':a.kind==='visible'?'独立检查可见性':a.kind==='enabled'?'独立检查可用性':'独立检查必填属性'}))}))};
  const sb=prepareAssertionSemantics(merge,planBytes,map,b.principal.reviewerId,now,now+90000,nonce());
  const semantics=verifyAssertionSemantics(merge,planBytes,map,{...sb.message,signature:b.attest(sb.message)},b.principal,now);
  const scope=prepareProjectScope(packet.id,[caseId],{includedCases:[caseId],excludedCases:[],roles:[roleId],targets:[targetId],devices:[viewportId],
    operations:work?['assert','navigate','select','open-detail']:['assert','select'],forbiddenOperations:[],stopConditions:plan.stopConditions,evidence:plan.evidence,maxOperations:budget,maxDurationMs:90000});
  const ds=projectScopeReviewMessage(scope,d.principal.reviewerId,now,now+90000,nonce());
  const receipt=Buffer.from(JSON.stringify({...ds,signature:d.attest(ds)})),scopeTrust={key:d.key,reviewerId:d.principal.reviewerId};
  const preflight=inspectDeclarativePreflight(scope,receipt,scopeTrust,planBytes,digestTableBytes(planBytes),merge,now);
  const approveForExecutor=(digest:string)=>{
    const window={issuedAtMs:now,expiresAtMs:now+90000,nonce:nonce()};
    const args=[preflight,semantics,digest,e.principal,window] as const;
    const es=prepareStageEApproval(...args,now);
    return verifyStageEApproval(...args,e.attest(es.message),now);
  };
  const approval=approveForExecutor(executorDigest);
  return {approveForExecutor,packet,plan,planBytes,merge,scope,receipt,scopeTrust,preflight,semantics,approval,proofs,now};
}
