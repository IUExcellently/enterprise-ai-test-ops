import type {KeyObject} from 'node:crypto';
import type {UiFidelityReference} from './ui-fidelity.js';
export type FormalMetric='width'|'height'|'padding-left'|'padding-right'|'font-size';
export interface FormalUiPins {
  planDigest:string;caseFileDigest:string;referenceDigest:string;targetDigest:string;
  collectorDigest:string;executorDigest:string;evidencePolicyDigest:string;
}
export interface FormalUiInputs {
  planBytes:Uint8Array;caseBytes:Uint8Array;reference:UiFidelityReference;original:Uint8Array;trusted:FormalUiPins;
  referenceReviewer:string;referenceKey:KeyObject;referenceSignature:string;
}
/** 只读校验单个已批准原生用例和结构化 UI 计划，不会创建正式运行或证据。 */
export declare function preflightFormalUi(input:FormalUiInputs):{
  readonly state:'ready-for-independent-runtime-review';readonly caseId:string;readonly caseVersion:number;
  readonly targetId:'synthetic-personnel-search';readonly roleId:'synthetic-guest';readonly mode:'normal'|'fault'|'recovery'|'joint-normal'|'joint-business-fault'|'joint-ui-fault'|'joint-double-fault'|'joint-recovery';
  readonly pageState:'directory-ready';readonly viewport:string;readonly context:UiFidelityReference['context'];readonly pins:FormalUiPins;
  readonly assertions:{id:string;stepId:string;actualId:'searchbox'|'results';metric:FormalMetric}[];readonly maxDurationMs:number;
  readonly executionAuthorized:false;readonly evidenceAuthorized:false;readonly nativeRunId:null;readonly formalGate:'not-run';
};
