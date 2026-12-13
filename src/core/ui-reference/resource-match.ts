import {canonicalJson} from '../assets/index.js';
import {digestTableBytes} from '../table-intake/review.js';

type Slot = {elementId:string; stateId:string; resourceRole:'icon'|'image'|'font'; variantId:string};
type Pin = {slot:Slot; bytesDigest:string; sourceRecordDigest:string};
export type ResourceMatchScope = {reference:Pin; observed:Pin; manifestDigest:string};
export const resourceManifestDigest=(reference:Pin,observed:Pin)=>digestTableBytes(Buffer.from(canonicalJson({protocol:'ui-resource-match/v1',reference,observed})));
const digest=(v:unknown)=>typeof v==='string'&&/^sha256:[0-9a-f]{64}$/u.test(v);
const id=(v:unknown)=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,96}$/u.test(v);
const valid=(p:Pin)=>p&&Object.keys(p).sort().join(',')==='bytesDigest,slot,sourceRecordDigest'&&digest(p.bytesDigest)&&digest(p.sourceRecordDigest)&&p.slot&&
  Object.keys(p.slot).sort().join(',')==='elementId,resourceRole,stateId,variantId'&&[p.slot.elementId,p.slot.stateId,p.slot.variantId].every(id)&&['icon','image','font'].includes(p.slot.resourceRole);

/** 只比对上游已核验来源的资源字节。调用方须从独立审核记录取得清单摘要；本函数不验证签名或声称浏览器使用了该资源。 */
export function comparePinnedUiResource(reference:Buffer|null,observed:Buffer|null,scope:ResourceMatchScope){
  const unknown=(reason:string)=>({status:'unknown' as const,reason,formalGate:false as const});
  if(!scope||!valid(scope.reference)||!valid(scope.observed)||!digest(scope.manifestDigest)||resourceManifestDigest(scope.reference,scope.observed)!==scope.manifestDigest)return unknown('manifest-not-verified');
  if(canonicalJson(scope.reference.slot)!==canonicalJson(scope.observed.slot))return unknown('slot-not-comparable');
  if(!Buffer.isBuffer(reference)||!Buffer.isBuffer(observed)||!reference.length||!observed.length)return unknown('resource-unavailable');
  if(reference.length>4194304||observed.length>4194304)return unknown('resource-over-budget');
  if(digestTableBytes(reference)!==scope.reference.bytesDigest||digestTableBytes(observed)!==scope.observed.bytesDigest)return unknown('source-bytes-not-verified');
  return {status:reference.equals(observed)?'identical-bytes' as const:'different-bytes' as const,reason:'source-bytes-only',manifestDigest:scope.manifestDigest,
    referenceRecord:scope.reference.sourceRecordDigest,observedRecord:scope.observed.sourceRecordDigest,formalGate:false as const};
}
