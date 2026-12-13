import {join} from 'node:path';
import type {JointHostScope} from '../native-joint-service.js';
/** 仅供签署登记工程测试，不包含可派发原生许可。 */
export function nativeJointFixtureScope(base:string,businessId:string,uiId:string):JointHostScope{
 const d='sha256:'+'a'.repeat(64);
 return {ledgerRoot:join(base,'ledger'),businessRuns:join(base,'business'),uiRuns:join(base,'ui'),businessReviewDigest:d,
  uiPermitDigest:'sha256:'+'b'.repeat(64),notBefore:Date.now()-1000,expiresAt:Date.now()+60000,
  admission:{version:1,kind:'same-source-joint-admission',batchId:'joint-service-test',context:{project:'first-party',
    application:'personnel',environment:'trusted-synthetic',buildDigest:d,targetDigest:d,actorRole:'synthetic-guest',
    page:'synthetic-personnel-search',state:'directory-ready',browser:'chromium-158.0.8127.37',width:1280,height:720,dpr:1},
   cases:(['business','ui'] as const).map(lane=>({lane,runId:lane==='business'?businessId:uiId,caseId:'tc-test-'+lane,caseVersion:1,assetDigest:d,planDigest:d,requiredAssertions:['metric']}))}};
}
