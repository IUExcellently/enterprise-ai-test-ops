import {generateKeyPairSync,randomBytes,sign} from 'node:crypto';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {expect,it} from 'vitest';
import {inspectReviewedDispatchExecutor,prepareSyntheticDispatchPermit} from '../../adapters/playwright/reviewed-dispatch.js';
import {readXlsx} from '../../adapters/spreadsheet-xlsx/index.js';
import {encodeReviewedBatchReport} from '../../core/table-batch-results/reviewed-dispatch-report.js';
import {runReviewedBatchReport} from './reviewed-batch-report.js';
import {courseTarget} from '../../adapters/playwright/reviewed-dispatch-assets.js';
import {runBoundedOptionSession,type SessionFrame} from '../../adapters/playwright/synthetic-bounded-option.js';
import {buildBlackboxGraph} from '../../core/project-blackbox-graph/index.js';
import {saveExplorerArtifact} from '../../adapters/project-explorer/storage.js';
import {contentDigest,createAssetId} from '../../core/assets/index.js';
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
it.skipIf(!enabled)('四个已审合成原生用例：正常、故障、依赖阻塞、独立通过；同链头恢复不重放',async()=>{
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'testops-native-batch-')));
  try{
    const root=join(dir,'batch'),runs=join(dir,'runs'),rounds=join(dir,'rounds');
    for(const p of [root,runs,rounds])mkdirSync(p,{mode:0o700});
    const {artifactId,graph}=await observeAndSaveSyntheticLoopback(dir,true);if(!artifactId)throw Error('fixture-no-graph');
    const frames:SessionFrame[]=[];
    await runBoundedOptionSession(new AbortController().signal,frame=>{frames.push(frame);return Promise.resolve();},courseTarget);
    expect(frames.map(f=>[f.controlLabel,f.fieldLabel,f.selectedLabel,f.visible,f.required,f.enabled])).toEqual([
      ['参加方式','座位号','远程',false,false,false],['参加方式','座位号','到场',true,true,true],
      ['参加方式','座位号','远程',false,false,false],['参加方式','座位号','到场',true,true,true],
    ]);
    const course=buildBlackboxGraph({version:1,targetId:courseTarget,maxStates:2,maxSteps:1,
      observations:frames.slice(0,2).map(f=>({routeId:'training',roleId:'synthetic-guest',viewportId:'desktop-1280x720',
        regions:['form'],controls:f.visible?['training-method','seat-number']:['training-method'],
        facets:[f.visible?'field-visible':'field-hidden',f.required?'field-required':'field-optional']})),
      actions:['choose-option-training-method']});
    const courseArtifact=saveExplorerArtifact(dir,'state-graph',{...course,source:'owned-course-offline-chrome',frames,
      formal:false,observationTrust:'synthetic-engineering-only'});
    const courseExecutor=(await inspectReviewedDispatchExecutor('normal',courseTarget)).executorDigest;
    const ex={normal:(await inspectReviewedDispatchExecutor('normal')).executorDigest,fault:(await inspectReviewedDispatchExecutor('fault')).executorDigest};
    const now=Date.now(),timestamp=new Date(now).toISOString(),permit=signer('fixture-permit'),batchSigner=signer('fixture-batch');
    const entries=['dispatch-normal','dispatch-fault','dispatch-dependent','training-independent'].map((name,i)=>{
      const assets=join(dir,'assets-'+name);mkdirSync(assets,{mode:0o700});
      const mode=i===1?'fault' as const:'normal' as const;
      const prepared=i===3?buildReviewedDispatch(course.checkpoint,courseArtifact,courseExecutor,now,name):
        buildReviewedDispatch(graph.checkpoint,artifactId,ex[mode],now,name);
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
      return {input,dependsOn:i===2?['tc-dispatch-fault']:[],runtime:{approval,planBytes,spec,window,signature,trust:permit.trust}};
    });
    const excludedAsset={...entries[0]!.input.merge.caseDraft,id:'tc-reviewed-out-of-scope'};
    const excludedFile=join(dir,'excluded-draft.json'),excludedBytes=JSON.stringify(excludedAsset)+'\n';
    writeFileSync(excludedFile,excludedBytes,{mode:0o600,flag:'wx'});
    const batch:DispatchBatch={batchId:'dispatch-batch',entries,maxCases:4,maxUnits:22,deadlineMs:now+90000,
      excluded:[{id:excludedAsset.id,version:excludedAsset.version,digest:contentDigest(excludedAsset)}]};
    expect(()=>prepareReviewedDispatchBatch(batch,root,permit.trust)).toThrow();
    const signed=batchSigner.sign(prepareReviewedDispatchBatch(batch,root,batchSigner.trust));
    await expect(superviseReviewedDispatchBatch({...batch,maxUnits:21},root,signed,batchSigner.trust,'create')).rejects.toThrow('signature');
    expect(readdirSync(root)).toHaveLength(0);expect(readdirSync(runs)).toHaveLength(0);
    await expect(superviseReviewedDispatchBatch({...batch,excluded:[]},root,signed,batchSigner.trust,'create')).rejects.toThrow('signature');
    const view=await superviseReviewedDispatchBatch(batch,root,signed,batchSigner.trust,'create');
    expect(view.rows.map(v=>v.state)).toEqual(['passed','failed','dependency-blocked','passed']);
    expect(view.gate).toBe('blocked');
    expect(view.history.map(h=>h.event.op)).toEqual(['init','reserve','finish','reserve','finish','reserve','finish']);
    expect(view.budget).toMatchObject({consumedCases:3,consumedUnits:16,remainingUnits:6});
    const runIds=readdirSync(runs).sort();
    expect(runIds).toEqual([entries[0]!.runtime.spec.runId,entries[1]!.runtime.spec.runId,entries[3]!.runtime.spec.runId].sort());
    await expect(superviseReviewedDispatchBatch(batch,root,signed,batchSigner.trust,'resume','sha256:'+'0'.repeat(64))).rejects.toThrow();
    const resumed=await superviseReviewedDispatchBatch(batch,root,signed,batchSigner.trust,'resume',view.head);
    expect(resumed.head).toBe(view.head);expect(readdirSync(runs).sort()).toEqual(runIds);
    const exportFile=join(dir,'batch-projection.json'),source=encodeReviewedBatchReport(view.report);
    expect(source.digest).toBe(view.reportDigest);
    expect(resumed.reportDigest).toBe(view.reportDigest);
    expect(view.report.cases.map(c=>[c.status,c.assertions.length])).toEqual([['Passed',4],['Failed',4],['Blocked',0],['Passed',3],['Skipped',0]]);
    writeFileSync(exportFile,source.bytes,{mode:0o600,flag:'wx'});
    const io={stdout:(_:string)=>{},stderr:(_:string)=>{}};
    for(const format of ['csv','html','xlsx']){
      expect(runReviewedBatchReport([exportFile,'--digest',source.digest,'--format',format,'--out',join(dir,'report.'+format)],io)).toBe(0);
    }
    expect(readFileSync(join(dir,'report.html'),'utf8')).toContain('必要断言失败');
    expect(readFileSync(join(dir,'report.csv'),'utf8')).toContain('依赖用例失败');
    expect(readFileSync(join(dir,'report.csv'),'utf8')).toContain('已审范围显式排除');
    expect(readFileSync(excludedFile,'utf8')).toBe(excludedBytes);
    expect(view.report.cases[4]).toMatchObject({caseId:'tc-reviewed-out-of-scope',runId:null,reservedRunId:null,evidenceId:null});
    const book=readXlsx(readFileSync(join(dir,'report.xlsx')),true);
    expect(book.map(s=>s.name)).toEqual(['批次概览','用例与门禁','逐断言']);
    expect(book[2]?.rows).toHaveLength(12);
    expect(view.report.cases[3]?.assertions.find(x=>x.kind==='enabled')).toMatchObject({actual:true,passed:true});
    if(process.env.TESTOPS_REVIEWED_BATCH_KEEP==='1')process.stdout.write(JSON.stringify({dir,rows:view.rows,runIds,head:view.head,reportDigest:view.reportDigest})+'\n');
  }finally{if(process.env.TESTOPS_REVIEWED_BATCH_KEEP!=='1')rmSync(dir,{recursive:true,force:true});}
},120000);
