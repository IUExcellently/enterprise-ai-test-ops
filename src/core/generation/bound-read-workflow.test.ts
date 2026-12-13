import {describe,expect,it,vi} from 'vitest';
import {runBoundReadWorkflow,type ReadWorkflow,type RegisteredReadOperation} from './bound-read-workflow.js';
const ops:RegisteredReadOperation[]=[
  {id:'catalog',input:null,fields:{'/valid':{values:[true]},'/marker':{values:[2,3]}}},
  {id:'article',input:{values:[2,3]},fields:{'/active':{values:[true]}}},
];
const plan:ReadWorkflow={id:'inventory',steps:[
  {id:'lookup',operation:'catalog',needs:[],argument:null,expectStatus:200,assertions:[{pointer:'/valid',equals:true}]},
  {id:'read',operation:'article',needs:['lookup'],argument:{from:'lookup',pointer:'/marker'},expectStatus:200,assertions:[{pointer:'/active',equals:true}]},
]};
describe('类型受限的只读操作图',()=>{
  it('预检拒绝向前依赖及目标值域不匹配，零派发',async()=>{
    const send=vi.fn();
    await expect(runBoundReadWorkflow({...plan,steps:[plan.steps[1]!,plan.steps[0]!]},ops,send)).rejects.toThrow();
    await expect(runBoundReadWorkflow(plan,[ops[0]!,{...ops[1]!,input:{values:['2','3']}}],send)).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
  });
  it('只传递已声明的普通值，不返回响应字段、响应全文或参数',async()=>{
    const send=vi.fn().mockResolvedValueOnce({status:200,body:{valid:true,marker:2,raw:'omitted'}}).mockResolvedValueOnce({status:200,body:{active:true}});
    const r=await runBoundReadWorkflow(plan,ops,send);
    expect(send.mock.calls).toEqual([['catalog',null],['article',2]]);
    expect(r.results.map(x=>x.status)).toEqual(['Passed','Passed']);
    expect(JSON.stringify(r)).not.toContain('omitted');
  });
  it('缺失或错误类型的字段不会被自动转换为目标参数',async()=>{
    for(const marker of [undefined,'2',4]){
      const send=vi.fn().mockResolvedValue({status:200,body:{valid:true,marker}});
      const r=await runBoundReadWorkflow(plan,ops,send);expect(r.results[1]?.status).toBe('Blocked');expect(send).toHaveBeenCalledTimes(1);
    }
  });
  it('未知传输中断停止整张图，绝不重发',async()=>{
    const send=vi.fn().mockRejectedValue(new Error('受控传输中断'));
    const r=await runBoundReadWorkflow({...plan,steps:[...plan.steps,{...plan.steps[0]!,id:'independent'}]},ops,send);
    expect(r.results.map(x=>x.status)).toEqual(['Error','Blocked','Blocked']);expect(send).toHaveBeenCalledTimes(1);
  });
});
