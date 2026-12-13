import {jointPersonnelModes,type JointPersonnelMode} from '../ui-reference/personnel-scenario.js';
import {createHash, verify} from 'node:crypto';
import {canonicalJson} from '../assets/digest.js';
import {explicitScopePublicTrust} from '../project-scope-review/detached.js';
import {parseBoundedV6, type CapabilityCatalog, type NativeCapability} from './bounded-v6.js';

const fail=():never=>{throw Error('reviewed-v6-catalog-rejected');};
const hash=(b:Uint8Array)=>'sha256:'+createHash('sha256').update(b).digest('hex');
const digest=(v:unknown):v is string=>typeof v==='string'&&/^sha256:[0-9a-f]{64}$/u.test(v)&&v.length===71;
const id=(v:unknown):v is string=>typeof v==='string'&&v.length<=80&&/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/u.test(v);
const record=(v:unknown):Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:fail();
const keys=(v:Record<string,unknown>,ks:string[])=>Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const literal=(v:unknown,empty=false):v is string=>typeof v==='string'&&(empty||v.trim().length>0)&&v.length<=80&&
  v.normalize('NFC')===v&&[...v].every(c=>c.codePointAt(0)!>=32&&c.codePointAt(0)!==127);
const choices=(v:unknown,empty=false):string[]=>Array.isArray(v)&&v.length<=64&&v.every(s=>literal(s,empty))&&
  new Set(v).size===v.length?v:fail();
function parse(bytes:Uint8Array){
  if(!bytes.length||bytes.length>65536)return fail();
  const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes),v=record(JSON.parse(text));
  // 只接受规范编码；拒绝重复 JSON 键、异编码及解析后被隐式改写的字节。
  if(canonicalJson(v)!==text||!keys(v,['version','targetId','revision','fixtureDigests','controls'])||v.version!==1||
    !id(v.targetId)||!v.targetId.startsWith('synthetic-')||!Number.isSafeInteger(v.revision)||Number(v.revision)<1)return fail();
  const pins=record(v.fixtureDigests),controls=record(v.controls),catalog:Record<string,NativeCapability>=Object.create(null) as Record<string,NativeCapability>;
  if(!(keys(pins,['normal','fault','recovery'])||v.targetId==='synthetic-personnel-search'&&keys(pins,[...jointPersonnelModes]))||!Object.values(pins).every(digest)||
    Object.keys(controls).length<1||Object.keys(controls).length>64)return fail();
  for(const [label,raw] of Object.entries(controls)){
    if(!literal(label)||['__proto__','constructor','prototype'].includes(label))return fail();
    const c=record(raw);
    if(c.kind==='checkbox'&&keys(c,['kind']))catalog[label]={kind:'checkbox'};
    else if(c.kind==='select'&&keys(c,['kind','options'])){const options=choices(c.options);if(!options.length)return fail();catalog[label]={kind:'select',options};}
    else if(c.kind==='text'&&keys(c,['kind','tokens']))catalog[label]={kind:'text',tokens:choices(c.tokens,true)};
    else if(c.kind==='list'&&keys(c,['kind','items']))catalog[label]={kind:'list',items:choices(c.items)};
    else return fail();
  }
  return {targetId:v.targetId,revision:Number(v.revision),pins,catalog:catalog as CapabilityCatalog};
}
type Approval={reviewerId:string;issuedAtMs:number;expiresAtMs:number};
/** 只准备离线目录审签载荷。目录绑定三个版本的目标字节，不授予执行、文件读取、浏览器或采证权限。 */
export function prepareV6CatalogReview(bytes:Uint8Array,approval:Approval){
  const c=parse(bytes);
  if(!id(approval.reviewerId)||!Number.isSafeInteger(approval.issuedAtMs)||approval.issuedAtMs<0||
    !Number.isSafeInteger(approval.expiresAtMs)||approval.expiresAtMs<=approval.issuedAtMs||
    approval.expiresAtMs-approval.issuedAtMs>86400000)return fail();
  const catalogDigest=hash(bytes);
  const payload={purpose:'ai-testops:synthetic-v6-catalog-review:v1',catalogDigest,targetId:c.targetId,
    revision:c.revision,reviewerId:approval.reviewerId,issuedAtMs:approval.issuedAtMs,expiresAtMs:approval.expiresAtMs};
  return {payload,signingBytesBase64:Buffer.from(canonicalJson(payload)).toString('base64')};
}
/** 独立宿主传入当前选定目录摘要和审核公钥；原始目标字节由宿主提供，不接受 URL、路径或可加载模块。 */
export function preflightReviewedV6Catalog(input:{
  catalogBytes:Uint8Array;fixtureBytes:Uint8Array;mode:'normal'|'fault'|'recovery'|JointPersonnelMode;plan:unknown;stepIds:readonly string[];
  approval:Approval;signature:string;
},trust:{catalogDigest:string;reviewerId:string;publicKeyPem:string},now:number){
  const p=record(input.plan),c=parse(input.catalogBytes);
  const {payload,signingBytesBase64}=prepareV6CatalogReview(input.catalogBytes,input.approval);
  const allowedFields=['version','targetId','operations','assertions','maxOperations','caseId','caseVersion','roleId','viewportId','evidence','maxDurationMs'];
  if(Object.keys(p).some(k=>!allowedFields.includes(k))||!digest(trust.catalogDigest)||trust.catalogDigest!==payload.catalogDigest||trust.reviewerId!==payload.reviewerId||
    !Number.isSafeInteger(now)||now<payload.issuedAtMs||now>=payload.expiresAtMs||p.targetId!==c.targetId||
    !Object.hasOwn(c.pins,input.mode)||input.fixtureBytes.length<1||input.fixtureBytes.length>1048576||
    hash(input.fixtureBytes)!==c.pins[input.mode]||typeof input.signature!=='string'||input.signature.length!==86||
    !/^[A-Za-z0-9_-]+$/u.test(input.signature))return fail();
  const sig=Buffer.from(input.signature,'base64url');
  if(sig.toString('base64url')!==input.signature||!verify(null,Buffer.from(signingBytesBase64,'base64'),
    explicitScopePublicTrust(trust).key,sig))return fail();
  const steps=parseBoundedV6(input.plan,input.stepIds,c.catalog);
  return {status:'verified-preflight' as const,targetId:c.targetId,revision:c.revision,catalogDigest:payload.catalogDigest,
    fixtureDigest:c.pins[input.mode] as string,mode:input.mode,stepCount:steps.length,executionAuthorized:false as const,evidenceAuthorized:false as const};
}
