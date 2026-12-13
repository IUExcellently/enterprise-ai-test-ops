import {verify} from 'node:crypto';
import {canonicalJson} from '../assets/digest.js';
import {digestTableBytes} from '../table-intake/review.js';
import {isVerifiedAssertionSemantics} from '../project-explorer/assertion-semantics.js';
import {isLiveDeclarativePreflight} from './declarative-preflight.js';
import {explicitScopePublicTrust} from './detached.js';

type Trust={reviewerId:string;publicKeyPem:string};
type Window={issuedAtMs:number;expiresAtMs:number;nonce:string};
const fail=(why:string):never=>{throw Error('stage-e-'+why);};
const bytes=(v:unknown)=>Buffer.from(canonicalJson(v),'utf8');
const hash=(v:unknown)=>digestTableBytes(bytes(v));
const digest=(v:unknown)=>typeof v==='string'&&/^sha256:[a-f0-9]{64}$/u.test(v)?v:fail('digest');
const name=(v:unknown)=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/u.test(v)?v:fail('identifier');
function authority(trust:Trust){
  const {key}=explicitScopePublicTrust(trust);
  return {reviewerId:name(trust.reviewerId),reviewerKeyDigest:digestTableBytes(key.export({type:'spki',format:'der'}))};
}
function time(w:Window,now:number){
  if(!w||!Number.isSafeInteger(now)||!Number.isSafeInteger(w.issuedAtMs)||!Number.isSafeInteger(w.expiresAtMs)||
    w.issuedAtMs<0||w.issuedAtMs>now||now>=w.expiresAtMs||w.expiresAtMs-w.issuedAtMs>900000||
    typeof w.nonce!=='string'||!/^[a-zA-Z0-9_-]{16,96}$/u.test(w.nonce))return fail('window');
  return {issuedAtMs:w.issuedAtMs,expiresAtMs:w.expiresAtMs,nonce:w.nonce};
}
function signature(message:unknown,sig:string,trust:Trust){
  if(typeof sig!=='string'||!/^[A-Za-z0-9_-]{86}$/u.test(sig))return fail('signature');
  const b=Buffer.from(sig,'base64url');
  if(b.toString('base64url')!==sig||!verify(null,bytes(message),explicitScopePublicTrust(trust).key,b))return fail('signature');
}
function material<T>(message:T){return {message,signingBytesBase64:bytes(message).toString('base64')};}

/** 只接收本进程现场重验且未被篡改的两个证明；已刊出的 JSON 不是证明。 */
export function prepareStageEApproval(preflight:unknown,semantics:unknown,executorDigest:string,trust:Trust,w:Window,now:number){
  if(!isLiveDeclarativePreflight(preflight)||!isVerifiedAssertionSemantics(semantics))return fail('live-proof');
  const p=preflight as Record<string,unknown>,s=semantics as Record<string,unknown>;
  const who=authority(trust),window=time(w,now);
  if((p.planVersion!==2&&p.planVersion!==3&&p.planVersion!==4&&p.planVersion!==5&&p.planVersion!==6&&p.planVersion!==7)||p.verifiedAtMs!==now||s.verifiedAtMs!==now||s.allMapped!==true||
    p.planDigest!==s.planDigest||p.mergeDigest!==s.mergeDigest)return fail('binding');
  if(!s.reviewerId||!p.scopeReviewerId||!s.reviewerKeyDigest||!p.scopeReviewerKeyDigest||
    s.reviewerId===p.scopeReviewerId||s.reviewerKeyDigest===p.scopeReviewerKeyDigest||
    [s.reviewerId,p.scopeReviewerId].includes(who.reviewerId)||[s.reviewerKeyDigest,p.scopeReviewerKeyDigest].includes(who.reviewerKeyDigest))return fail('independence');
  for(const expiry of [s.expiresAtMs,p.scopeExpiresAtMs]){
    if(typeof expiry!=='number'||!Number.isSafeInteger(expiry)||window.expiresAtMs>expiry)return fail('upstream-expiry');
  }
  return material({purpose:'project-stage-e-review-only-v1' as const,...who,...window,
    preflightDigest:digest(p.preflightDigest),semanticsDigest:digest(s.semanticsDigest),mergeDigest:digest(p.mergeDigest),
    planDigest:digest(p.planDigest),executorDigest:digest(executorDigest),executionAuthorized:false as const});
}
const approvals=new WeakMap<object,string>();
const upstreamIdentities=new WeakMap<object,ReadonlySet<string>>();
export function verifyStageEApproval(preflight:unknown,semantics:unknown,executorDigest:string,trust:Trust,w:Window,sig:string,now:number){
  const {message}=prepareStageEApproval(preflight,semantics,executorDigest,trust,w,now);
  signature(message,sig,trust);
  const result={...message,approvalDigest:hash({message,signature:sig}),verifiedAtMs:now,evidenceAuthorized:false as const,
    executed:false as const,productionTrustEstablished:false as const};
  approvals.set(result,hash(result));
  const pf=preflight as Record<string,unknown>,sm=semantics as Record<string,unknown>;
  upstreamIdentities.set(result,new Set([pf.scopeReviewerId,pf.scopeReviewerKeyDigest,sm.reviewerId,sm.reviewerKeyDigest,result.reviewerId,result.reviewerKeyDigest].map(String)));
  return result;
}
type Approval=ReturnType<typeof verifyStageEApproval>;
/** 此许可只准向单机合成工程账本登记一次，不准派发运行。 */
export function prepareStageEEngineeringPermit(a:Approval,trust:Trust,w:Window,now:number){
  if(!a||approvals.get(a)!==hash(a)||a.verifiedAtMs!==now)return fail('live-approval');
  const who=authority(trust),window=time(w,now);
  if(who.reviewerKeyDigest===a.reviewerKeyDigest||who.reviewerId===a.reviewerId)return fail('independence');
  if(window.expiresAtMs>a.expiresAtMs)return fail('upstream-expiry');
  return material({purpose:'project-stage-e-engineering-consumption-only-v1' as const,...who,...window,
    approvalDigest:a.approvalDigest,planDigest:a.planDigest,executorDigest:a.executorDigest,executionAuthorized:false as const});
}
export function verifyStageEEngineeringPermit(a:Approval,trust:Trust,w:Window,sig:string,now:number){
  const {message}=prepareStageEEngineeringPermit(a,trust,w,now);signature(message,sig,trust);
  const result={...message,verifiedAtMs:now,permitDigest:hash({message,signature:sig})};
  permits.set(result,hash(result));return result;
}
const permits=new WeakMap<object,string>();
export type EngineeringPermit=ReturnType<typeof verifyStageEEngineeringPermit>;
export function stageEEngineeringConsumptionKey(p:EngineeringPermit,now:number){
  if(!p||permits.get(p)!==hash(p)||!Number.isSafeInteger(now)||p.verifiedAtMs>now||now>=p.expiresAtMs)return fail('permit');
  // 每份独立 E 审核最多消费一次，换许可方、随机数或签名均不重置。
  return digest(p.approvalDigest).slice(7);
}

/** 仅合成执行器使用；不修改既有工程许可登记的权限。 */
export function assertLiveIndependentDispatchApproval(a:Approval,trust:Trust,now:number){
  if(!a||approvals.get(a)!==hash(a)||!Number.isSafeInteger(now)||now<a.verifiedAtMs||now>=a.expiresAtMs)return fail('live-approval');
  const upstream=upstreamIdentities.get(a),who=authority(trust);
  if(!upstream||upstream.has(who.reviewerId)||upstream.has(who.reviewerKeyDigest))return fail('independence');
  return who;
}
