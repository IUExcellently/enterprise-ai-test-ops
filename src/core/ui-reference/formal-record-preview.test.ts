import {expect,it} from 'vitest';
import {createAssetId,indexAssets,canonicalJson} from '../assets/index.js';
import {digestTableBytes} from '../table-intake/review.js';
import type {FidelityEvidence} from './fidelity.js';
import {formalUiTestSample} from './__fixtures__/formal-ui-input.js';
import {previewFormalUiRecord} from './formal-record-preview.js';

function sample(values:unknown[]){
  const {entry}=formalUiTestSample();
  const ctx={runId:createAssetId('TestRun'),executionId:createAssetId('ExecutionRecord'),
    startedAt:'2026-12-13T00:00:00.000Z',finishedAt:'2026-12-13T00:00:01.000Z'};
  const observation=Buffer.from(canonicalJson({protocol:'ui-fidelity-observation/v1',runId:ctx.runId,context:entry.reference.context,values}));
  const evidence:FidelityEvidence={id:createAssetId('Evidence'),kind:'Evidence',run:{id:ctx.runId},type:'other',nature:'raw',
    size:observation.byteLength,digest:digestTableBytes(observation),mediaType:'application/json'};
  return {ctx,entry,observation,evidence};
}
const metric=(actual:number)=>({actualId:'searchbox',metric:'width',actual});
it.each([[160,'Passed'],[190,'Failed']] as const)('结构化比较 %s 投影为 %s 状态但不是原生运行', (width,status)=>{
  const {ctx,entry,evidence,observation}=sample([metric(width)]);
  const x=previewFormalUiRecord(entry,ctx,evidence,observation);
  expect(x).toMatchObject({nativeStoreWritten:false,formalGate:'not-run',record:{status,attempts:[{steps:[{assertions:[{actual:String(width),passed:status==='Passed'}]}]}]}});
  expect(indexAssets({mode:'file',files:1,issues:[],entries:[{path:'execution.json',bytes:Buffer.from(canonicalJson(x.record))}]}).report.ok).toBe(true);
});
it('观测缺失、摘要不符或尚无可核验上下文时不判通过',()=>{
  const a=sample([]);
  expect(previewFormalUiRecord(a.entry,a.ctx,a.evidence,a.observation).record.status).toBe('Blocked');
  const b=sample([metric(160)]);
  expect(previewFormalUiRecord(b.entry,b.ctx,{...b.evidence,digest:'sha256:'+'0'.repeat(64)},b.observation).record.status).toBe('Blocked');
});
it('越界或重复指标不被静默纳入记录',()=>{
  for(const input of [[metric(160),metric(160)],[{...metric(160),actualId:'another'}]]){
    const {ctx,entry,evidence,observation}=sample(input);
    expect(()=>previewFormalUiRecord(entry,ctx,evidence,observation)).toThrow();
  }
});
