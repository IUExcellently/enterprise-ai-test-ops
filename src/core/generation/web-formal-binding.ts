import { createHash } from 'node:crypto';
import { canonicalJson } from '../assets/digest.js';
import { isValidAssetId } from '../assets/ids.js';
import { WEB_EVIDENCE_POLICY, WEB_EVIDENCE_POLICY_DIGEST } from '../run/web-evidence-policy.js';
import { makeWebPlanReview } from './web-plan-review.js';

type Operation = 'navigation' | 'fill-synthetic' | 'submit-synthetic';
type Ref = {readonly id:string; readonly version:number; readonly digest:string};
export interface WebFormalScope {
  readonly target:string; readonly viewports:readonly string[]; readonly caseRef:Ref; readonly gateRef:Ref;
  readonly playwrightVersion:string; readonly runnerDigest:string; readonly timeoutMs:number; readonly rounds:number;
  readonly evidence:'summary'|'failure-screenshot'; readonly actorApprovedOperations:readonly Operation[];
}

function reject():never { throw new Error('invalid-web-formal-scope'); }
function exact(value:unknown, names:readonly string[]) {
  if (!value || typeof value!=='object' || (Object.getPrototypeOf(value)!==Object.prototype && Object.getPrototypeOf(value)!==null)) reject();
  const keys=Reflect.ownKeys(value);
  if(keys.length!==names.length || !keys.every(k=>typeof k==='string' && names.includes(k) && Object.hasOwn(Object.getOwnPropertyDescriptor(value,k)!, 'value'))) reject();
}
function digest(s:unknown):s is string {
  return typeof s==='string' && s.length===71 && /^sha256:[a-f0-9]{64}$/u.test(s);
}
function reference(ref:Ref,kind:'TestCase'|'QualityGatePolicy') {
  exact(ref,['id','version','digest']);
  if(typeof ref.id!=='string'||!isValidAssetId(kind,ref.id)||!Number.isSafeInteger(ref.version)||ref.version<1||!digest(ref.digest)) reject();
  return {id:ref.id,version:ref.version,digest:ref.digest};
}
/** 摘要只标识这份执行范围，不证明目标身份，也不提供授权或防重放机制。 */
export function makeWebFormalBinding(bytes:Uint8Array,scope:WebFormalScope) {
  exact(scope,['target','viewports','caseRef','gateRef','playwrightVersion','runnerDigest','timeoutMs','rounds','evidence','actorApprovedOperations']);
  const {playwrightVersion,runnerDigest,timeoutMs,rounds,evidence}=scope;
  if(typeof playwrightVersion!=='string'||!/^\d{1,4}\.\d{1,4}\.\d{1,4}$/u.test(playwrightVersion)||
     !digest(runnerDigest)||!Number.isSafeInteger(timeoutMs)||timeoutMs<1000||timeoutMs>120000||
     !Number.isSafeInteger(rounds)||rounds<1||rounds>3||evidence!=='failure-screenshot') reject();
  const caseRef=reference(scope.caseRef,'TestCase'),gateRef=reference(scope.gateRef,'QualityGatePolicy');
  const review=makeWebPlanReview(bytes,scope.target,scope.viewports,evidence);
  const actorApprovedOperations:Operation[]=['navigation'];
  if(review.operations.some(s=>s.op==='fill')) actorApprovedOperations.push('fill-synthetic');
  if(review.operations.some(s=>s.op==='click')) actorApprovedOperations.push('submit-synthetic');
  const supplied=scope.actorApprovedOperations;
  if(!Array.isArray(supplied)||supplied.length!==actorApprovedOperations.length||!actorApprovedOperations.every(op=>supplied.includes(op))) reject();
  const configurations=review.viewports.map(({width,height})=>({id:'web-'+width+'x'+height,width,height}));
  const sideEffects={navigation:'unknown',fill:actorApprovedOperations.includes('fill-synthetic'),submit:actorApprovedOperations.includes('submit-synthetic')};
  const binding={bindingVersion:2,fixture:'profile-v1',browser:'chromium',target:review.target,reviewDigest:review.reviewDigest,
    configurations,caseRef,gateRef,playwrightVersion,runnerDigest,actorApprovedOperations,budget:{timeoutMs,rounds},evidence,evidencePolicy:WEB_EVIDENCE_POLICY,evidencePolicyDigest:WEB_EVIDENCE_POLICY_DIGEST,sideEffects} as const;
  const executionDigest='sha256:'+createHash('sha256').update('ai-testops:web-formal-binding:v2\0').update(canonicalJson(binding)).digest('hex');
  return {...binding,review,executionDigest,authorization:'not-granted',executionAuthorized:false,replayProtection:'not-enforced',targetIdentity:'not-verified'} as const;
}
