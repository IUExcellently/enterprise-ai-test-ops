import { createHash } from 'node:crypto';
import { canonicalJson } from '../assets/digest.js';
import { parseAssetBytes } from '../assets/parse.js';
import type { PinnedRef } from '../assets/index.js';
import type { makeWebScenarioReview } from './web-scenario-review.js';

type Review=ReturnType<typeof makeWebScenarioReview>;
export type ScenarioLimits={maxRequests:number;maxPostRequests:number;maxRequestBytes:number;maxResponseBytes:number;timeoutMs:number;requestTimeoutMs:number};
export type ScenarioPost={step:number;body:string};
export type ScenarioFormalScope={
  fixtureDigests:readonly [string,string,string,string];destinationDigest:string;runnerDigest:string;evidencePolicyDigest:string;
  assets:readonly PinnedRef[];limits:ScenarioLimits;posts:readonly ScenarioPost[];
};
const digest=(s:unknown):s is string=>typeof s==='string'&&/^sha256:[a-f0-9]{64}$/u.test(s);
const deny=():never=>{throw Error('invalid-scenario-authorization');};
const interval=(n:number,min:number,max:number)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
export function bindScenarioExecution(review:Review,scope:ScenarioFormalScope){
  if(review.evidence!=='failure-screenshot'||scope.fixtureDigests.length!==4||
    ![...scope.fixtureDigests,scope.destinationDigest,scope.runnerDigest,scope.evidencePolicyDigest].every(digest)||
    !scope.assets.length||!scope.assets.every(a=>digest(a.digest))||new Set(scope.assets.map(a=>a.id)).size!==scope.assets.length)return deny();
  const l=scope.limits;
  if(!interval(l.maxRequests,1,32)||!interval(l.maxPostRequests,0,12)||l.maxPostRequests>l.maxRequests||
    !interval(l.maxRequestBytes,16,2048)||!interval(l.maxResponseBytes,256,262144)||
    !interval(l.timeoutMs,1000,90000)||!interval(l.requestTimeoutMs,100,l.timeoutMs))return deny();
  const calls=review.operations.filter(op=>op.op==='submit'||op.op==='navigate');
  const posts=calls.filter(op=>op.request.method==='POST');
  if((calls.length+calls.filter(op=>op.request.redirect!==null).length)*review.viewports.length>l.maxRequests||
    posts.length*review.viewports.length>l.maxPostRequests||
    posts.length!==scope.posts.length||new Set(scope.posts.map(p=>p.step)).size!==scope.posts.length)return deny();
  for(const p of scope.posts){
    if(!posts.some(o=>o.step===p.step)||typeof p.body!=='string'||!p.body||Buffer.byteLength(p.body)>l.maxRequestBytes)return deny();
    const pairs=[...new URLSearchParams(p.body)];
    if(new URLSearchParams(pairs).toString()!==p.body||pairs.length<1||pairs.length>12||
      new Set(pairs.map(([k])=>k)).size!==pairs.length||
      pairs.some(([k,v])=>!/^[a-z][a-z0-9_-]{0,39}$/u.test(k)||/(?:password|passwd|token|secret|cookie|auth|credential|api[_-]?key)/iu.test(k)||v.length>96||[...v].some(c=>c.charCodeAt(0)<32||c.charCodeAt(0)===127)))return deny();
  }
  // 固定选择、限制和原始评审内容；公开摘要不代替人工身份。
  const frozen={fixtureDigests:[...scope.fixtureDigests],destinationDigest:scope.destinationDigest,runnerDigest:scope.runnerDigest,
    evidencePolicyDigest:scope.evidencePolicyDigest,assets:scope.assets.map(r=>({id:r.id,version:r.version,digest:r.digest})),
    limits:{maxRequests:l.maxRequests,maxPostRequests:l.maxPostRequests,maxRequestBytes:l.maxRequestBytes,maxResponseBytes:l.maxResponseBytes,
      timeoutMs:l.timeoutMs,requestTimeoutMs:l.requestTimeoutMs},posts:scope.posts.map(p=>({step:p.step,body:p.body}))};
  const executionDigest='sha256:'+createHash('sha256').update('ai-testops:web-scenario-execution:v1\0')
    .update(canonicalJson({reviewDigest:review.reviewDigest,...frozen})).digest('hex');
  return {executionDigest,scope:frozen,reviewDigest:review.reviewDigest} as const;
}
type Binding=ReturnType<typeof bindScenarioExecution>;
export function verifyScenarioGrant(raw:Uint8Array,binding:Binding,round:number,now:number){
  if(!interval(round,1,4)||raw.length>4096)return deny();
  const parsed=parseAssetBytes(raw,'scenario-grant.json','json');
  if(!parsed.ok||!parsed.value||typeof parsed.value!=='object'||Array.isArray(parsed.value))return deny();
  const value=parsed.value as Record<string,unknown>;
  if(Object.keys(value).sort().join(',')!=='approvalId,approvedAt,executionDigest,expiresAt,version'||
    value.version!==1||value.executionDigest!==binding.executionDigest||typeof value.approvalId!=='string'||
    !/^[a-z0-9]{20,48}$/u.test(value.approvalId)||typeof value.approvedAt!=='string'||typeof value.expiresAt!=='string')return deny();
  const from=Date.parse(value.approvedAt),to=Date.parse(value.expiresAt);
  if(!Number.isFinite(from)||!Number.isFinite(to)||new Date(from).toISOString()!==value.approvedAt||
    new Date(to).toISOString()!==value.expiresAt||from>now||to<=now||to-from>3600000)return deny();
  return {roundKey:'scenario'+value.approvalId+'-r'+round,fixtureDigest:binding.scope.fixtureDigests[round-1]!};
}
