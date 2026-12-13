import {describe,expect,it} from 'vitest';
import type {Row} from '../../core/assessment/model.js';
import {verifyNativeApiObservations} from './native-api-readback.js';

const runId='run-fixture',steps=['find','detail','related','independent'];
const observations=steps.map((step,i)=>({step,status:['Passed','Failed','Blocked','Passed'][i],
  assertions:2,passedAssertions:[2,1,0,2][i]}));
const row={attempts:[{steps:observations.map(s=>({id:s.step,status:s.status,
  assertions:s.status==='Blocked'?[]:[{id:'approved-assertions',passed:s.status==='Passed'}]}))}]} as unknown as Row;
const source={runId,version:1,requestCount:3,steps:observations};
const bytes=(value:object)=>Buffer.from(JSON.stringify(value));
describe('只读 API 证据逐步回查',()=>{
  it('将阻断与已发起请求及断言数分别回查',()=>{
    expect(verifyNativeApiObservations(bytes(source),runId,row)).toMatchObject({requests:3,observations:[
      {status:'Passed',passing:2,total:2},{status:'Failed',passing:1,total:2},
      {status:'Blocked',passing:0,total:2},{status:'Passed',passing:2,total:2},
    ]});
  });
  it.each([{...source,requestCount:4},{...source,runId:'other'},
    {...source,steps:observations.map((s,i)=>i===1?{...s,status:'Passed',passedAssertions:2}:s)},
    {...source,steps:observations.map((s,i)=>i===0?{...s,rawResponse:'never permitted'}:s)}])('拒绝错绑、放宽或额外采证',value=>{
    expect(()=>verifyNativeApiObservations(bytes(value),runId,row)).toThrow();
  });
});
