import {generateKeyPairSync,randomBytes,sign} from 'node:crypto';
import {canonicalJson} from '../../../core/assets/digest.js';
import {buildBlackboxGraph} from '../../../core/project-blackbox-graph/index.js';
import {resolveReviewedViewport} from '../../../core/project-explorer/reviewed-viewport.js';
import {resumeBlackboxGraph,type BlackboxCheckpoint} from '../../../core/project-blackbox-graph/index.js';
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
/** 仅用于本机合成工程验收；业务规则来自显式设计，不从观察值学习正确答案。 */
export function buildReviewedPersonnel(checkpoint:BlackboxCheckpoint,graphId:string,executorDigest:string,now=Date.now(),caseId='personnel-search',sourceArtifactId=graphId,version:5|6=5,viewportId='desktop-1280x720'){
  resumeBlackboxGraph(checkpoint,graphId);
  const targetId='synthetic-personnel-search',roleId='synthetic-guest',{width,height}=resolveReviewedViewport(viewportId,targetId,version);
  const steps=[
    {id:'matching',title:'在空查询输入合成甲',text:'合成甲',fromText:'',kind:'fill-approved' as const,items:['合成甲'],expected:'查询框为合成甲，仅有合成甲，共一人'},
    {id:'no-matches',title:'将合成甲替换为无匹配',text:'无匹配',fromText:'合成甲',kind:'fill-approved' as const,items:[] as string[],expected:'查询框为无匹配，结果为空且人数为零'},
    {id:'restore-list',title:'清空无匹配查询',text:'',fromText:'无匹配',kind:'clear' as const,items:['合成甲','合成乙','合成丙'],expected:'查询框为空，三人按合成甲、合成乙、合成丙排列'}];
  if(checkpoint.targetId!==targetId||checkpoint.edges.length!==3||checkpoint.edges.some((edge,i)=>edge.action!==steps[i]!.kind+'-personnel-query')||
    checkpoint.states.some(state=>state.roleId!==roleId||state.viewportId!==viewportId||!state.controls.includes('personnel-query')||state.routeId!=='personnel-directory'))throw Error('personnel-graph-scope');
  const preconditions=[`使用已批准的包内人员目录；独立空白会话、访客角色、${width}×${height} CSS 视口，初始查询为空。`];
  const grouping={version:1,features:[{moduleId:'personnel',featureId:'search',anchors:[...new Set(checkpoint.edges.map(edge=>edge.from))].map(stateId=>({stateId,controlId:'personnel-query'}))}]};
  const sources=checkpoint.edges.map((edge,i)=>({id:'origin-'+i,kind:'observation',locator:'state:'+edge.from,digest:sourceArtifactId}));
  const draft=prepareExplorerCases(Buffer.from(JSON.stringify({version:1,sourceId:'DOC-1',sources,
    features:[{id:'search',module:'personnel',title:'合成人员目录搜索',sourceIds:sources.map(s=>s.id)}],
    claims:steps.map((s,i)=>({id:'check-'+s.id,featureId:'search',subject:s.title,statement:s.expected,sourceId:sources[i]!.id})),
    cases:[{id:caseId,featureId:'search',title:'搜索、无匹配与清空恢复',testType:'ui',category:'functional',priority:'high',roleIds:[roleId],viewportIds:[viewportId],preconditions,syntheticDataKeys:['personnel-alpha','personnel-no-match'],
      expectedEvidenceKinds:['observation'],hasSideEffects:false,environmentIds:['trusted-synthetic'],
      confirmationNotes:['合成规则 v1 由工程审核身份独立确认。仅允许逐断言结构化观测；环境、前置、预算或证据不符立即停止，不重放。'],
      steps:steps.map(s=>({id:s.id,action:s.title,claimId:'check-'+s.id}))}]})),new Date(now).toISOString());
  const data={packet:draft.packet,basis:{kind:'state-graph',id:sourceArtifactId},assets:draft.entries.map(e=>{
    const value=JSON.parse(Buffer.from(e.bytes).toString()) as Record<string,unknown>;
    if(value.kind==='TestCase'){value.preconditions=preconditions;value.description='使用固定合成甲与无匹配样本，不提交数据。人员规则 v1：只采集结构化断言；非批准目标、超预算或证据异常即停止。';}
    return {path:e.path,value};
  })};
  const packet={id:digestTableBytes(Buffer.from(canonicalJson({version:1,kind:'packet',data})+'\n')),data};
  const reviewer=identity('fixture-expectation'),d=identity('fixture-scope'),b=identity('fixture-semantics'),e=identity('fixture-admission');
  const proofs=steps.map((s,i)=>{
    const asset=prepareBusinessExpectation(checkpoint,sourceArtifactId,grouping,{expectationId:'exp-'+s.id,caseId,moduleId:'personnel',featureId:'search',edgeIndex:i,
      projectId:'personnel',inference:s.expected},{packet,stepId:s.id});
    const decision={action:'confirm',text:s.expected,sourceRef:'synthetic-personnel-rule-v1'};
    const message=prepareExpectationReview(asset,[],decision,reviewer.principal.reviewerId,now,now+90000,nonce()).message;
    const history=[{decision,receipt:{...message,signature:reviewer.attest(message)}}];
    const head=verifyExpectationHistory(asset,history,reviewer.principal,now).headDigest;
    return {asset,history,trust:reviewer.principal,head};
  });
  const merge=mergeBusinessExpectations(packet,proofs,now);
  const assertions=steps.flatMap(s=>[
    {id:s.id+'-text',stepId:s.id,kind:'input-text' as const,label:'人员查询',expected:s.text},
    {id:s.id+'-count',stepId:s.id,kind:'item-count' as const,label:'查询结果',expected:s.items.length},
    {id:s.id+'-order',stepId:s.id,kind:'ordered-items' as const,label:'查询结果',expected:s.items}
  ]);
  const budget=steps.length+assertions.length;
  const plan={version,packetId:packet.id,caseId,caseVersion:merge.caseDraft.version,mergeDigest:merge.mergeDigest,roleId,targetId,viewportId,
    maxOperations:budget,maxDurationMs:90000,evidence:['structured-observation'],stopConditions:['before-write'],
    operations:steps.map(s=>({stepId:s.id,kind:s.kind,label:'人员查询',fromText:s.fromText,text:s.text})),assertions};
  const planBytes=Buffer.from(JSON.stringify(plan)),map={version:1,steps:merge.bindings.map(bound=>({stepId:bound.stepId,expectationId:bound.expectationId,
    uncovered:[],assertions:assertions.filter(a=>a.stepId===bound.stepId).map(({stepId:_stepId,...a})=>({...a,rationale:'使用独立合成人员规则 v1 核对输入、人数或列表顺序'}))}))};
  const sb=prepareAssertionSemantics(merge,planBytes,map,b.principal.reviewerId,now,now+90000,nonce());
  const semantics=verifyAssertionSemantics(merge,planBytes,map,{...sb.message,signature:b.attest(sb.message)},b.principal,now);
  const scope=prepareProjectScope(packet.id,[caseId],{includedCases:[caseId],excludedCases:[],roles:[roleId],targets:[targetId],devices:[viewportId],
    operations:['assert','search'],forbiddenOperations:[],stopConditions:plan.stopConditions,evidence:plan.evidence,maxOperations:budget,maxDurationMs:90000});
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

/** 工程审签用设计夹具，不冒充浏览器探索结果或正式证据。 */
export function designJointPersonnelGraph(viewportId:string){
  resolveReviewedViewport(viewportId,'synthetic-personnel-search',6);
  const facets=[['query-empty','count-three'],['query-match','count-one'],['query-no-match','count-zero'],['query-empty','count-three']];
  return buildBlackboxGraph({version:1,targetId:'synthetic-personnel-search',maxStates:5,maxSteps:4,
    observations:facets.map(f=>({routeId:'personnel-directory',roleId:'synthetic-guest',viewportId,regions:['directory'],controls:['personnel-query','personnel-results'],facets:f})),
    actions:['fill-approved-personnel-query','fill-approved-personnel-query','clear-personnel-query']});
}
