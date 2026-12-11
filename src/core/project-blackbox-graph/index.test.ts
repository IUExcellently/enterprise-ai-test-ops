import {describe,expect,it} from 'vitest';
import {appendBlackboxObservation,buildBlackboxGraph,resumeBlackboxGraph} from './index.js';
const page={routeId:'market',roleId:'tester',viewportId:'pc',regions:['nav','list'],controls:['details'],facets:['list']};
const modal={...page,facets:['dialog']};
const input={version:1,targetId:'fixture',maxStates:3,maxSteps:3,observations:[page,modal,page],actions:['open','back']};
describe('只读页面状态检查点',()=>{
  it('相同路由保留业务状态和返回边，集合顺序不导致新节点',()=>{
    const {checkpoint:c}=buildBlackboxGraph({...input,observations:[page,modal,{...page,regions:['list','nav']}]});
    expect(c.states).toHaveLength(2);expect(c.currentStateId).toBe(c.states[0]?.stateId);
    expect(c.edges[0]?.to).toBe(c.edges[1]?.from);expect(c.authorization).toBe('not-inherited');expect(c.formal).toBe(false);
  });
  it('独立角色和视口不能混为同一页',()=>{
    expect(buildBlackboxGraph({...input,observations:[page,{...page,roleId:'guest'},{...page,viewportId:'mobile'}]}).checkpoint.states).toHaveLength(3);
  });
  it('拒绝原始页面数据、控件值和附加授权字段',()=>{
    for(const v of [{...page,timestamp:123},{...page,token:'secret'},{...page,controls:['a@b.c']},{...page,roleId:'A/B'}]){
      expect(()=>buildBlackboxGraph({...input,observations:[v],actions:[]})).toThrow();
    }
    expect(()=>buildBlackboxGraph({...input,approved:true})).toThrow();
  });
  it('跨会话恢复与人工重新授权分离，继续记录不会重置预算',()=>{
    const r=buildBlackboxGraph(input);
    expect(resumeBlackboxGraph(structuredClone(r.checkpoint),r.digest)).toEqual(r);
    const appended=appendBlackboxObservation(r.checkpoint,r.digest,'details',modal);
    expect(appended.checkpoint.edges).toHaveLength(3);
    expect(()=>appendBlackboxObservation(appended.checkpoint,appended.digest,'back',page)).toThrow('blackbox-step-budget');
    expect(()=>buildBlackboxGraph({...input,maxStates:1})).toThrow('blackbox-state-budget');
  });
  it('拒绝错误摘要、断边、伪造状态、额外节点和顺序篡改',()=>{
    const {checkpoint:c,digest}=buildBlackboxGraph(input);
    expect(()=>resumeBlackboxGraph(c,'wrong')).toThrow();
    for(const changed of [{...c,edges:c.edges.slice(1)},{...c,currentStateId:c.states[1]?.stateId},
      {...c,states:c.states.concat(c.states[1]!)},{...c,authorization:'granted'},
      {...c,states:c.states.map(s=>({...s,regions:['nav','list']}))}]){
      expect(()=>resumeBlackboxGraph(changed,digest)).toThrow();
    }
  });
});
