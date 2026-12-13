import {generateKeyPairSync,randomBytes,sign} from 'node:crypto';
import {mkdirSync,mkdtempSync,readdirSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {expect,it} from 'vitest';
import {inspectReviewedDispatchExecutor,prepareSyntheticDispatchPermit} from '../../adapters/playwright/reviewed-dispatch.js';
import {createAssetId} from '../../core/assets/index.js';
import {observeAndSaveSyntheticLoopback} from './project-explore-loopback.js';
import {assembleReviewedDispatchRun} from './reviewed-dispatch-run.js';
import {prepareReviewedDispatchBatch,superviseReviewedDispatchBatch,type DispatchBatch} from './reviewed-dispatch-batch.js';
import {buildReviewedDispatch} from './__fixtures__/reviewed-dispatch-approvals.js';

function signer(id:string){
  const k=generateKeyPairSync('ed25519');
  return {trust:{reviewerId:id,publicKeyPem:k.publicKey.export({format:'pem',type:'spki'}).toString()},
    sign:(msg:{signingBytesBase64:string})=>sign(null,Buffer.from(msg.signingBytesBase64,'base64'),k.privateKey).toString('base64url')};
}
const enabled=process.platform==='darwin'&&process.env.TESTOPS_REVIEWED_BATCH_PROBE==='1';
it.skipIf(!enabled)('三个已审合成原生用例：业务失败、依赖阻塞、独立通过；同链头恢复不重放',async()=>{
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'testops-native-batch-')));
  try{
    const root=join(dir,'batch'),runs=join(dir,'runs'),rounds=join(dir,'rounds');
    for(const p of [root,runs,rounds])mkdirSync(p,{mode:0o700});
    const {artifactId,graph}=await observeAndSaveSyntheticLoopback(dir,true);if(!artifactId)throw Error('fixture-no-graph');
    const ex={normal:(await inspectReviewedDispatchExecutor('normal')).executorDigest,fault:(await inspectReviewedDispatchExecutor('fault')).executorDigest};
    const now=Date.now(),timestamp=new Date(now).toISOString(),permit=signer('fixture-permit'),batchSigner=signer('fixture-batch');
    const entries=['dispatch-fault','dispatch-dependent','dispatch-independent'].map((name,i)=>{
      const assets=join(dir,'assets-'+name);mkdirSync(assets,{mode:0o700});
      const mode=i===0?'fault' as const:'normal' as const;
      const prepared=buildReviewedDispatch(graph.checkpoint,artifactId,ex[mode],now,name);
      const review={status:'approved',approval:{by:{type:'human',id:'fixture-asset-review'},at:timestamp,scope:'single'}};
      const put=<T extends {id:string}>(v:T)=>writeFileSync(join(assets,v.id+'.json'),JSON.stringify(v)+'\n',{mode:0o600,flag:'wx'});
      for(const entry of prepared.packet.data.assets){
        const v=entry.value as {id:string;kind:string};
        if(v.kind==='Requirement'||v.kind==='AcceptanceCriterion')put({...v,review});
      }
      put({...prepared.merge.caseDraft,id:prepared.merge.caseAssetId,review});
      const gateId='gate-reviewed-dispatch';
      put({schemaVersion:1,kind:'QualityGatePolicy',id:gateId,version:1,title:'工程门禁',
        origin:{method:'manual',createdBy:{type:'human',id:'fixture-author'},createdAt:timestamp},review,
        rules:[{id:'cases',type:'cases-passed',level:'blocking',params:{}},
          {id:'proof',type:'required-evidence',level:'blocking',params:{testTypes:['ui'],evidenceTypes:['other']}}]});
      const input={runsDirectory:runs,assetsDirectory:assets,gateId,gateVersion:1,merge:prepared.merge};
      const {approval,planBytes}=prepared,{contextDigest,evidencePolicyDigest}=assembleReviewedDispatchRun(input,{approval,planBytes});
      const spec={runId:createAssetId('TestRun'),mode,contextDigest,evidencePolicyDigest,ledgerDirectory:rounds};
      const window={issuedAtMs:now,expiresAtMs:approval.expiresAtMs,nonce:randomBytes(16).toString('hex')};
      const signature=permit.sign(prepareSyntheticDispatchPermit(approval,planBytes,spec,permit.trust,window,now));
      return {input,dependsOn:i===1?['tc-dispatch-fault']:[],runtime:{approval,planBytes,spec,window,signature,trust:permit.trust}};
    });
    const batch:DispatchBatch={batchId:'dispatch-batch',entries,maxCases:3,maxUnits:18,deadlineMs:now+90000};
    expect(()=>prepareReviewedDispatchBatch(batch,root,permit.trust)).toThrow();
    const signed=batchSigner.sign(prepareReviewedDispatchBatch(batch,root,batchSigner.trust));
    await expect(superviseReviewedDispatchBatch({...batch,maxUnits:17},root,signed,batchSigner.trust,'create')).rejects.toThrow('signature');
    expect(readdirSync(root)).toHaveLength(0);expect(readdirSync(runs)).toHaveLength(0);
    const view=await superviseReviewedDispatchBatch(batch,root,signed,batchSigner.trust,'create');
    expect(view.rows.map(v=>v.state)).toEqual(['failed','dependency-blocked','passed']);
    expect(view.gate).toBe('blocked');
    expect(view.history.map(h=>h.event.op)).toEqual(['init','reserve','finish','reserve','finish']);
    expect(view.budget).toMatchObject({consumedCases:2,consumedUnits:12,remainingUnits:6});
    const runIds=readdirSync(runs).sort();
    expect(runIds).toEqual([entries[0]!.runtime.spec.runId,entries[2]!.runtime.spec.runId].sort());
    await expect(superviseReviewedDispatchBatch(batch,root,signed,batchSigner.trust,'resume','sha256:'+'0'.repeat(64))).rejects.toThrow();
    const resumed=await superviseReviewedDispatchBatch(batch,root,signed,batchSigner.trust,'resume',view.head);
    expect(resumed.head).toBe(view.head);expect(readdirSync(runs).sort()).toEqual(runIds);
    if(process.env.TESTOPS_REVIEWED_BATCH_KEEP==='1')process.stdout.write(JSON.stringify({dir,rows:view.rows,runIds,head:view.head})+'\n');
  }finally{if(process.env.TESTOPS_REVIEWED_BATCH_KEEP!=='1')rmSync(dir,{recursive:true,force:true});}
},120000);
