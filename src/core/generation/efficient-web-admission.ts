import {createHash,KeyObject,verify} from 'node:crypto';
import {canonicalJson} from '../assets/digest.js';
import {prepareEfficientWebReviewV2} from './efficient-web-review-v2.js';

type Documents=Parameters<typeof prepareEfficientWebReviewV2>[2];
type Pin={author:string;key:KeyObject};
export type WebAdmissionPins={reviewer:Pin;authorizer:Pin};
export type WebAdmissionBinding={
  fixtureDigest:string;executorDigest:string;isolationDigest:string;evidencePolicyDigest:string;
  projectId:string;runId:string;nonce:string;notBeforeMs:number;expiresMs:number;timeoutMs:number;maxRequests:number;
};
const deny=():never=>{throw Error('invalid-efficient-web-admission');};
const hash=(data:string|Uint8Array)=>'sha256:'+createHash('sha256').update(data).digest('hex');

function identity({author,key}:Pin){
  if(typeof author!=='string'||!/^[a-z][a-z0-9_-]{1,63}$/u.test(author)||!(key instanceof KeyObject)||
    key.type!=='public'||key.asymmetricKeyType!=='ed25519')return deny();
  return {author,keyDigest:hash(key.export({format:'der',type:'spki'}))};
}

/** 仅由宿主传入独立信任根与实际资源摘要，不接受审批包提供密钥、时钟或已计算的预审结果。 */
export function prepareEfficientWebAdmissionV2(plan:unknown,scopeBytes:Uint8Array,documents:Documents,
  binding:WebAdmissionBinding,pins:WebAdmissionPins){
  const {fixtureDigest,executorDigest,isolationDigest,evidencePolicyDigest,projectId,runId,nonce,notBeforeMs,expiresMs,timeoutMs,maxRequests}=binding;
  const fixed={fixtureDigest,executorDigest,isolationDigest,evidencePolicyDigest,projectId,runId,nonce,notBeforeMs,expiresMs,timeoutMs,maxRequests};
  if(canonicalJson(fixed)!==canonicalJson(binding)||
    ![fixtureDigest,executorDigest,isolationDigest,evidencePolicyDigest].every(d=>typeof d==='string'&&/^sha256:[0-9a-f]{64}$/u.test(d))||
    ![projectId,runId].every(id=>typeof id==='string'&&/^[a-z][a-z0-9_-]{1,63}$/u.test(id))||
    expiresMs>253402300799999||typeof nonce!=='string'||!/^[0-9a-f]{64}$/u.test(nonce)||
    ![notBeforeMs,expiresMs,timeoutMs,maxRequests].every(Number.isSafeInteger)||notBeforeMs<0||
    expiresMs-notBeforeMs>900000||expiresMs-notBeforeMs<timeoutMs||timeoutMs<1||timeoutMs>90000||
    maxRequests<1||maxRequests>64)return deny();
  const reviewer=identity(pins.reviewer);
  const authorizer=identity(pins.authorizer);
  if(reviewer.author===authorizer.author||reviewer.keyDigest===authorizer.keyDigest)return deny();
  const review=prepareEfficientWebReviewV2(plan,scopeBytes,documents);
  const materials=documents.map(({source,bytes})=>({source,digest:hash(bytes)}));
  const packet=canonicalJson({review,materials,binding:fixed,notBefore:new Date(notBeforeMs).toISOString(),expires:new Date(expiresMs).toISOString(),reviewer,authorizer,maxRuns:1});
  const packageKey=hash('ai-testops:web-v2:package\0'+packet);
  const replayKey=hash('ai-testops:web-v2:run\0'+canonicalJson({projectId,runId}));
  return {reviewDigest:review.reviewDigest,packageKey,replayKey,
    reviewerMessage:Buffer.from('ai-testops:web-v2:reviewer\0'+packageKey),
    authorizerMessage:Buffer.from('ai-testops:web-v2:authorizer\0'+packageKey)};
}

/** 只读验签可重复；原子消费、隔离实证和正式授权均不在本函数内。 */
export function verifyEfficientWebAdmissionV2(plan:unknown,scopeBytes:Uint8Array,documents:Documents,
  binding:WebAdmissionBinding,pins:WebAdmissionPins,signatures:{reviewer:Uint8Array;authorizer:Uint8Array},nowMs:number){
  const packet=prepareEfficientWebAdmissionV2(plan,scopeBytes,documents,binding,pins);
  if(!Number.isSafeInteger(nowMs)||nowMs<binding.notBeforeMs||binding.expiresMs-nowMs<binding.timeoutMs||
    Object.keys(signatures).sort().join(',')!=='authorizer,reviewer'||
    ![signatures.reviewer,signatures.authorizer].every(s=>s instanceof Uint8Array&&s.byteLength===64)||
    !verify(null,packet.reviewerMessage,pins.reviewer.key,signatures.reviewer)||
    !verify(null,packet.authorizerMessage,pins.authorizer.key,signatures.authorizer))return deny();
  return Object.freeze({replayKey:packet.replayKey,packageKey:packet.packageKey,reviewDigest:packet.reviewDigest,
    outcome:'admission-candidate',executionAllowed:false,executionAuthorized:false,evidenceAuthorized:false,consumed:false} as const);
}
