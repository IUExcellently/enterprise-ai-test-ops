import {expect,it} from 'vitest';
import {prepareScenarioBatch,summarizeScenarioBatch} from './web-scenario-batch.js';
const pin=(id:string)=>({id,version:1,digest:'sha256:'+'a'.repeat(64)});
const bytes=(o:unknown)=>Buffer.from(JSON.stringify(o));
const item={caseRef:pin('tc-a'),criteria:[{criterionRef:pin('ac-a'),assertionSteps:[3]},{criterionRef:pin('ac-b'),assertionSteps:[]}],
  planBytes:bytes({scenarioVersion:1,steps:[{op:'navigate',path:'/new'},{op:'submit',name:'保存',method:'POST',path:'/new'},
    {op:'expect-text',role:'status',name:'状态',value:'完成'}]}),
  scopeBytes:bytes({scopeVersion:1,routes:[{method:'GET',path:'/new',redirect:null},{method:'POST',path:'/new',redirect:'/list'},{method:'GET',path:'/list',redirect:null}]}),
  target:'http://127.0.0.1:43970/new',viewports:['375x900','1280x900'],evidence:'summary' as const,timeoutMs:1000};
const inputs=[item,{...item,caseRef:pin('tc-b')}],limit={get:8,post:4,timeMs:4000};
it('同计划跨用例的槽独立且稳定；重排改变批次而非槽键',()=>{
  const a=prepareScenarioBatch(inputs,limit),b=prepareScenarioBatch([...inputs].reverse(),limit);
  expect(a.total).toEqual(limit);expect(new Set(a.slots.map(s=>s.slotKey)).size).toBe(4);
  expect(a.batchDigest).not.toBe(b.batchDigest);expect(a.slots[0]?.slotKey).toBe(b.slots[2]?.slotKey);
});
it('拒绝超预算、重复用例、视口及非断言映射',()=>{
  for(const name of ['get','post','timeMs'] as const)expect(()=>prepareScenarioBatch(inputs,{...limit,[name]:limit[name]-1})).toThrow();
  for(const cases of [[item,item],[{...item,viewports:['375x900','375x900']}],[{...item,criteria:[{criterionRef:pin('ac-a'),assertionSteps:[2]}]}]])
    expect(()=>prepareScenarioBatch(cases,limit)).toThrow();
});
it('未执行、未映射及异常均不算通过；不接受覆盖结果、伪造通过和篡改计划',()=>{
  const batch=prepareScenarioBatch(inputs,limit),result={batchDigest:batch.batchDigest,slotKey:batch.slots[0]!.slotKey,outcome:'passed' as const,assertions:[{step:3,status:'passed' as const}]};
  const rows=summarizeScenarioBatch(batch,[result]);
  expect(rows[0]?.criteria.map(c=>[c.linked,c.mapped,c.observed,c.passed])).toEqual([[true,true,true,true],[true,false,false,false]]);
  expect(rows[1]?.outcome).toBe('not-run');
  expect(summarizeScenarioBatch(batch,[{...result,outcome:'indeterminate'}])[0]?.criteria[0]?.passed).toBe(false);
  for(const results of [[result,result],[{...result,assertions:[]}],[{...result,batchDigest:'wrong'}]])expect(()=>summarizeScenarioBatch(batch,results)).toThrow();
  batch.total.get++;expect(()=>summarizeScenarioBatch(batch,[])).toThrow();
});
