import {createHash,generateKeyPairSync,randomBytes,sign} from 'node:crypto';
import {cpSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {expect,it} from 'vitest';
import {inspectReviewedDispatchExecutor,prepareSyntheticDispatchPermit} from '../../adapters/playwright/reviewed-dispatch.js';
import {readExplorerArtifact} from '../../adapters/project-explorer/storage.js';
import {scanAssetPath} from '../../adapters/fs-asset-source/index.js';
import {assess} from '../../core/assessment/model.js';
import {createAssetId} from '../../core/assets/index.js';
import {resumeBlackboxGraph} from '../../core/project-blackbox-graph/index.js';
import {observeAndSaveSyntheticLoopback} from './project-explore-loopback.js';
import {readReviewedDispatchClosure,type ReviewedDispatchClosureExpectation} from './reviewed-dispatch-closure.js';
import {assembleReviewedDispatchRun,runReviewedDispatchInStore} from './reviewed-dispatch-run.js';
import {buildReviewedDispatch} from './__fixtures__/reviewed-dispatch-approvals.js';

const enabled=process.platform==='darwin'&&process.env.TESTOPS_PROJECT_PAGE_PROBE==='1';
it.skipIf(!enabled)('由同一真实 A 图、原生用例和计划贯通正常、故障、恢复及既有门禁',async()=>{
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'testops-dispatch-closure-')));
  const assetsDirectory=join(dir,'assets'),runsDirectory=join(dir,'runs'),ledgerDirectory=join(dir,'ledger');
  try{
    for(const p of [assetsDirectory,runsDirectory,ledgerDirectory])mkdirSync(p,{mode:0o700});
    const {artifactId,sample,graph}=await observeAndSaveSyntheticLoopback(dir,true);
    expect(sample).toMatchObject({httpRequests:1,browserNetworkRequests:0});
    if(!artifactId)throw Error('合成观测未生成原生状态图');
    const stored=readExplorerArtifact(dir,artifactId);
    const raw=stored.data as typeof graph;
    expect(raw.digest).toBe(graph.digest);
    const {checkpoint}=resumeBlackboxGraph(raw.checkpoint,raw.digest);
    const normalIdentity=await inspectReviewedDispatchExecutor('normal');
    const initial=buildReviewedDispatch(checkpoint,artifactId,normalIdentity.executorDigest);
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
      const runner=mode==='normal'?normalIdentity:await inspectReviewedDispatchExecutor(mode);
      const approval=mode==='normal'?initial.approval:initial.approveForExecutor(runner.executorDigest);
      const {contextDigest,evidencePolicyDigest}=assembleReviewedDispatchRun(input,{planBytes,approval});
      const spec={mode,runId:createAssetId('TestRun'),contextDigest,evidencePolicyDigest,ledgerDirectory};
      const issuedAtMs=Date.now(),window={issuedAtMs,expiresAtMs:approval.expiresAtMs,nonce:randomBytes(16).toString('hex')};
      const material=prepareSyntheticDispatchPermit(approval,planBytes,spec,trust,window,issuedAtMs);
      const signature=sign(null,Buffer.from(material.signingBytesBase64,'base64'),signer.privateKey).toString('base64url');
      const runtime={approval,planBytes,spec,trust,window,signature};
      await expect(runReviewedDispatchInStore(input,{...runtime,planBytes:Buffer.concat([planBytes,Buffer.from(' ')])})).rejects.toThrow();
      const completed=await runReviewedDispatchInStore(input,runtime);
      const file=join(completed.dir,'executions',completed.record.id+'.json');
      const frozen=readFileSync(file);
      await expect(runReviewedDispatchInStore(input,runtime)).rejects.toThrow();
      expect(readFileSync(file)).toEqual(frozen);
      expect(completed.assessment.valid).toBe(true);
      expect(completed.report).toContain(completed.runId);
      const expectation:ReviewedDispatchClosureExpectation={runId:completed.runId,casePin:completed.record.testCase,
        assertions:initial.plan.assertions,contextDigest,planDigest:approval.planDigest,executorDigest:approval.executorDigest,
        stageEApprovalDigest:approval.approvalDigest};
      const readback=readReviewedDispatchClosure(runsDirectory,expectation);
      expect(readback).toMatchObject({outcome:mode==='fault'?'failed':'passed',gate:mode==='fault'?'blocked':'passed'});
      expect(readback.assertions).toHaveLength(4);
      expect(()=>readReviewedDispatchClosure(runsDirectory,{...expectation,stageEApprovalDigest:'sha256:'+'0'.repeat(64)})).toThrow();
      output.push({completed,file,frozen,expectation});
    }
    expect(readdirSync(runsDirectory)).toHaveLength(3);
    expect(output.map(x=>x.completed.record.status)).toEqual(['Passed','Failed','Passed']);
    expect(output.map(x=>x.completed.assessment.gate.outcome)).toEqual(['passed','blocked','passed']);
    const fault=output[1]!;
    expect(fault.completed.record.attempts[0]?.steps[1]?.assertions).toMatchObject([
      {id:'delivery-visible',actual:'true',passed:true},{id:'delivery-required',actual:'false',passed:false}]);
    const model=assess(scanAssetPath(fault.completed.dir));
    expect(model.valid&&model.candidates).toMatchObject([{caseId:merge.caseAssetId,actual:'false',expected:'true',evidence:[expect.any(String)]}]);
    expect(readFileSync(fault.file)).toEqual(fault.frozen);
    const evidenceLeaves=readdirSync(join(fault.completed.dir,'evidence'));
    expect(evidenceLeaves).toHaveLength(1);
    const ev=JSON.parse(readFileSync(join(fault.completed.dir,'evidence',evidenceLeaves[0]!),'utf8')) as {location:{path:string}};
    const observed=JSON.parse(readFileSync(join(fault.completed.dir,ev.location.path),'utf8')) as {observations:unknown[]};
    expect(observed.observations).toHaveLength(4);
    expect(observed).toMatchObject({networkRequests:0,viewport:{width:1280,height:720,dpr:1}});
    // 仅移除本次临时合成副本中的证据，证明现有门禁不会把缺证当通过。
    const recovery=output[2]!.completed, recoveryExpectation=output[2]!.expectation;
    const copyRoot=join(dir,'incomplete-synthetic');
    mkdirSync(copyRoot,{mode:0o700});
    const incomplete=join(copyRoot,recovery.runId);
    cpSync(recovery.dir,incomplete,{recursive:true,errorOnExist:true,force:false});
    try{
      const [leaf]=readdirSync(join(incomplete,'evidence'));
      const entry=join(incomplete,'evidence',leaf!);
      const ev=JSON.parse(readFileSync(entry,'utf8')) as {location:{path:string};digest:string;size:number};
      const evidenceFile=join(incomplete,ev.location.path);
      const raw=JSON.parse(readFileSync(evidenceFile,'utf8')) as {observations:{actual:boolean;passed:boolean}[]};
      raw.observations[0]!.actual=!raw.observations[0]!.actual;
      raw.observations[0]!.passed=false;
      const modified=Buffer.from(JSON.stringify(raw));
      writeFileSync(evidenceFile,modified);
      writeFileSync(entry,JSON.stringify({...ev,digest:'sha256:'+createHash('sha256').update(modified).digest('hex'),size:modified.length}));
      expect(()=>readReviewedDispatchClosure(copyRoot,recoveryExpectation)).toThrow();
      rmSync(entry);
      expect(assess(scanAssetPath(incomplete)).gate.outcome).toBe('blocked');
      expect(()=>readReviewedDispatchClosure(copyRoot,recoveryExpectation)).toThrow();
    }finally{rmSync(incomplete,{recursive:true,force:true});}
    if(process.env.TESTOPS_REVIEWED_DISPATCH_KEEP==='1'){
      for(const {completed} of output)writeFileSync(join(completed.dir,'report.html'),completed.report,{mode:0o600,flag:'wx'});
      process.stdout.write(JSON.stringify({directory:dir,browser:sample.browserVersion,graphId:artifactId,
        results:output.map(({completed})=>({runId:completed.runId,status:completed.record.status,gate:completed.assessment.gate.outcome}))})+'\n');
    }
  }finally{if(process.env.TESTOPS_REVIEWED_DISPATCH_KEEP!=='1')rmSync(dir,{recursive:true,force:true});}
},90000);
