import {mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {expect,it} from 'vitest';
import {createAssetId} from '../../core/assets/index.js';
import {inspectReviewedRuntimeMarkers} from './reviewed-runtime-inspect.js';

it.skipIf(typeof process.getuid!=='function')('只读检查受理现场；无预留不是未消费，预留但未终结不可重跑',()=>{
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'testops-runtime-markers-')));
  const runId=createAssetId('TestRun'),approvalDigest='sha256:'+'6'.repeat(64);
  const write=(name:string,value:unknown)=>writeFileSync(join(dir,name),JSON.stringify(value)+'\n',{mode:0o600});
  try{
    const receipt={approvalDigest,runId,taskId:'approved'};
    write('session.json',receipt);
    expect(inspectReviewedRuntimeMarkers(dir,runId,approvalDigest)).toMatchObject({state:'no-local-reservation',executionVerified:false,replayAllowed:false});
    write('reserved.json',receipt);
    const bytes=readFileSync(join(dir,'reserved.json'));
    expect(inspectReviewedRuntimeMarkers(dir,runId,approvalDigest)).toMatchObject({state:'reserved-unconfirmed',replayAllowed:false});
    expect(readFileSync(join(dir,'reserved.json'))).toEqual(bytes);
    write('settled.json',{state:'completed',runId,gate:'passed',status:'Passed'});
    expect(inspectReviewedRuntimeMarkers(dir,runId,approvalDigest)).toMatchObject({state:'settlement-marker-present',executionVerified:false,replayAllowed:false});
    expect(()=>inspectReviewedRuntimeMarkers(dir,runId,'sha256:'+'7'.repeat(64))).toThrow();
    write('settled.json',{state:'completed',runId,gate:'passed',status:'Failed'});
    expect(()=>inspectReviewedRuntimeMarkers(dir,runId,approvalDigest)).toThrow();
  }finally{rmSync(dir,{recursive:true,force:true});}
});
