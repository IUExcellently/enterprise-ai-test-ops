import {expect,it} from 'vitest';
import {runSyntheticDynamicLab} from './synthetic-dynamic.js';

it('拒绝任意目标和原型键，在建立 Chrome 前停止',async()=>{
  for(const value of ['http://localhost','toString','__proto__',null,{}]){
    await expect(runSyntheticDynamicLab(value as 'workshop')).rejects.toThrow('dynamic-fixture-not-approved');
  }
});
const real=it.skipIf(process.platform!=='darwin'||process.env.TESTOPS_PROJECT_PAGE_PROBE!=='1');
real.each(['workshop','dispatch'] as const)('真实禁 IP Chrome：标准语义、input/change 及条件必填字段 %s',async id=>{
  const r=await runSyntheticDynamicLab(id);
  expect(r).toMatchObject({fixture:id,stop:'complete',blockedRequests:0,formalPassed:0,executionAuthorization:'not-granted'});
  const workshop=id==='workshop';
  expect(r.observations[0]?.name).toBe(workshop?'参加方式':'交接方式');
  expect(r.observations[0]?.options).toHaveLength(workshop?3:4);
  expect(r.observations.map(s=>s.selected)).toEqual(workshop?[0,1,2,0]:[0,1,2,3,0]);
  expect(r.observations.map(s=>s.fields)).toEqual(workshop?[[],[],[{label:'教室',missing:true}],[]]:[[],[{label:'取件编号',missing:true}],[{label:'配送地址',missing:true}],[],[]]);
  expect(r.observations[0]?.status).toBe('');
  expect(r.observations.slice(1).every(x=>x.status===(workshop?'已选择':'选项已更新'))).toBe(true);
  for(const [i,t] of r.transitions.entries()){
    expect(t).toMatchObject({sessionId:r.sessionId,from:r.observations[i]?.observationId,to:r.observations[i+1]?.observationId,fromState:r.observations[i]?.stateDigest,toState:r.observations[i+1]?.stateDigest});
    expect(t.fromState).not.toBe(t.toState);
  }
},22000);
