/** 同账户私有前台托管，不证明跨账户生产隔离。 */
export type Digest = `sha256:${string}`;
export interface PublicTrust {reviewerId:string;publicKeyPem:string}
declare const live:unique symbol;
/** 独立审核适配器交付的活批次；JSON 反序列化不能重建批准。 */
export interface ReviewedBatch {readonly [live]:true}
export interface HostConfig {directory:string;ledgerRoot:string;batchReviewerDigest:string;ttlMs:number}
export function inspectForegroundHostConfig(path:string,expectedDigest:Digest):HostConfig;
export function prepareReviewedDispatchBatch(batch:ReviewedBatch,root:string,trust:PublicTrust):{signingBytesBase64:string;message:Readonly<Record<string,unknown>>};
export function startReviewedForegroundHost(path:string,expectedDigest:Digest,task:{batch:ReviewedBatch;trust:PublicTrust;signature:string}):Promise<{batchId:string;endpoint:string;stop():Promise<void>}>;
export type HostState='ready'|'running'|'indeterminate'|'completed';
export interface HostStatus {state:HostState;batchId:string;gate?:'passed'|'blocked';cases?:ReadonlyArray<{caseId:string;status:string;runId:string|null}>}
export function callReviewedBatchService(op:'health'|'status'|'submit',endpoint:string):Promise<HostStatus>;
export function callReviewedBatchService(op:'report',endpoint:string):Promise<HostStatus&{report:Readonly<Record<string,unknown>>;reportDigest:Digest}>;
export function stageReviewedHostConfig(root:string,source:string,digest:Digest):{path:string;digest:Digest;created:boolean};
export function selectReviewedHostRevision(root:string,digest:Digest):{path:string;digest:Digest;started:false;productionTrustEstablished:false};
export function inspectProvisionedDeployment(input:{serviceUid:number;reviewerUid:number;clientUid:number;serviceRoot:string;reviewRoot:string;clientRoot:string}):{status:'directory-metadata-only'|'blocked-missing-or-mismatched-provisioning';serviceRootVerified:boolean;reviewRootVerified:boolean;clientRootVerified:boolean;crossUidTransportVerified:false;productionTrustEstablished:false;changedSystem:false};
export interface BatchLocator {directory:string;ledgerRoot:string;batchId:string;trust:PublicTrust;expectedHead:string|null}
export type RecoveryLocator=BatchLocator&{runId:string};
export function inspectReviewedBatchRecovery(input:RecoveryLocator):Promise<{state:string;notice:Readonly<Record<string,unknown>>;noticeDigest:Digest;replayAllowed:false}>;
export function recordReviewedBatchRecovery(input:RecoveryLocator,review:{trust:PublicTrust;signature:string}):Promise<{state:string;runId:string;head:string|null;replayAllowed:false}>;
export function readReviewedBatchHandoff(input:BatchLocator,repairTrust?:PublicTrust):Promise<{version:1;batchId:string;ledgerHead:string|null;originalReport:Readonly<Record<string,unknown>>|null;rows:ReadonlyArray<{caseId:string;runId:string;state:string;source:'original-service'|'independent-manual'|'pending';outcome:string|null;noticeDigest:Digest|null}>;batchGateUpdated:false;replayAllowed:false}>;
/** 只读登记预检；不注册、不启动、不消费许可，不等于跨账户信任。 */
export function inspectReviewedHostReadiness(path:string,expectedDigest:Digest,trust:PublicTrust,batchId:string):{
  version:1;status:'ready-for-registration'|'blocked';reviewerMatches:boolean;directoryEmpty:boolean;
  alreadyRegistered:boolean;socketPathFits:boolean;executionAuthorized:false;changedSystem:false;productionTrustEstablished:false
};
/** 目录审签和预检不授予正式业务运行、截图或采证权限。时间窗为左闭右开。 */
export interface V6CatalogApproval {reviewerId:string;issuedAtMs:number;expiresAtMs:number}
export function prepareV6CatalogReview(bytes:Uint8Array,approval:V6CatalogApproval):{
  payload:{purpose:string;catalogDigest:string;targetId:string;revision:number;reviewerId:string;issuedAtMs:number;expiresAtMs:number};
  signingBytesBase64:string
};
export function preflightReviewedV6Catalog(input:{
  catalogBytes:Uint8Array;fixtureBytes:Uint8Array;mode:'normal'|'fault'|'recovery'|'joint-normal'|'joint-business-fault'|'joint-ui-fault'|'joint-double-fault'|'joint-recovery';plan:unknown;stepIds:readonly string[];
  approval:V6CatalogApproval;signature:string
},trust:PublicTrust&{catalogDigest:string},now:number):{
  status:'verified-preflight';targetId:string;revision:number;catalogDigest:string;fixtureDigest:string;mode:'normal'|'fault'|'recovery'|'joint-normal'|'joint-business-fault'|'joint-ui-fault'|'joint-double-fault'|'joint-recovery';
  stepCount:number;executionAuthorized:false;evidenceAuthorized:false
};
