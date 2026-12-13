import {createHash,verify,type KeyObject} from 'node:crypto';
import {canonicalJson,indexAssets,parseAssetBytes,type TestCase} from '../assets/index.js';
import {digestUiFidelityReference,uiFidelityReviewBytes,type UiFidelityReference} from './fidelity.js';

import {isJointPersonnelMode,type JointPersonnelMode} from './personnel-scenario.js';

const reject=():never=>{throw Error('formal-ui-preflight-rejected');};
const sha=(v:Uint8Array)=>'sha256:'+createHash('sha256').update(v).digest('hex');
const digest=(v:unknown)=>typeof v==='string'&&/^sha256:[0-9a-f]{64}$/u.test(v);
const record=(v:unknown,keys:string[])=>{if(!v||typeof v!=='object'||Array.isArray(v)||
  Object.keys(v).length!==keys.length||keys.some(k=>!Object.hasOwn(v,k)))return reject();return v as Record<string,unknown>;};
const parse=(bytes:Uint8Array)=>{if(!bytes.length||bytes.length>65536)return reject();
  const p=parseAssetBytes(bytes,'formal-ui.json','json');return p.ok?p.value:reject();};
const slug=(v:unknown)=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]{0,63}$/u.test(v);
const sizes:Readonly<Record<string,readonly [number,number]>>={desktop:[1440,900],tablet:[768,1024],mobile:[390,844],'desktop-1280x720':[1280,720]};
export type FormalMetric='width'|'height'|'padding-left'|'padding-right'|'font-size';
export interface FormalUiPins{
  planDigest:string;caseFileDigest:string;referenceDigest:string;targetDigest:string;
  collectorDigest:string;executorDigest:string;evidencePolicyDigest:string;
}
export interface FormalUiInputs{
  planBytes:Uint8Array;caseBytes:Uint8Array;reference:UiFidelityReference;original:Uint8Array;
  trusted:FormalUiPins;referenceReviewer:string;referenceKey:KeyObject;referenceSignature:string;
}
/** 只读准入：信任摘要来自独立宿主；参考签名不是运行许可，也不允许持久化证据。 */
export function preflightFormalUi(input:FormalUiInputs){
  const {trusted,reference:r}=input;
  record(trusted,['planDigest','caseFileDigest','referenceDigest','targetDigest','collectorDigest','executorDigest','evidencePolicyDigest']);
  if(!Object.values(trusted).every(digest)||sha(input.planBytes)!==trusted.planDigest||sha(input.caseBytes)!==trusted.caseFileDigest||
    input.original.length>65536||digestUiFidelityReference(r,input.original)!==trusted.referenceDigest||input.referenceKey.type!=='public'||
    input.referenceKey.asymmetricKeyType!=='ed25519'||!slug(input.referenceReviewer)||!/^[A-Za-z0-9+/]{86}==$/u.test(input.referenceSignature))return reject();
  const sig=Buffer.from(input.referenceSignature,'base64');
  if(sig.toString('base64')!==input.referenceSignature||!verify(null,uiFidelityReviewBytes(trusted.referenceDigest,input.referenceReviewer),input.referenceKey,sig))return reject();
  const p=record(parse(input.planBytes),['version','caseId','caseVersion','caseFileDigest','referenceDigest','mode','targetId','targetDigest','roleId',
    'viewport','pageState','collectorDigest','executorDigest','evidencePolicyDigest','evidence','maxDurationMs','stopOn','assertions']);
  const c=indexAssets({mode:'file',entries:[{path:'case.json',bytes:input.caseBytes}],files:1,issues:[]});
  const doc=c.documents[0]?.document as TestCase|undefined, ctx=r.context.render;
  const dims=typeof p.viewport==='string'&&Object.hasOwn(sizes,p.viewport)?sizes[p.viewport]:undefined;
  if(!c.report.ok||!doc||doc.kind!=='TestCase'||doc.testType!=='ui'||doc.id!==p.caseId||doc.version!==p.caseVersion||
    doc.review.status!=='approved'||doc.review.approval?.by.type!=='human'||!doc.covers.length||
    p.version!==1||p.roleId!=='synthetic-guest'||p.targetId!=='synthetic-personnel-search'||!(isJointPersonnelMode(p.mode)||['normal','fault','recovery'].includes(String(p.mode)))||
    p.pageState!=='directory-ready'||ctx.state!==p.pageState||r.context.scenario!=='directory-ready'||r.context.page!==p.targetId||
    ctx.language!=='zh'||ctx.dataRevision!==(isJointPersonnelMode(p.mode)?'personnel-joint-v1':'personnel-fixture-v1')||ctx.fontRevision!=='system-unverified'||!dims||ctx.width!==dims[0]||ctx.height!==dims[1]||
    ctx.dpr!==1||ctx.scrollX!==0||ctx.scrollY!==0||ctx.motion!=='reduce'||r.context.scale!==1||r.context.theme!=='light'||
    !/^chromium-[0-9]+(?:\.[0-9]+){3}$/u.test(ctx.browser)||p.caseFileDigest!==trusted.caseFileDigest||
    p.referenceDigest!==trusted.referenceDigest||p.targetDigest!==trusted.targetDigest||p.collectorDigest!==trusted.collectorDigest||
    p.executorDigest!==trusted.executorDigest||p.evidencePolicyDigest!==trusted.evidencePolicyDigest||
    canonicalJson(p.evidence)!=='["structured-observation"]'||p.stopOn!=='scope-drift-or-indeterminate'||
    typeof p.maxDurationMs!=='number'||!Number.isSafeInteger(p.maxDurationMs)||p.maxDurationMs<1||p.maxDurationMs>90000)return reject();
  const expected=r.targets.flatMap(t=>t.rules.map(rule=>({actualId:t.actualId,metric:rule.metric})));
  if(r.targets.some(t=>t.mapping!=='reviewed-exact'||!['searchbox','results'].includes(t.actualId)||t.rules.some(z=>
    !['width','height','padding-left','padding-right','font-size'].includes(z.metric)||typeof z.expected!=='number'||z.expected<0))||
    !Array.isArray(p.assertions)||!expected.length||expected.length>16||p.assertions.length!==expected.length)return reject();
  const seen=new Set<string>(),steps=new Set(doc.steps.map(s=>s.id));
  const assertions=p.assertions.map((v:unknown,i:number)=>{
    const a=record(v,['id','stepId','actualId','metric']);
    if(!slug(a.id)||typeof a.stepId!=='string'||!steps.has(a.stepId)||seen.has(String(a.id))||
      a.actualId!==expected[i]!.actualId||a.metric!==expected[i]!.metric)return reject();
    seen.add(String(a.id));return {id:String(a.id),stepId:a.stepId,actualId:a.actualId as 'searchbox'|'results',metric:a.metric as FormalMetric};
  });
  if(new Set(assertions.map(a=>a.stepId)).size!==steps.size)return reject();
  return {state:'ready-for-independent-runtime-review',caseId:doc.id,caseVersion:doc.version,targetId:p.targetId,roleId:p.roleId,
    mode:p.mode as 'normal'|'fault'|'recovery'|JointPersonnelMode,pageState:p.pageState,viewport:p.viewport as string,context:structuredClone(r.context),pins:{...trusted},assertions,maxDurationMs:p.maxDurationMs,
    executionAuthorized:false,evidenceAuthorized:false,nativeRunId:null,formalGate:'not-run'} as const;
}
