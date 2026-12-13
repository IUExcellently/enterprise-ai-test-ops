import {createHash,generateKeyPairSync,randomBytes,sign} from 'node:crypto';
import {mkdirSync,mkdtempSync,realpathSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {expect,it} from 'vitest';
import {canonicalJson,createAssetId} from '../../core/assets/index.js';
import {resolveReviewedViewport} from '../../core/project-explorer/reviewed-viewport.js';
import {jointPersonnelModes} from '../../core/ui-reference/personnel-scenario.js';
import {reviewedFixtureBytes} from '../../adapters/playwright/reviewed-dispatch-assets.js';
import {inspectReviewedDispatchExecutor,prepareSyntheticDispatchPermit} from '../../adapters/playwright/reviewed-dispatch.js';
import {buildReviewedPersonnel,designJointPersonnelGraph} from './__fixtures__/reviewed-personnel-approvals.js';
import {assembleReviewedDispatchRun,runReviewedDispatchInStore} from './reviewed-dispatch-run.js';
import {readReviewedDispatchClosure} from './reviewed-dispatch-closure.js';

const target='synthetic-personnel-search',viewIds=['desktop','tablet','mobile'] as const;
it('五份独立包内文档、三档受审视口；其他目标或版本不可扩大范围',()=>{
  expect(new Set(jointPersonnelModes.map(m=>createHash('sha256').update(reviewedFixtureBytes(m,target)).digest('hex'))).size).toBe(5);
  expect(viewIds.map(id=>resolveReviewedViewport(id,target,6))).toEqual([{width:1440,height:900,dpr:1},{width:768,height:1024,dpr:1},{width:390,height:844,dpr:1}]);
  for(const id of viewIds){
    for(const version of [3,4,5,7])expect(()=>resolveReviewedViewport(id,target,version)).toThrow();
    expect(()=>resolveReviewedViewport(id,'synthetic-training-session',6)).toThrow();
    const graph=designJointPersonnelGraph(id),draft=buildReviewedPersonnel(graph.checkpoint,graph.digest,'sha256:'+'1'.repeat(64),Date.now(),'personnel-search',graph.digest,6,id);
    expect(draft.plan.viewportId).toBe(id);
    expect(draft.plan.assertions).toHaveLength(9);
  }
  expect(()=>resolveReviewedViewport('800x600',target,6)).toThrow();
  expect(()=>reviewedFixtureBytes('joint-normal','synthetic-room-booking')).toThrow();
});

// 此开关只供收到本轮明确授权后人工调用；默认不启动浏览器，不产生证据。
it.skipIf(process.env.TESTOPS_APPROVED_JOINT_BUSINESS_MATRIX!=='1'||process.platform!=='darwin')('受审人员业务五场景三视口，各自独立原生运行；不派发 UI',async()=>{
  const root=realpathSync(mkdtempSync('/private/tmp/testops-joint-business-'));
  for(const viewportId of viewIds)for(const mode of jointPersonnelModes){
    const base=join(root,viewportId+'-'+mode),assetsDirectory=join(base,'assets'),runsDirectory=join(base,'runs'),ledgerDirectory=join(base,'permit');
    for(const p of [base,assetsDirectory,runsDirectory,ledgerDirectory])mkdirSync(p,{mode:0o700});
    const graph=designJointPersonnelGraph(viewportId),component=await inspectReviewedDispatchExecutor(mode,target,viewportId);
    const draft=buildReviewedPersonnel(graph.checkpoint,graph.digest,component.executorDigest,Date.now(),'personnel-search',graph.digest,6,viewportId);
    const {merge,planBytes,approval}=draft,gateId='gate-joint-engineering',at=new Date(draft.now).toISOString(),by={type:'human',id:'joint-matrix-fixture-review'};
    const review={status:'approved',approval:{by,at,scope:'single'}};
    const write=<T extends {id:string}>(a:T)=>writeFileSync(join(assetsDirectory,a.id+'.json'),JSON.stringify(a)+'\n',{mode:0o600,flag:'wx'});
    for(const entry of draft.packet.data.assets){
      const a=entry.value as {id:string;kind:string};
      if(a.kind==='Requirement'||a.kind==='AcceptanceCriterion')write({...a,review});
    }
    write({...merge.caseDraft,id:merge.caseAssetId,review});
    write({schemaVersion:1,version:1,kind:'QualityGatePolicy',id:gateId,title:'人员业务工程门禁',
      origin:{method:'manual',createdBy:{type:'human',id:'matrix-author'},createdAt:at},review,
      rules:[{id:'cases',type:'cases-passed',level:'blocking',params:{}},{id:'evidence',type:'required-evidence',level:'blocking',params:{testTypes:['ui'],evidenceTypes:['other']}}]});
    const input={assetsDirectory,runsDirectory,gateId,gateVersion:1,merge};
    const {contextDigest,evidencePolicyDigest,test,gate}=assembleReviewedDispatchRun(input,{planBytes,approval});
    const keys=generateKeyPairSync('ed25519'),trust={reviewerId:'matrix-fixture-permit',publicKeyPem:keys.publicKey.export({format:'pem',type:'spki'}).toString()};
    const spec={mode,runId:createAssetId('TestRun'),contextDigest,evidencePolicyDigest,ledgerDirectory};
    const now=Date.now(),window={issuedAtMs:now,expiresAtMs:approval.expiresAtMs,nonce:randomBytes(16).toString('hex')};
    const prepared=prepareSyntheticDispatchPermit(approval,planBytes,spec,trust,window,now);
    const signature=sign(null,Buffer.from(prepared.signingBytesBase64,'base64'),keys.privateKey).toString('base64url');
    await runReviewedDispatchInStore(input,{planBytes,approval,spec,trust,window,signature});
    const receipt=readReviewedDispatchClosure(runsDirectory,{runId:spec.runId,casePin:test.pin,gatePin:gate.pin,
      planDigest:approval.planDigest,executorDigest:component.executorDigest,stageEApprovalDigest:approval.approvalDigest,
      contextDigest,assertions:draft.plan.assertions,viewportId,window});
    const failed=mode==='joint-business-fault'||mode==='joint-double-fault';
    expect(receipt.gate).toBe(failed?'blocked':'passed');
    expect(receipt.assertions).toHaveLength(9);
    process.stdout.write(canonicalJson({root,viewportId,mode,runId:spec.runId,gate:receipt.gate,evidenceId:receipt.evidenceId})+'\n');
  }
},360000);
