import {generateKeyPairSync,randomUUID,sign} from 'node:crypto';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createAssetId} from '../../../core/assets/index.js';
import type {FormalUiInputs} from '../../../core/ui-reference/formal-preflight.js';
import {assembleFormalUiArtifacts} from '../formal-ui-store.js';
import {prepareFormalUiPermit} from '../formal-ui-permit.js';
/** 仅限仓内固定合成工程，新鲜签署，不是外部用户或生产权限。 */
export function makeEngineeringUiRun(base:string,entry:FormalUiInputs,buildDigest:string,batchId='synthetic-personnel-batch'){
 const scope={assetsDigest:'',buildDigest,runId:createAssetId('TestRun'),batchId,project:'first-party',application:'personnel',gateId:'gate-directory-ui',nonce:randomUUID(),
  notBefore:new Date(Date.now()-1000).toISOString(),notAfter:new Date(Date.now()+120000).toISOString(),ledgerDirectory:join(base,'ui-ledger'),assetsDirectory:join(base,'ui-assets'),runsDirectory:join(base,'ui-runs')};
 for(const d of [scope.ledgerDirectory,scope.assetsDirectory,scope.runsDirectory])mkdirSync(d,{mode:0o700});
 const tc=JSON.parse(Buffer.from(entry.caseBytes).toString()) as {id:string;origin:unknown;review:unknown};
 const header={schemaVersion:1,version:1,origin:tc.origin,review:tc.review};
 const put=(id:string,doc:unknown)=>writeFileSync(join(scope.assetsDirectory,id+'.json'),JSON.stringify(doc),{mode:0o600,flag:'wx'});
 writeFileSync(join(scope.assetsDirectory,tc.id+'.json'),entry.caseBytes,{mode:0o600,flag:'wx'});
 put('req-directory',{...header,id:'req-directory',kind:'Requirement',title:'合成人员目录显示',priority:'high'});
 put('ac-directory',{...header,id:'ac-directory',kind:'AcceptanceCriterion',requirement:{id:'req-directory',version:1},title:'显示人员查询和列表',statement:'按批准的组件规范显示人员查询和结果列表',priority:'high',verification:'automated'});
 put(scope.gateId,{...header,id:scope.gateId,kind:'QualityGatePolicy',title:'合成 UI 数值门禁',rules:[
  {id:'ui-passed',type:'cases-passed',level:'blocking',params:{}},{id:'ui-evidence',type:'required-evidence',level:'blocking',params:{testTypes:['ui'],evidenceTypes:['other']}}]});
 scope.assetsDigest=assembleFormalUiArtifacts(entry,scope).assetsDigest;
 const exec=generateKeyPairSync('ed25519'),evidence=generateKeyPairSync('ed25519'),trust={runReviewer:'synthetic-run-review',evidenceReviewer:'synthetic-evidence-review',runKey:exec.publicKey,evidenceKey:evidence.publicKey};
 const b=prepareFormalUiPermit(entry,scope,trust);
 return {scope,trust,sigs:{run:sign(null,b.run,exec.privateKey).toString('base64'),evidence:sign(null,b.evidence,evidence.privateKey).toString('base64')}};
}
