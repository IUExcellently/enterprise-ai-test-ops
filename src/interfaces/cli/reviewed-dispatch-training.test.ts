import {workorderTarget} from '../../core/project-explorer/workorder-v7.js';
import {prepareV6CatalogReview} from '../../core/project-explorer/reviewed-v6-catalog.js';
import {canonicalJson} from '../../core/assets/digest.js';
import {reviewedFixtureBytes} from '../../adapters/playwright/reviewed-dispatch-assets.js';
import {dispatchHash} from '../../adapters/playwright/reviewed-dispatch-executor.js';
import {generateKeyPairSync,randomBytes,sign} from 'node:crypto';
import {mkdirSync,mkdtempSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {expect,it} from 'vitest';
import {inspectReviewedDispatchExecutor,prepareSyntheticDispatchPermit} from '../../adapters/playwright/reviewed-dispatch.js';
import {createAssetId} from '../../core/assets/index.js';
import {buildBlackboxGraph} from '../../core/project-blackbox-graph/index.js';
import {readReviewedDispatchClosure,type ReviewedDispatchClosureExpectation} from './reviewed-dispatch-closure.js';
import {assembleReviewedDispatchRun,runReviewedDispatchInStore} from './reviewed-dispatch-run.js';
import {buildReviewedDispatch} from './__fixtures__/reviewed-dispatch-approvals.js';

const enabled=process.platform==='darwin'&&process.env.TESTOPS_PROJECT_PAGE_PROBE==='1';
it.skipIf(!enabled).each(['course-v4','course-v6','room-v6','catalog-room-v6','workorder-v7'])('%s：经 B/D/E、单次许可、真实禁网 Chrome、RunStore 和证据门禁',async(scenario)=>{
  const room=scenario.endsWith('room-v6'),work=scenario==='workorder-v7';
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'testops-dispatch-closure-')));
  const assetsDirectory=join(dir,'assets'),runsDirectory=join(dir,'runs'),ledgerDirectory=join(dir,'ledger');
  let retained=false;
  try{
    for(const p of [assetsDirectory,runsDirectory,ledgerDirectory])mkdirSync(p,{mode:0o700});
    // 审核来源为独立工程替身，不将此图冒充现场探索结果；断言结果来自真实禁网 Chrome。
    const target=work?workorderTarget:room?'synthetic-room-booking':'synthetic-training-session',common={routeId:room?'room':'training',roleId:'synthetic-guest',viewportId:'desktop-1280x720',regions:['form']};
    const graph=work?buildBlackboxGraph({version:1,targetId:target,maxStates:4,maxSteps:3,observations:['menu','tab','detail','record'].map(k=>({...common,routeId:'workorders',controls:[k],facets:[k]})),actions:['navigate-menu','navigate-tab','navigate-detail']}):buildBlackboxGraph({version:1,targetId:target,maxStates:2,maxSteps:1,observations:[
      {...common,controls:room?['equipment','note']:['training-method'],facets:room?['unchecked','readonly']:['field-hidden','field-optional']},
      {...common,controls:room?['equipment','note']:['training-method','seat-number'],facets:room?['checked','editable']:['field-visible','field-required']}
    ],actions:[room?'set-checked-equipment':'choose-option-training-method']});
    const normalIdentity=await inspectReviewedDispatchExecutor('normal',target);
    const initial=buildReviewedDispatch(graph.checkpoint,graph.digest,normalIdentity.executorDigest,Date.now(),work?'workorder-nav':room?'room-choice':'training-choice',scenario!=='course-v4');
    const {merge,planBytes}=initial;
    const at=new Date(initial.now).toISOString();
    const review={status:'approved',approval:{by:{type:'human',id:'fixture-asset-review'},at,scope:'single'}};
    const write=<T extends {id:string}>(value:T)=>writeFileSync(join(assetsDirectory,value.id+'.json'),JSON.stringify(value)+'\n',{mode:0o600,flag:'wx'});
    for(const entry of initial.packet.data.assets){
      const asset=entry.value as {id:string;kind:string};
      if(asset.kind==='Requirement'||asset.kind==='AcceptanceCriterion')write({...asset,review} as {id:string});
    }
    write({...merge.caseDraft,id:merge.caseAssetId,review});
    const gateId='gate-reviewed-dispatch';
    write({schemaVersion:1,kind:'QualityGatePolicy',id:gateId,version:1,title:'合成逐断言门禁',
      origin:{method:'manual',createdBy:{type:'human',id:'fixture-author'},createdAt:at},review,
      rules:[{id:'cases',type:'cases-passed',level:'blocking',params:{}},
        {id:'assertion-evidence',type:'required-evidence',level:'blocking',params:{testTypes:['ui'],evidenceTypes:['other']}}]} as {id:string});
    const input={runsDirectory,assetsDirectory,gateId,gateVersion:1,merge};
    const signer=generateKeyPairSync('ed25519'),trust={reviewerId:'fixture-permit',
      publicKeyPem:signer.publicKey.export({format:'pem',type:'spki'}).toString()};
    const output=[];
    for(const mode of ['normal','fault','recovery'] as const){
      const runner=mode==='normal'?normalIdentity:await inspectReviewedDispatchExecutor(mode,target);
      const approval=mode==='normal'?initial.approval:initial.approveForExecutor(runner.executorDigest);
      const {contextDigest,evidencePolicyDigest}=assembleReviewedDispatchRun(input,{planBytes,approval});
      const spec={mode,runId:createAssetId('TestRun'),contextDigest,evidencePolicyDigest,ledgerDirectory};
      const issuedAtMs=Date.now(),window={issuedAtMs,expiresAtMs:approval.expiresAtMs,nonce:randomBytes(16).toString('hex')};
      const catalog=(()=>{
        if(scenario!=='catalog-room-v6')return undefined;
        const keys=generateKeyPairSync('ed25519'),catalogApproval={reviewerId:'fixture-catalog-review',issuedAtMs,expiresAtMs:window.expiresAtMs};
        const pins=Object.fromEntries((['normal','fault','recovery'] as const).map(m=>[m,dispatchHash(reviewedFixtureBytes(m,target))]));
        const catalogBytes=Buffer.from(canonicalJson({version:1,revision:2,targetId:target,fixtureDigests:pins,controls:{'需要设备':{kind:'checkbox'},'设备说明':{kind:'text',tokens:['','投影']}}}));
        const review=prepareV6CatalogReview(catalogBytes,catalogApproval);
        return {catalogBytes,approval:catalogApproval,trust:{reviewerId:catalogApproval.reviewerId,catalogDigest:review.payload.catalogDigest,publicKeyPem:keys.publicKey.export({type:'spki',format:'pem'}).toString()},
          signature:sign(null,Buffer.from(review.signingBytesBase64,'base64'),keys.privateKey).toString('base64url')};
      })();
      const material=prepareSyntheticDispatchPermit(approval,planBytes,spec,trust,window,issuedAtMs,catalog);
      const signature=sign(null,Buffer.from(material.signingBytesBase64,'base64'),signer.privateKey).toString('base64url');
      const runtime={approval,planBytes,spec,trust,window,signature,...(catalog?{catalog}:{})};
      if(catalog){
        expect(material.message.catalogReview?.catalogDigest).toBe(catalog.trust.catalogDigest);
        await expect(runReviewedDispatchInStore(input,{approval,planBytes,spec,trust,window,signature})).rejects.toThrow('permit-signature');
        await expect(runReviewedDispatchInStore(input,{...runtime,catalog:{...catalog,signature:'A'.repeat(86)}})).rejects.toThrow();
      }
      const completed=await runReviewedDispatchInStore(input,runtime);
      await expect(runReviewedDispatchInStore(input,runtime)).rejects.toThrow();
      expect(completed.assessment.valid).toBe(true);
      expect(completed.report).toContain(completed.runId);
      const expectation:ReviewedDispatchClosureExpectation={...(material.message.catalogReview?{catalogReviewDigest:dispatchHash(canonicalJson(material.message.catalogReview))}:{}),runId:completed.runId,casePin:completed.record.testCase,
        assertions:initial.plan.assertions,contextDigest,planDigest:approval.planDigest,executorDigest:approval.executorDigest,
        stageEApprovalDigest:approval.approvalDigest};
      if(catalog)expect(()=>readReviewedDispatchClosure(runsDirectory,{...expectation,catalogReviewDigest:'sha256:'+'0'.repeat(64)})).toThrow();
      const readback=readReviewedDispatchClosure(runsDirectory,expectation);
      expect(readback).toMatchObject({outcome:mode==='fault'?'failed':'passed',gate:mode==='fault'?'blocked':'passed'});
      expect(readback.assertions).toHaveLength(room?2:3);
      if(work)expect(completed.record.attempts[0]?.steps[2]?.assertions?.find(x=>x.id==='detail-visible')).toMatchObject({expected:'true',actual:String(mode!=='fault'),passed:mode!=='fault'});
      else expect(completed.record.attempts[0]?.steps[0]?.assertions?.find(x=>x.id===(room?'equipment-readonly':'onsite-enabled'))).toMatchObject({expected:String(!room),actual:String(room?mode==='fault':mode!=='fault'),passed:mode!=='fault'});
      output.push(readback);
    }
    expect(output.map(x=>x.gate)).toEqual(['passed','blocked','passed']);
    if((work&&process.env.TESTOPS_REVIEWED_WORKORDER_KEEP==='1')||(!work&&scenario!=='course-v4'&&process.env.TESTOPS_REVIEWED_V6_KEEP==='1')){
      // 只保留原生运行目录；临时许可账本和工程审核资产仍清理，所有私钥只在内存中。
      rmSync(ledgerDirectory,{recursive:true});rmSync(assetsDirectory,{recursive:true});
      retained=true;
      process.stdout.write(JSON.stringify({scenario,runsDirectory,rounds:output.map(x=>({runId:x.runId,gate:x.gate}))})+'\n');
    }
  }finally{if(!retained)rmSync(dir,{recursive:true,force:true});}
},180000);
