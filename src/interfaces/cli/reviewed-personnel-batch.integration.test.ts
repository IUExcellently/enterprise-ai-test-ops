import {execFile} from 'node:child_process';
import {createHash,generateKeyPairSync,randomBytes,sign} from 'node:crypto';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {expect,it} from 'vitest';
import {scanAssetPath} from '../../adapters/fs-asset-source/index.js';
import {inspectReviewedDispatchExecutor,prepareSyntheticDispatchPermit} from '../../adapters/playwright/reviewed-dispatch.js';
import {resolveReviewedViewport} from '../../core/project-explorer/reviewed-viewport.js';
import {personnelTarget} from '../../adapters/playwright/personnel-search-fixture.js';
import {readExplorerArtifact,saveExplorerArtifact} from '../../adapters/project-explorer/storage.js';
import {assess} from '../../core/assessment/model.js';
import {canonicalJson,createAssetId} from '../../core/assets/index.js';
import {jointHostSigningBytes,registerNativeJointBatch,dispatchNativeJointBusiness,settleNativeJointLane,readNativeJointService,renderNativeJointService,type JointHostScope} from '../service/native-joint-service.js';
import {readXlsx} from '../../adapters/spreadsheet-xlsx/index.js';
import {validateReviewedBatchReport} from '../../core/table-batch-results/reviewed-dispatch-report.js';
import {observePersonnelGraph} from '../mcp/explorer-personnel-session.js';
import {startReviewedBatchService} from '../service/reviewed-batch-service.js';
import {buildReviewedPersonnel,designJointPersonnelGraph} from './__fixtures__/reviewed-personnel-approvals.js';
import {assembleReviewedDispatchRun} from './reviewed-dispatch-run.js';
import {prepareReviewedDispatchBatch,type DispatchBatch} from './reviewed-dispatch-batch.js';

const exec=promisify(execFile),bin=process.env.TESTOPS_REVIEWED_RUNTIME_BIN??fileURLToPath(new URL('../../../bin/testops.js',import.meta.url));
const version=process.env.TESTOPS_REVIEWED_PERSONNEL_V6_PROBE==='1'?6:5;
const jointPartial=process.env.TESTOPS_NATIVE_JOINT_BUSINESS==='1'&&version===6;
const enabled=process.platform==='darwin'&&(version===6||process.env.TESTOPS_REVIEWED_PERSONNEL_PROBE==='1');
function freeze(path:string){
  return readdirSync(path,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>{
    const file=join(e.parentPath,e.name);return [file.slice(path.length+1),createHash('sha256').update(readFileSync(file)).digest('hex')];
  }).sort(([a],[b])=>a!.localeCompare(b!));
}
function signer(reviewerId:string){
  const {privateKey,publicKey}=generateKeyPairSync('ed25519');
  return {trust:{reviewerId,publicKeyPem:publicKey.export({type:'spki',format:'pem'}).toString()},
    sign:(material:{signingBytesBase64:string})=>sign(null,Buffer.from(material.signingBytesBase64,'base64'),privateKey).toString('base64url')};
}

it.skipIf(!enabled)(`同一真实探索来源、同一已审资产和 V${version} 原字节走三个独立消费者合成批次`,async()=>{
  const dir=realpathSync(mkdtempSync(`/private/tmp/testops-v${version}-`));
  const keep=process.env.TESTOPS_REVIEWED_PERSONNEL_KEEP==='1';
  let verified=false;
  try{
    if(keep&&jointPartial)process.stdout.write(JSON.stringify({kind:'joint-run-directory',dir})+'\n');
    const assetsDirectory=join(dir,'assets'),runsDirectory=join(dir,'runs'),ledgerDirectory=join(dir,'permit'),ledgerRoot=join(dir,'batch');
    for(const p of [assetsDirectory,runsDirectory,ledgerDirectory,ledgerRoot])mkdirSync(p,{mode:0o700});
    const modes=jointPartial?['joint-normal'] as const:['normal','fault','recovery'] as const;
    const viewportId=jointPartial?'desktop':'desktop-1280x720',view=resolveReviewedViewport(viewportId,personnelTarget,version);
    const journey=jointPartial?null:await observePersonnelGraph();
    const graph=journey?.graph??designJointPersonnelGraph(viewportId);
    if(journey)expect(journey.frames.map(f=>f.results.length)).toEqual([3,1,0,3]);
    expect(graph.checkpoint.edges).toHaveLength(3);
    const artifactId=saveExplorerArtifact(dir,'state-graph',{...graph,source:journey?'owned-offline-personnel-chrome':'engineering-design-not-observed',
      frames:journey?.frames??[],formal:false,observationTrust:'synthetic-engineering-only'});
    const observed=readExplorerArtifact(dir,artifactId);
    expect(observed).toMatchObject({id:artifactId,kind:'state-graph',data:{digest:graph.digest,checkpoint:graph.checkpoint,frames:journey?.frames??[]}});
    const components=await Promise.all(modes.map(mode=>inspectReviewedDispatchExecutor(mode,personnelTarget,viewportId)));
    // 审批密钥由独立的工程测试角色临时生成，不是用户或生产审批凭据。
    const draft=buildReviewedPersonnel(graph.checkpoint,graph.digest,components[0]!.executorDigest,Date.now(),'personnel-search',artifactId,version,viewportId);
    const {planBytes,merge}=draft,gateId=`gate-reviewed-v${version}`;
    const timestamp=new Date(draft.now).toISOString();
    const review={status:'approved',approval:{by:{type:'human',id:'personnel-fixture-asset-review'},at:timestamp,scope:'single'}};
    const write=<T extends {id:string}>(a:T)=>writeFileSync(join(assetsDirectory,a.id+'.json'),JSON.stringify(a)+'\n',{mode:0o600,flag:'wx'});
    for(const entry of draft.packet.data.assets){
      const a=entry.value as {id:string;kind:string};
      if(a.kind==='Requirement'||a.kind==='AcceptanceCriterion')write({...a,review});
    }
    write({...merge.caseDraft,id:merge.caseAssetId,review});
    write({schemaVersion:1,version:1,kind:'QualityGatePolicy',id:gateId,title:'合成人员搜索工程门禁',
      origin:{method:'manual',createdBy:{type:'human',id:'personnel-fixture-author'},createdAt:timestamp},review,
      rules:[{id:'cases',type:'cases-passed',level:'blocking',params:{}},
        {id:'evidence',type:'required-evidence',level:'blocking',params:{testTypes:['ui'],evidenceTypes:['other']}}]});
    const input={runsDirectory,assetsDirectory,gateId,gateVersion:1,merge};
    const runSigner=signer('personnel-fixture-permit'),batchSigner=signer('personnel-fixture-batch');
    const results:{runId:string;caseId:string;gate:string;planDigest:string;failed:number;reportDigest:string}[]=[];
    let faultFiles:ReturnType<typeof freeze>|undefined;
    for(const [i,mode] of (jointPartial?modes.slice(0,1):modes).entries()){
      const directory=join(dir,mode);mkdirSync(directory,{mode:0o700});
      const approval=i===0?draft.approval:draft.approveForExecutor(components[i]!.executorDigest);
      const {contextDigest,evidencePolicyDigest}=assembleReviewedDispatchRun(input,{approval,planBytes});
      const spec={mode,runId:createAssetId('TestRun'),ledgerDirectory,contextDigest,evidencePolicyDigest};
      const now=Date.now(),window={issuedAtMs:now,expiresAtMs:approval.expiresAtMs,nonce:randomBytes(16).toString('hex')};
      const runtime={approval,planBytes,spec,trust:runSigner.trust,window,
        signature:runSigner.sign(prepareSyntheticDispatchPermit(approval,planBytes,spec,runSigner.trust,window,now))};
      const batch:DispatchBatch={batchId:`v${version}-personnel-`+mode,deadlineMs:approval.expiresAtMs,maxCases:1,maxUnits:12,
        entries:[{input,runtime,dependsOn:[]}]};
      const prepared=prepareReviewedDispatchBatch(batch,ledgerRoot,batchSigner.trust),signature=batchSigner.sign(prepared);
      const makeJoint=()=>{
        if(!jointPartial)return null;
        const jointRoot=join(dir,'joint'),uiRuns=join(dir,'ui-runs');
        mkdirSync(jointRoot,{mode:0o700});mkdirSync(uiRuns,{mode:0o700});
        const row=prepared.message.rows[0]!,documentDigest=components[i]!.manifest.documentDigest;
        const joint:JointHostScope={ledgerRoot:jointRoot,businessRuns:runsDirectory,uiRuns,
          businessReviewDigest:'sha256:'+createHash('sha256').update(canonicalJson(prepared.message)).digest('hex'),
          // 缺授予 UI 权限是这个测试的被验证条件，绝不派发 UI 或把它计作通过。
          uiPermitDigest:'sha256:'+'0'.repeat(64),notBefore:now-200,expiresAt:approval.expiresAtMs,
          admission:{version:1,kind:'same-source-joint-admission',batchId:batch.batchId,
            context:{project:'first-party',application:'personnel',environment:'trusted-synthetic',buildDigest:documentDigest,targetDigest:documentDigest,
              actorRole:'synthetic-guest',page:personnelTarget,state:'directory-ready',browser:'chromium-'+components[i]!.manifest.chromeVersion,...view},
            cases:[{lane:'business',caseId:row.expected.casePin.id,caseVersion:row.expected.casePin.version,assetDigest:row.expected.casePin.digest,
                planDigest:row.expected.planDigest,runId:spec.runId,requiredAssertions:row.expected.assertions.map(a=>a.id)},
              {lane:'ui',caseId:'tc-waiting-for-ui',caseVersion:1,assetDigest:'sha256:'+'1'.repeat(64),planDigest:'sha256:'+'2'.repeat(64),
                runId:createAssetId('TestRun'),requiredAssertions:['width']}]}};
        const keys=generateKeyPairSync('ed25519'),authority={key:keys.publicKey,signature:sign(null,jointHostSigningBytes(joint),keys.privateKey).toString('base64url')};
        return {joint,authority,source:{directory,ledgerRoot,batchId:batch.batchId,trust:batchSigner.trust,runId:spec.runId,expectedHead:null}};
      };
      const joint=makeJoint();
      const received=await startReviewedBatchService({directory,batch,ledgerRoot,signature,trust:batchSigner.trust});
      const endpoint=join(dir,'endpoint-'+mode+'.json');
      try{
        writeFileSync(endpoint,JSON.stringify({version:1,batchId:received.batchId,socketPath:received.socketPath,token:received.token}),{mode:0o600,flag:'wx'});
        const cli=async(op:string,...args:string[])=>{
          const response=await exec(process.execPath,[bin,'reviewed-batch',op,endpoint,...args],{timeout:8000});
          expect(response.stdout).not.toContain(received.token);
          return JSON.parse(response.stdout) as {state:string;gate?:string;report:unknown;reportDigest:string};
        };
        expect(await cli('health')).toMatchObject({state:'ready'});
        const dispatched=joint?await dispatchNativeJointBusiness(joint.joint,joint.authority,
          (await registerNativeJointBatch(joint.joint,joint.authority)).head,joint.source,endpoint):null;
        if(dispatched)expect(dispatched.accepted).toBe(true);
        else expect(await cli('submit')).toMatchObject({state:'running'});
        let status=await cli('status');
        for(let n=0;n<65&&status.state==='running';n++){await setTimeout(150);status=await cli('status');}
        const fault=mode==='fault',gate=fault?'blocked':'passed';
        expect(status).toMatchObject({state:'completed',gate,cases:[{runId:spec.runId,status:fault?'Failed':'Passed'}]});
        const actual=await cli('report'),report=validateReviewedBatchReport(actual.report),c=report.cases[0]!;
        expect(c).toMatchObject({caseId:merge.caseAssetId,caseVersion:merge.caseDraft.version,planDigest:approval.planDigest,
          runId:spec.runId,status:fault?'Failed':'Passed',caseGate:gate});
        if(joint&&dispatched){
          const sources={business:{...joint.source,expectedHead:report.ledgerHead}};
          const settled=await settleNativeJointLane(joint.joint,joint.authority,dispatched.head,'business',sources);
          const partial=await readNativeJointService(joint.joint,joint.authority,settled.head,sources);
          expect(partial.assessment.gate).toEqual({business:'passed',ui:'blocked',combined:'blocked'});
          expect(partial.assessment.rows[0]).toMatchObject({nativeRunId:spec.runId,evidenceCount:1});
          expect(partial.assessment.rows[1]).toMatchObject({nativeRunId:null,status:'Not Run'});
          const xlsx=await renderNativeJointService(joint.joint,joint.authority,settled.head,sources,'xlsx');
          expect(readXlsx(xlsx,true).find(s=>s.name==='必要断言')?.rows).toHaveLength(11);
          for(const format of ['json','html','csv','xlsx'] as const){
            const rendered=await renderNativeJointService(joint.joint,joint.authority,settled.head,sources,format);
            if(format==='json')expect(JSON.parse(rendered.toString())).toMatchObject({context:view,gate:partial.assessment.gate,rows:[{nativeRunId:spec.runId},{nativeRunId:null,status:'Not Run'}]});
            else if(format!=='xlsx'){expect(rendered.toString()).toContain('Not Run');expect(rendered.toString()).toContain(spec.runId);}
            if(keep)writeFileSync(join(dir,'joint-partial.'+format),rendered,{mode:0o600,flag:'wx'});
          }
          if(keep)process.stdout.write(JSON.stringify({kind:'native-joint-partial',runId:spec.runId,view,gate:partial.assessment.gate,ledgerHead:settled.head})+'\n');
        }
        expect(c.assertions).toHaveLength(9);
        expect(c.assertions.filter(x=>x.kind==='item-count').map(x=>x.actual)).toEqual(fault?[3,3,3]:[1,0,3]);
        expect(c.assertions.filter(x=>x.kind==='ordered-items').map(x=>x.actual)).toEqual(
          fault?Array.from({length:3},()=>['合成甲','合成乙','合成丙']):[['合成甲'],[],['合成甲','合成乙','合成丙']]);
        expect(c.assertions.filter(x=>x.kind==='input-text').map(x=>x.actual)).toEqual(['合成甲','无匹配','']);
        expect(c.assertions.filter(x=>!x.passed)).toHaveLength(fault?4:0);
        if(fault)expect(c.candidateIds.length).toBeGreaterThan(0);
        const native=join(runsDirectory,spec.runId);
        expect(assess(scanAssetPath(native))).toMatchObject({valid:true,gate:{outcome:gate},evidenceInventory:{count:1}});
        if(fault)faultFiles=freeze(native);
        if(!jointPartial){
        const snapshot=join(dir,mode+'.json'),xlsx=join(dir,mode+'.xlsx');
        expect(await cli('report','--out',snapshot)).toMatchObject({reportDigest:actual.reportDigest});
        await expect(cli('report','--out',snapshot)).rejects.toThrow();
        await exec(process.execPath,[bin,'reviewed-batch-report',snapshot,'--digest',actual.reportDigest,'--format','xlsx','--out',xlsx],{timeout:8000});
        expect(readXlsx(readFileSync(xlsx),true).find(s=>s.name==='逐断言')?.rows).toHaveLength(10);
        await expect(cli('submit')).rejects.toThrow();
        }
        results.push({runId:spec.runId,caseId:c.caseId,gate,planDigest:approval.planDigest,failed:fault?4:0,
          reportDigest:actual.reportDigest});
      }finally{rmSync(endpoint,{force:true});await received.close();}
    }
    expect(new Set(results.map(r=>r.planDigest)).size).toBe(1);
    expect(readdirSync(runsDirectory).sort()).toEqual(results.map(r=>r.runId).sort());
    if(!jointPartial){
      const failedId=results[1]!.runId;
      expect(faultFiles?.length).toBeGreaterThan(3);
      expect(freeze(join(runsDirectory,failedId))).toEqual(faultFiles);
    }
    verified=true;
    if(keep)process.stdout.write(JSON.stringify({dir,artifactId,results})+'\n');
  }finally{if(!keep||(!verified&&!jointPartial))rmSync(dir,{recursive:true,force:true});}
},120000);
