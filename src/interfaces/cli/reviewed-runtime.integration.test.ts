import {execFile} from 'node:child_process';
import {generateKeyPairSync,randomBytes,sign} from 'node:crypto';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {expect,it} from 'vitest';
import {scanAssetPath} from '../../adapters/fs-asset-source/index.js';
import {inspectReviewedDispatchExecutor,prepareSyntheticDispatchPermit} from '../../adapters/playwright/reviewed-dispatch.js';
import {assess} from '../../core/assessment/model.js';
import {createAssetId} from '../../core/assets/index.js';
import {buildBlackboxGraph} from '../../core/project-blackbox-graph/index.js';
import {startReviewedRuntimeService} from '../service/reviewed-runtime.js';
import {assembleReviewedDispatchRun} from './reviewed-dispatch-run.js';
import {buildReviewedDispatch} from './__fixtures__/reviewed-dispatch-approvals.js';

const exec=promisify(execFile),bin=process.env.TESTOPS_REVIEWED_RUNTIME_BIN??fileURLToPath(new URL('../../../bin/testops.js',import.meta.url));
const enabled=process.platform==='darwin'&&process.env.TESTOPS_REVIEWED_RUNTIME_PROBE==='1';
it.skipIf(!enabled)('公开 CLI 跨进程提交预注册且独立审批的固定任务，并读回实际 RunStore；不会重放',async()=>{
  const dir=mkdtempSync('/private/tmp/testops-runtime-proof-');
  try{
    const socketDirectory=join(dir,'socket'),assetsDirectory=join(dir,'assets'),runsDirectory=join(dir,'runs'),ledgerDirectory=join(dir,'ledger');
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
    const taskId='qa-dispatch';
    const service=await startReviewedRuntimeService({directory:socketDirectory,taskId,input,runtime:{approval,planBytes,spec,trust,window,signature}});
    const endpoint=join(dir,'consumer.json'),bad=join(dir,'wrong-token.json');
    try{
      const credential={version:1,socketPath:service.socketPath,token:service.token,taskId};
      writeFileSync(endpoint,JSON.stringify(credential),{mode:0o600,flag:'wx'});
      writeFileSync(bad,JSON.stringify({...credential,token:randomBytes(32).toString('hex')}),{mode:0o600,flag:'wx'});
      const run=async(op:string,file=endpoint)=>{
        const result=await exec(process.execPath,[bin,'reviewed-runtime',op,file],{timeout:7000});
        expect(result.stdout).not.toContain(service.token);
        return JSON.parse(result.stdout) as {state:string;runId?:string;gate?:string};
      };
      expect(await run('health')).toMatchObject({state:'ready'});
      await expect(run('submit',bad)).rejects.toThrow();
      expect(readdirSync(runsDirectory)).toEqual([]);
      expect(await run('submit')).toMatchObject({state:'running'});
      let status=await run('status');
      for(let i=0;i<55&&status.state==='running';i++){await setTimeout(120);status=await run('status');}
      expect(status).toMatchObject({state:'completed',runId:spec.runId,gate:'passed'});
      const root=join(runsDirectory,spec.runId),manifest=join(root,spec.runId+'.json'),frozen=readFileSync(manifest);
      await expect(run('submit')).rejects.toThrow();
      expect(readdirSync(runsDirectory)).toEqual([spec.runId]);
      expect(readFileSync(manifest)).toEqual(frozen);
      expect(assess(scanAssetPath(root))).toMatchObject({valid:true,gate:{outcome:'passed'},evidenceInventory:{count:1}});
      await service.close();
      expect(readdirSync(socketDirectory).sort()).toEqual(['reserved.json','session.json','settled.json']);
      const inspected=await exec(process.execPath,[bin,'reviewed-runtime','inspect',socketDirectory,spec.runId,approval.approvalDigest],{timeout:3000});
      expect(JSON.parse(inspected.stdout)).toMatchObject({state:'settlement-marker-present',executionVerified:false,replayAllowed:false});
      await expect(startReviewedRuntimeService({directory:socketDirectory,taskId,input,runtime:{approval,planBytes,spec,trust,window,signature}})).rejects.toThrow();
      if(process.env.TESTOPS_REVIEWED_RUNTIME_KEEP==='1'){
        process.stdout.write(JSON.stringify({directory:dir,runId:spec.runId,gate:'passed'})+'\n');
      }
    }finally{rmSync(endpoint,{force:true});rmSync(bad,{force:true});await service.close();}
  }finally{if(process.env.TESTOPS_REVIEWED_RUNTIME_KEEP!=='1')rmSync(dir,{recursive:true,force:true});}
},90000);
