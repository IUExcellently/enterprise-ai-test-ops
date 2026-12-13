import {generateKeyPairSync,randomBytes,sign} from 'node:crypto';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {inspectReviewedDispatchExecutor,prepareSyntheticDispatchPermit} from '../../../adapters/playwright/reviewed-dispatch.js';
import {buildBlackboxGraph} from '../../../core/project-blackbox-graph/index.js';
import {createAssetId} from '../../../core/assets/index.js';
import {buildReviewedDispatch} from '../../cli/__fixtures__/reviewed-dispatch-approvals.js';
import {assembleReviewedDispatchRun} from '../../cli/reviewed-dispatch-run.js';
import {prepareReviewedDispatchBatch} from '../../cli/reviewed-dispatch-batch.js';
import {startReviewedForegroundHost} from '../reviewed-foreground-host.js';
import {digestTableBytes} from '../../../core/table-intake/review.js';
/** 仅测试：只接收父进程新建的工程临时目录，不随发行包分发。 */
export async function bootDisposableBatch(dir:string){
    const socketDirectory=join(dir,'s'),assetsDirectory=join(dir,'assets'),runsDirectory=join(dir,'runs'),ledgerDirectory=join(dir,'ledger');
    for(const p of [socketDirectory,assetsDirectory,runsDirectory,ledgerDirectory])mkdirSync(p,{mode:0o700});
    const common={routeId:'dispatch',roleId:'synthetic-guest',viewportId:'desktop-1280x720',regions:['form']};
    // 合成审核替身只提供设计起点；运行结果必须来自实际独立 Chrome。
    const graph=buildBlackboxGraph({version:1,targetId:'synthetic-loopback-dispatch',maxStates:2,maxSteps:1,
      observations:[{...common,controls:['dispatch-method'],facets:['field-hidden','field-optional']},
        {...common,controls:['dispatch-method','delivery-place'],facets:['field-visible','field-required']}],
      actions:['choose-option-dispatch-method']});
    const runner=await inspectReviewedDispatchExecutor('normal');
    const approved=buildReviewedDispatch(graph.checkpoint,graph.digest,runner.executorDigest);
    const review={status:'approved',approval:{by:{type:'human',id:'engineering-fixture-review'},at:new Date(approved.now).toISOString(),scope:'single'}};
    const write=<T extends {id:string}>(asset:T)=>writeFileSync(join(assetsDirectory,asset.id+'.json'),JSON.stringify(asset)+'\n',{mode:0o600,flag:'wx'});
    for(const entry of approved.packet.data.assets){
      const asset=entry.value as {id:string;kind:string};
      if(asset.kind==='Requirement'||asset.kind==='AcceptanceCriterion')write({...asset,review});
    }
    write({...approved.merge.caseDraft,id:approved.merge.caseAssetId,review});
    const gateId='gate-engineering-runtime';
    write({schemaVersion:1,version:1,kind:'QualityGatePolicy',id:gateId,title:'受信合成工程门禁',
      origin:{method:'manual',createdBy:{type:'human',id:'engineering-author'},createdAt:new Date(approved.now).toISOString()},review,
      rules:[{id:'cases',type:'cases-passed',level:'blocking',params:{}},
        {id:'proof',type:'required-evidence',level:'blocking',params:{testTypes:['ui'],evidenceTypes:['other']}}]});
    const input={runsDirectory,assetsDirectory,gateId,gateVersion:1,merge:approved.merge},{approval,planBytes}=approved;
    const {contextDigest,evidencePolicyDigest}=assembleReviewedDispatchRun(input,{approval,planBytes});
    const spec={mode:'normal' as const,runId:createAssetId('TestRun'),ledgerDirectory,contextDigest,evidencePolicyDigest};
    const signer=generateKeyPairSync('ed25519'),trust={reviewerId:'independent-runtime-fixture',
      publicKeyPem:signer.publicKey.export({type:'spki',format:'pem'}).toString()};
    const now=Date.now(),window={issuedAtMs:now,expiresAtMs:approval.expiresAtMs,nonce:randomBytes(16).toString('hex')};
    const permit=prepareSyntheticDispatchPermit(approval,planBytes,spec,trust,window,now);
    const signature=sign(null,Buffer.from(permit.signingBytesBase64,'base64'),signer.privateKey).toString('base64url');
    const ledgerRoot=join(dir,'batch-ledger');mkdirSync(ledgerRoot,{mode:0o700});
    const batch={batchId:'owned-crash-test',entries:[{input,runtime:{approval,planBytes,spec,trust,window,signature},dependsOn:[]}],maxCases:1,maxUnits:6,deadlineMs:approval.expiresAtMs};
    const k=generateKeyPairSync('ed25519'),batchTrust={reviewerId:'separate-batch-reviewer',publicKeyPem:k.publicKey.export({format:'pem',type:'spki'}).toString()};
    const sig=sign(null,Buffer.from(prepareReviewedDispatchBatch(batch,ledgerRoot,batchTrust).signingBytesBase64,'base64'),k.privateKey).toString('base64url');
    const path=join(dir,'host.json'),config=Buffer.from(JSON.stringify({version:1,directory:socketDirectory,ledgerRoot,ttlMs:90000,
      batchReviewerDigest:digestTableBytes(k.publicKey.export({format:'der',type:'spki'}))}));
    writeFileSync(path,config,{mode:0o600,flag:'wx'});
    await startReviewedForegroundHost(path,digestTableBytes(config),{batch,trust:batchTrust,signature:sig});
    return {runId:spec.runId,batchId:batch.batchId,trust:batchTrust,ledgerRoot,directory:socketDirectory};
}
