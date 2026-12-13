import type {Buffer} from 'node:buffer';
import type {KeyObject} from 'node:crypto';

export type ReferenceKind = 'figma' | 'static-document' | 'screenshot' | 'reviewed-page' | 'component-spec';
export type FidelityMetric = 'x' | 'y' | 'width' | 'height' | 'gap' | 'padding' | 'margin'
  | 'font-family' | 'font-size' | 'font-weight' | 'line-height' | 'color' | 'background'
  | 'radius' | 'border' | 'shadow' | 'alignment' | 'visibility' | 'occlusion' | 'overflow'
  | 'out-of-viewport' | 'truncation' | 'breakpoint' | 'pixel-difference' | 'display' | 'row-gap' | 'column-gap'
  | 'padding-top' | 'padding-right' | 'padding-bottom' | 'padding-left'
  | 'margin-top' | 'margin-right' | 'margin-bottom' | 'margin-left'
  | 'radius-top-left' | 'radius-top-right' | 'radius-bottom-left' | 'radius-bottom-right'
  | 'border-top' | 'border-right' | 'border-bottom' | 'border-left';
type Value = number|string|boolean;
type Severity = 'info'|'minor'|'major'|'critical';
type Mapping = 'reviewed-exact'|'ambiguous'|'unmapped';
type Context = {
  render:{
    width:number; height:number; dpr:number; language:string; state:string; browser:string;
    dataRevision:string; fontRevision:string; motion:string; scrollX:number; scrollY:number;
  };
  theme:string; scale:number; page:string; scenario:string;
};
export interface UiFidelityReference {
  protocol:'ui-fidelity-reference/v1'; id:string; revision:string; kind:ReferenceKind; sourceId:string;
  sourceDigest:string; context:Context;
  targets:{component:string;actualId:string;mapping:Mapping;
    rules:{metric:FidelityMetric;expected:Value;tolerance:number;severity:Severity}[]}[];
}
/** 只处理调用方已提供的原件，不联网或批准。 */
export interface UiFidelityAdapter {
  readonly kind:ReferenceKind;
  prepare(original:Readonly<Uint8Array>,sourceId:string,revision:string):Promise<UiFidelityReference>;
}
export interface FidelityObservation {
  protocol:'ui-fidelity-observation/v1';runId:string;context:Context;
  values:{actualId:string;metric:FidelityMetric;actual:Value}[];
}
export interface FidelityEvidence {
  id:string;run:{id:string};digest:string;size:number;nature:'raw'|'derived'|'ai-generated';
  kind:'Evidence';type:string;mediaType:string;
}
export type UiReferenceReview = {state:'draft'}|{state:'approved';reviewer:string;signature:string};
export interface FidelityPins {
  referenceDigest:string;runId:string;evidenceId:string;evidenceDigest:string;review:UiReferenceReview;
}
export declare function digestUiFidelityReference(ref:UiFidelityReference,original:Uint8Array):string;
export declare function uiFidelityReviewBytes(referenceDigest:string,reviewer:string):Buffer;
/** 纯比较，不创建证据或放行正式门禁。签名公钥必须由可信调用方独立取得。 */
export declare function compareUiFidelity(ref:UiFidelityReference,original:Uint8Array,pins:FidelityPins,
  record:FidelityEvidence,bytes:Uint8Array,trustedReviewer:KeyObject):{
  status:'failed'|'indeterminate'|'passed';reasons:string[];referenceReview:'draft'|'unverified'|'approved';
  referenceRevision:string;referenceKind:ReferenceKind;referenceId:string;referenceDigest:string;sourceId:string;
  sourceDigest:string;evidenceId:string;evidenceDigest:string;runId:string;formalGate:false;
  findings:{component:string;actualId:string;metric:FidelityMetric;expected:Value;actual:Value|null;delta:number|null;
    tolerance:number;unit:'css-px'|'exact'|'number'|'boolean'|'pixels';severity:Severity;mapping:Mapping;
    reviewRequired:boolean;outcome:'matched'|'different'|'indeterminate'}[];
};
