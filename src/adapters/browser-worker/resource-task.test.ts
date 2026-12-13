import {describe,expect,it} from 'vitest';
import {evaluateResourceFrames,runFixedResourceTask} from './resource-task.js';
describe('固定工作器实际资源任务',()=>{
  it('真实线程传输两块并收回实际计算结果',async()=>{expect(await runFixedResourceTask()).toMatchObject({state:'completed',observations:{count:3,total:10},formalReady:false,evidenceCount:0,cleanup:'worker-exited'});});
  it('拒绝截断、错位、跨任务和字节漂移',()=>{
    const task='a'.repeat(36), b=Buffer.from('{"quantities":[2,3,5]}');
    const frames=[b.subarray(0,10),b.subarray(10)].map((bytes,index)=>({bytes,task,index,id:'quantity-list-v1'}));
    for(const bad of [[frames[0]],[frames[1],frames[0]],[{...frames[0],task:'b'.repeat(36)},frames[1]],[{...frames[0],bytes:Buffer.alloc(10)},frames[1]]])
      expect(()=>evaluateResourceFrames(bad,task)).toThrow();
  });
  it('取消后不启动新任务',async()=>{await expect(runFixedResourceTask(AbortSignal.abort())).rejects.toThrow();});
});
