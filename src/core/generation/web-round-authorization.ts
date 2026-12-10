import { canonicalJson } from '../assets/digest.js';
import { parseAssetBytes } from '../assets/parse.js';
import type { makeWebFormalBinding } from './web-formal-binding.js';

const MAX_BYTES=4096;
const MAX_VALIDITY=60*60*1000;
type Binding=ReturnType<typeof makeWebFormalBinding>;
type AuthoritySnapshot=Pick<Binding,'target'|'executionDigest'|'reviewDigest'|'caseRef'|'gateRef'|'configurations'|
  'budget'|'evidence'|'evidencePolicyDigest'|'actorApprovedOperations'>;

export interface WebRoundApproval {
  version:1;
  approvalId:string;
  approvedAt:string;
  expiresAt:string;
  scope:AuthoritySnapshot;
  fixtureDigest:string;
  destinationDigest:string;
}
const reject=():never=>{throw new Error('web-approval-unverified');};
function utc(v:unknown) {
  if(typeof v!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/u.test(v))return reject();
  const t=Date.parse(v);
  if(!Number.isFinite(t)||new Date(t).toISOString()!==v)return reject();
  return t;
}

function approvedScope(b:Binding):AuthoritySnapshot {
  return {target:b.target,executionDigest:b.executionDigest,reviewDigest:b.reviewDigest,caseRef:b.caseRef,gateRef:b.gateRef,
    configurations:b.configurations,budget:b.budget,evidence:b.evidence,evidencePolicyDigest:b.evidencePolicyDigest,actorApprovedOperations:b.actorApprovedOperations};
}

/**
 * 只校验可信审批端点交来的字节并给出一个轮次键，不签发审批、不验证人的身份。
 * 生产调用者必须先证明来源可信，并在实际启动前原子消费 roundKey，审查结果/本地自报 JSON 不构成授权。
 */
export function verifyWebRoundApproval(input:{
  binding:Binding; approvalBytes:Uint8Array; round:number; now:number; fixtureDigest:string; destinationDigest:string;
}) {
  const {binding,approvalBytes,round,now,fixtureDigest,destinationDigest}=input;
  if(!Number.isSafeInteger(round)||round<1||round>binding.budget.rounds||
    !Number.isSafeInteger(now)||now<0||approvalBytes.byteLength>MAX_BYTES)return reject();
  const data=parseAssetBytes(approvalBytes,'web-approval.json','json');
  if(!data.ok||data.value===null||typeof data.value!=='object'||Array.isArray(data.value))return reject();
  const value=data.value as Record<string,unknown>;
  if(Object.keys(value).sort().join(',')!=='approvalId,approvedAt,destinationDigest,expiresAt,fixtureDigest,scope,version'||value.version!==1||
    !/^sha256:[0-9a-f]{64}$/u.test(fixtureDigest)||!/^sha256:[0-9a-f]{64}$/u.test(destinationDigest)||
    value.fixtureDigest!==fixtureDigest||value.destinationDigest!==destinationDigest||
    typeof value.approvalId!=='string'||!/^[a-z0-9]{20,64}$/u.test(value.approvalId))return reject();
  const started=utc(value.approvedAt), expired=utc(value.expiresAt);
  if(started>now||expired<=now||expired-started>MAX_VALIDITY||
    canonicalJson(value.scope)!==canonicalJson(approvedScope(binding)))return reject();
  return {roundKey:value.approvalId+'-r'+round,round,expiresAt:new Date(expired).toISOString(),
    receiptVerified:true as const,sourceAuthorityVerified:false as const,executionAuthorized:false as const};
}
