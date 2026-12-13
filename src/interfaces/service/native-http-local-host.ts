import type {SyntheticBearerResolver} from '../../adapters/http-api/synthetic-bearer.js';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {canonicalJson} from '../../core/assets/index.js';
import {readReviewFile} from '../cli/review-bundle.js';
import type {UiAuthority,UiSignatures} from './formal-ui-permit.js';
import {publishApiRuntimeEndpoint} from './native-api-local-host.js';
import {executeNativeHttp,prepareNativeHttp,snapshotNativeHttpTarget,verifyNativeHttp,type NativeHttpScope,type NativeHttpTarget} from './native-http.js';
import {readNativeApiClosure} from './native-api-readback.js';
import {startRegisteredLocalRuntime} from './reviewed-runtime.js';

/** 同一私有消费者协议；普通消费者只获得端点，不能改目录、地址、签署、公钥或报告内容。 */
export async function startNativeHttpLocalHost(options:{
  directory:string;taskId:string;scope:NativeHttpScope;trust:UiAuthority;signatures:UiSignatures;target:NativeHttpTarget;ttlMs?:number;resolveSecret?:SyntheticBearerResolver;
}){
  const scope={...options.scope},trust={...options.trust},signatures={...options.signatures},target=snapshotNativeHttpTarget(options.target);
  const resolveSecret=options.resolveSecret;
  if((target.kind==='synthetic-bearer')!==(typeof resolveSecret==='function'))throw Error('native-http-secret-resolver-rejected');
  verifyNativeHttp(scope,trust,signatures,target);
  const prepared=prepareNativeHttp(scope,trust,target);
  const {catalog,engine}=prepared;
  const approvalDigest='sha256:'+createHash('sha256').update(prepared.run).update(prepared.evidence).digest('hex');
  const service=await startRegisteredLocalRuntime({
    directory:options.directory,taskId:options.taskId,ttlMs:options.ttlMs??120_000,expiresAtMs:Date.parse(scope.notAfter),
    identity:{runId:scope.runId,taskId:options.taskId,approvalDigest},
    execute:async()=>{
      const result=await executeNativeHttp(scope,trust,signatures,target,resolveSecret);
      if(result.status!=='completed'||result.dir!==join(scope.runsDirectory,scope.runId))throw Error('native-http-incomplete');
      const exact = (receipt: Buffer, object: object) => receipt.equals(Buffer.from(canonicalJson(object)+'\n'));
      const hash=(bytes:Buffer)=>'sha256:'+createHash('sha256').update(bytes).digest('hex');
      if(!exact(readReviewFile(join(result.dir,'approval-binding.txt'),32768),
          {run:prepared.run.toString(),evidence:prepared.evidence.toString(),signatures})||
         !exact(readReviewFile(join(scope.ledgerDirectory,engine+'-'+scope.nonce+'.used'),2048),
          {runId:scope.runId,run:hash(prepared.run),evidence:hash(prepared.evidence)}))throw Error('native-http-receipt-invalid');
      const {assessment:a,row}=readNativeApiClosure(result.dir,scope.runId,scope.caseId,catalog);
      if(!((row.status==='Passed'&&a.gate.outcome==='passed')||(row.status==='Failed'&&a.gate.outcome==='blocked')))throw Error('native-http-incomplete');
      return {state:'completed',runId:scope.runId,status:row.status,gate:a.gate.outcome};
    },
  });
  return publishApiRuntimeEndpoint(options.directory,service);
}
