import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {it,expect} from 'vitest';
import {buildJointPersonnelDesign} from '../../adapters/playwright/__fixtures__/joint-personnel-design.js';
import {makeEngineeringUiRun} from './__fixtures__/formal-ui-engineering.js';
import {inspectFormalUiComponents} from './formal-ui-permit.js';
import {FixedPageUnavailable} from '../../adapters/playwright/synthetic-fixed-document.js';
import {runFormalUiInStoreWithAdmission} from './formal-ui-store.js';
it.skipIf(process.env.TESTOPS_NATIVE_UI_STORE!=='1')('合成正式 UI 独立运行：留存真实运行或保守中止，不补造证据',async()=>{
 const root=realpathSync(mkdtempSync(join(tmpdir(),'testops-ui-native-receipt-'))),keep=process.env.TESTOPS_NATIVE_UI_KEEP==='1';
 try{
 const cmp=inspectFormalUiComponents(),input=buildJointPersonnelDesign('desktop','158.0.8127.37').inputFor('joint-normal',cmp);
 const {scope,trust,sigs}=makeEngineeringUiRun(root,input,'sha256:'+createHash('sha256').update('fixed-engineering-joint-v1').digest('hex'));
 let admitted=0;
 const result=await runFormalUiInStoreWithAdmission(input,scope,trust,sigs,()=>{admitted++;return Promise.resolve();}).catch((error:unknown)=>{
  if(!(error instanceof FixedPageUnavailable))throw error;
  expect(admitted).toBe(0);expect(readdirSync(scope.ledgerDirectory)).toEqual([]);expect(readdirSync(scope.runsDirectory)).toEqual([]);
  if(keep)console.log('本机受限空白页未建立；未预留、未耗证、未建 Run，不生成证据',root);
  return undefined;
 });
 if(!result)return;
 expect(admitted).toBe(1);
 const manifest=JSON.parse(readFileSync(join(result.dir,scope.runId+'.json'),'utf8')) as {state:string;id:string};
 expect(manifest.state).toBe(result.status);expect(manifest.id).toBe(scope.runId);
 if(result.status==='aborted'){
 expect(result.gate).toBe('blocked');expect(readdirSync(result.dir)).not.toContain('executions');
 expect(readdirSync(result.dir,{recursive:true}).filter(f=>typeof f==='string'&&f.endsWith('/ui-metrics.json'))).toHaveLength(0);
 }else{expect(result.record.status).toBe('Passed');expect(result.assessment.gate.outcome).toBe('passed');}
 if(keep)console.log('本轮仅合成 UI 原生运行记录',result.status,result.dir);
 }finally{if(!keep)rmSync(root,{recursive:true,force:true});}
},60000);
