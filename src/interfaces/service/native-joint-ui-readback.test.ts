import {createHash} from 'node:crypto';
import {mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {expect,it,vi} from 'vitest';
import * as filesystem from '../../adapters/fs-asset-source/index.js';
import {buildJointPersonnelDesign} from '../../adapters/playwright/__fixtures__/joint-personnel-design.js';
import {canonicalJson,createAssetId} from '../../core/assets/index.js';
import {inspectFormalUiComponents,consumeFormalUiPermit} from './formal-ui-permit.js';
import {makeEngineeringUiRun} from './__fixtures__/formal-ui-engineering.js';
import {nativeJointFixtureScope} from './__fixtures__/native-joint-scope.js';
import {jointUiPermitDigest,readJointUiNative,type UiNativeSource} from './native-joint-ui-readback.js';
import {assembleFormalUiArtifacts} from './formal-ui-store.js';

it('未授权的附加文件与中止历史在原生文件扫描前阻断；不会访问附件内容',()=>{
  const root=realpathSync.native(mkdtempSync(join(tmpdir(),'formal-ui-verify-files-')));
  const observe=vi.spyOn(filesystem,'scanAssetPath');
  try{
    const input=buildJointPersonnelDesign('desktop','158.0.8127.37').inputFor('joint-normal',inspectFormalUiComponents());
    const {scope,trust,sigs}=makeEngineeringUiRun(root,input,input.trusted.targetDigest);
    const a=assembleFormalUiArtifacts(input,scope),joint=nativeJointFixtureScope(root,createAssetId('TestRun'),scope.runId);
    const args:UiNativeSource=[input,scope,trust,sigs],digest=jointUiPermitDigest(args);
    const admission={...joint.admission,batchId:scope.batchId,context:{...joint.admission.context,width:1440,height:900,
      buildDigest:scope.buildDigest,targetDigest:input.trusted.targetDigest},cases:[joint.admission.cases[0]!,
      {lane:'ui' as const,caseId:a.test.ref.id,caseVersion:a.test.ref.version,assetDigest:a.test.ref.digest,runId:scope.runId,
        planDigest:a.plan.pins.planDigest,requiredAssertions:a.plan.assertions.map(x=>x.id)}]};
    const dir=join(scope.runsDirectory,scope.runId),run=join(dir,scope.runId+'.json'),executionId=createAssetId('ExecutionRecord'),evidenceId=createAssetId('Evidence');
    for(const path of ['executions','snapshot','evidence','artifacts/'+executionId+'/a1'])mkdirSync(join(dir,path),{recursive:true,mode:0o700});
    const put=(path:string,content:string)=>writeFileSync(join(dir,path),content,{mode:0o600});
    // 这些是假数据，用来证实整个目录在读取素材前会被拒绝，不用于产生正式结果。
    put('approved-ui-plan.txt',Buffer.from(input.planBytes).toString());
    for(const snapshot of a.snapshots)put('snapshot/'+snapshot.leaf,snapshot.bytes.toString());
    put('executions/'+executionId+'.json','{}');
    put('evidence/'+evidenceId+'.json','{}');
    put('artifacts/'+executionId+'/a1/ui-metrics.json','{}');
    put('artifacts/'+executionId+'/a1/extra.txt','合成未授权附件');
    consumeFormalUiPermit(...args);
    const read=()=>readJointUiNative(admission,args,scope.runsDirectory,digest,joint);
    for(const state of ['aborted','completed']){
      writeFileSync(run,canonicalJson({state}),{mode:0o600});
      const before=createHash('sha256').update(readFileSync(run)).digest('hex');
      expect(()=>read()).toThrow();
      expect(observe.mock.calls.some(x=>x[0]===dir)).toBe(false);
      expect(before).toBe(createHash('sha256').update(readFileSync(run)).digest('hex'));
    }
  }finally{observe.mockRestore();rmSync(root,{recursive:true,force:true});}
});
