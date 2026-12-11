import { describe, expect, it } from 'vitest';
import { createFunctionalBridge, type BridgeFrame } from './index.js';
const scope={sessionId:'s1',targetId:'tenant-test',expiresAtMs:200,maxActions:4,maxObservations:5};
const f=():BridgeFrame=>({routeId:'r1',stateId:'panel',controls:[
  {id:'c1',role:'link',visible:true,enabled:true,resourceId:'doc-2'},
  {id:'c2',role:'button',visible:true,enabled:true},
  {id:'c3',role:'link',visible:false,enabled:true,resourceId:'doc-3'},
  {id:'c4',role:'link',visible:true,enabled:false,resourceId:'doc-4'},
]});
const suggestion=(o:{sessionId:string,targetId:string,stateId:string,observationId:string},id='c1',action='navigate')=>({
  sessionId:o.sessionId,targetId:o.targetId,stateId:o.stateId,observationId:o.observationId,controlId:id,action,
});
describe('单次、受限的观察与功能操作提案桥',()=>{
  it('快照不可变；同一控件只有可见的已映射普通链接可以导航',()=>{
    const b=createFunctionalBridge(scope),frame=f(),o=b.openObservation(frame,10);
    expect(Object.isFrozen(o.candidates)).toBe(true);
    expect(o.candidates).toEqual([{controlId:'c1',action:'inspect'},{controlId:'c1',action:'navigate'},
      {controlId:'c2',action:'inspect'},{controlId:'c4',action:'inspect'}]);
    frame.controls[0]!.resourceId='changed';
    expect(b.decide(suggestion(o),10)).toMatchObject({ok:true,resourceId:'doc-2',audit:{executed:false}});
    expect(b.decide(suggestion(o),10)).toMatchObject({ok:false,reason:'no-current-observation'});
  });
  it.each(['sessionId','stateId','targetId','observationId'])('拒绝不匹配的绑定 %s，失败也消耗这次观察',k=>{
    const b=createFunctionalBridge(scope),o=b.openObservation(f(),10),s=suggestion(o);
    expect(b.decide({...s,[k]:'other'},11)).toMatchObject({ok:false,reason:'stale-binding'});
    expect(b.decide(s,12).ok).toBe(false);
  });
  it('不能跨桥实例或跨观察版重放',()=>{
    const b=createFunctionalBridge(scope),b2=createFunctionalBridge(scope),o=b.openObservation(f(),10);
    b2.openObservation(f(),10);
    expect(b2.decide(suggestion(o),10).ok).toBe(false);
    b.openObservation(f(),10);
    expect(b.decide(suggestion(o),10).ok).toBe(false);
  });
  it.each(['c2','c3','c4','absent'])('非已映射的可用链接不能导航 %s',id=>{
    const b=createFunctionalBridge(scope),o=b.openObservation(f(),10);
    expect(b.decide(suggestion(o,id),10)).toMatchObject({ok:false,reason:'not-permitted'});
  });
  it('任务预算和回拨/过期时钟会停止，拒绝重复或非预期字段',()=>{
    const b=createFunctionalBridge({...scope,maxActions:1}),o=b.openObservation(f(),100);
    expect(b.decide({...suggestion(o),url:'not-an-input'},101)).toMatchObject({ok:false,reason:'invalid-proposal'});
    expect(b.decide(suggestion(b.openObservation(f(),102)),102)).toMatchObject({ok:false,reason:'action-budget'});
    const c=createFunctionalBridge(scope);
    const v=c.openObservation(f(),90);
    expect(c.decide(suggestion(v),70)).toMatchObject({reason:'clock-invalid'});
    expect(()=>c.openObservation(f(),95)).toThrow('session-closed');
    const d=createFunctionalBridge(scope),w=d.openObservation(f(),199);
    expect(d.decide(suggestion(w),200)).toMatchObject({reason:'scope-expired'});
  });
  it('失败的观察无旧授权，角色提示不能伪造资源或转成点击',()=>{
    const b=createFunctionalBridge(scope),o=b.openObservation(f(),10);
    expect(()=>b.openObservation({...f(),controls:[{id:'x',role:'button',visible:true,enabled:true,resourceId:'r'}]},10)).toThrow('control-invalid');
    expect(b.decide(suggestion(o),10).ok).toBe(false);
    expect(b.decide(suggestion(b.openObservation(f(),11),'c2','click'),11)).toMatchObject({ok:false});
    expect(b.decide(suggestion(b.openObservation(f(),11),'c2','inspect'),12)).toMatchObject({ok:true,resourceId:null});
    b.close();expect(()=>b.openObservation(f(),12)).toThrow('session-closed');
  });
});

describe('原生折叠面板的受限动作',()=>{
  const control={id:'summary1',role:'summary',visible:true,enabled:true,disclosure:'closed' as const};
  const frame=(controls:BridgeFrame['controls']):BridgeFrame=>({routeId:'demo',stateId:'fresh',controls});
  const scoped={...scope,nativeDisclosure:true as const};
  it.each([['closed','expand-disclosure'],['open','collapse-disclosure']] as const)('仅允许匹配 %s 的动作',(disclosure,action)=>{
    const b=createFunctionalBridge(scoped),o=b.openObservation(frame([{...control,disclosure}]),1);
    expect(o.candidates).toContainEqual({controlId:control.id,action});
    expect(b.decide(suggestion(o,control.id,action),2)).toMatchObject({ok:true,resourceId:null,audit:{executed:false}});
    expect(b.decide(suggestion(o,control.id,action),2).ok).toBe(false);
  });
  it('未启用的桥、错误角色或未知原生状态不能声明能力',()=>{
    expect(()=>createFunctionalBridge(scope).openObservation(frame([control]),1)).toThrow('control-invalid');
    for(const invalid of [{role:'button'},{disclosure:'unknown'}]){
      expect(()=>createFunctionalBridge(scoped).openObservation(frame([{...control,...invalid}] as BridgeFrame['controls']),1)).toThrow('control-invalid');
    }
  });
  it.each([{...control,enabled:false},{...control,visible:false},{id:control.id,role:'summary',visible:true,enabled:true}])('不满足前置条件不能展开',c=>{
    const b=createFunctionalBridge(scoped);
    const o=b.openObservation(frame([c]),1);
    expect(b.decide(suggestion(o,control.id,'expand-disclosure'),2).ok).toBe(false);
  });
  it('不能跨状态、指定额外操作或重复消耗预算',()=>{
    const b=createFunctionalBridge({...scoped,maxActions:2});
    const next=()=>suggestion(b.openObservation(frame([control]),1),control.id,'collapse-disclosure');
    expect(b.decide(next(),1)).toMatchObject({reason:'not-permitted'});
    expect(b.decide({...next(),selector:'#x'},1)).toMatchObject({reason:'invalid-proposal'});
    expect(b.decide(next(),1)).toMatchObject({reason:'action-budget'});
  });
});
