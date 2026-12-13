import {buildJointPersonnelDesign} from "../../adapters/playwright/__fixtures__/joint-personnel-design.js";
import {inspectFormalUiComponents} from "./formal-ui-permit.js";
import {assembleFormalUiArtifacts} from "./formal-ui-store.js";
import {makeEngineeringUiRun} from "./__fixtures__/formal-ui-engineering.js";
import {jointUiPermitDigest,readJointUiNative,type UiNativeSource} from "./native-joint-ui-readback.js";
import {generateKeyPairSync,sign} from 'node:crypto';
import {mkdirSync,mkdtempSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {expect,it,afterEach} from 'vitest';
import {createAssetId} from '../../core/assets/index.js';
import {nativeJointFixtureScope} from './__fixtures__/native-joint-scope.js';
import {jointHostSigningBytes,registerNativeJointBatch,reserveNativeJointLane,settleNativeJointLane,readNativeJointService,renderNativeJointService} from './native-joint-service.js';
const dirs:string[]=[];afterEach(()=>{for(const p of dirs.splice(0))rmSync(p,{recursive:true,force:true});});
function setup(){
  const d=realpathSync(mkdtempSync(join(tmpdir(),'joint-host-')));dirs.push(d);
  const s=nativeJointFixtureScope(d,createAssetId('TestRun'),createAssetId('TestRun'));
  for(const p of [s.ledgerRoot,s.businessRuns,s.uiRuns])mkdirSync(p,{mode:0o700});
  const k=generateKeyPairSync('ed25519'),a={key:k.publicKey,signature:sign(null,jointHostSigningBytes(s),k.privateKey).toString('base64url')};
  return {s,a};
}
it('排他登记和绑定外部签名，不追认已有运行',async()=>{
  const {s,a}=setup();
  await expect(registerNativeJointBatch({...s,businessReviewDigest:s.uiPermitDigest},a)).rejects.toThrow();
  mkdirSync(join(s.uiRuns,s.admission.cases[1]!.runId));
  await expect(registerNativeJointBatch(s,a)).rejects.toThrow();
});
it('预留后中断不会重新派发；没有原生回读，两侧保持未验并保留分母',async()=>{
  const {s,a}=setup(),init=await registerNativeJointBatch(s,a);
  await expect(registerNativeJointBatch(s,a)).rejects.toThrow();
  await expect(reserveNativeJointLane(s,a,init.head,'ui')).rejects.toThrow();
  const r=await reserveNativeJointLane(s,a,init.head,'business');
  await expect(reserveNativeJointLane(s,a,init.head,'business')).rejects.toThrow();
  await expect(settleNativeJointLane(s,a,r.head,'business',{})).rejects.toThrow();
  await expect(readNativeJointService(s,a,init.head,{})).rejects.toThrow();
  const current=await readNativeJointService(s,a,r.head,{});
  expect(current.assessment.gate.combined).toBe('blocked');
  expect(current.assessment.rows.map(x=>[x.status,x.assertions.length])).toEqual([['Not Run',1],['Not Run',1]]);
  const report=JSON.parse((await renderNativeJointService(s,a,r.head,{},'json')).toString()) as {replayAllowed:boolean;updatesHistoricalGates:boolean};
  expect(report.replayAllowed).toBe(false);expect(report.updatesHistoricalGates).toBe(false);
});

it('真实独立签署与资产快照不是 UI 运行；缺失记录和错误构建都不能给分',()=>{
  const {s}=setup(),root=realpathSync(mkdtempSync(join(tmpdir(),'joint-readonly-')));dirs.push(root);
  const input=buildJointPersonnelDesign('desktop','158.0.8127.37').inputFor('joint-normal',inspectFormalUiComponents());
  const {scope,trust,sigs}=makeEngineeringUiRun(root,input,input.trusted.targetDigest,s.admission.batchId);
  const artifact=assembleFormalUiArtifacts(input,scope),args:UiNativeSource=[input,scope,trust,sigs],pin=jointUiPermitDigest(args);
  const admission={...s.admission,context:{...s.admission.context,buildDigest:scope.buildDigest,targetDigest:input.trusted.targetDigest,width:1440,height:900},
    cases:[s.admission.cases[0]!,{lane:'ui' as const,caseId:artifact.test.ref.id,caseVersion:artifact.test.ref.version,assetDigest:artifact.test.ref.digest,
      planDigest:input.trusted.planDigest,runId:scope.runId,requiredAssertions:artifact.plan.assertions.map(x=>x.id)}]};
  expect(readJointUiNative(admission,args,scope.runsDirectory,pin,s)).toBe(null);
  expect(()=>readJointUiNative({...admission,context:{...admission.context,buildDigest:s.uiPermitDigest}},args,scope.runsDirectory,pin,s)).toThrow();
  expect(()=>jointUiPermitDigest([input,scope,trust,{run:sigs.run,evidence:sigs.run}])).toThrow();
});
