import {describe,expect,it,vi} from 'vitest';
import {runTwoStepFunctionalContract} from './two-step-functional-contract.js';
const c={lookupOperation:'lookup',detailOperation:'fetch',lookupValuePointer:'/row/handle',detailValuePointer:'/row/count',
  rejectedCodePointer:'/error/code',rejectedCode:'range',acceptedStatus:200,rejectedStatus:400,detailStatus:200,minimum:0,maximum:10};
describe('受限 API 数据依赖与独立预期',()=>{
  it('只传递获准标量，同一行统计结果；错误句柄阻断依赖步骤，其他行继续',async()=>{
    const dispatch=vi.fn((op:string,k:string)=>Promise.resolve(op==='fetch' ? {status:200,body:{row:{count:10}}} :
      {status:200,body:{row:{handle:k==='bad'?'outside':'approved'}}}));
    const out=await runTwoStepFunctionalContract(c,[{id:'bad',quantity:1},{id:'ok',quantity:10}],new Set(['approved']),dispatch);
    expect(out.map(r=>r.detail)).toEqual(['Blocked','Passed']);
    expect(dispatch.mock.calls).toEqual([['lookup','bad'],['lookup','ok'],['fetch','approved']]);
  });
  it('拒绝无效输入及未授权的可执行字段，调用传输前停止',async()=>{
    const dispatch=vi.fn();
    for(const extra of [{detailValuePointer:'/constructor'},{maximum:-1},{url:'https://example.invalid'},{rejectedStatus:200}]){
      await expect(runTwoStepFunctionalContract({...c,...extra},[{id:'a',quantity:2}],new Set(['ok']),dispatch)).rejects.toThrow();
    }
    expect(dispatch).not.toHaveBeenCalled();
  });
});
