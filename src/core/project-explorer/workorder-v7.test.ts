import {expect,it} from 'vitest';
import {parseWorkorderV7,workorderTarget,workorderTransitions} from './workorder-v7.js';
const ids=['menu','tab','detail'];
const plan=()=>({version:7,targetId:workorderTarget,maxOperations:6,
  operations:workorderTransitions.map(({kind,label,from,to},i)=>({kind,label,from,to,stepId:ids[i]!})),
  assertions:workorderTransitions.map(({to},i)=>({stepId:ids[i]!,kind:'visible',label:to,expected:true,id:ids[i]+'-visible'}))});
it('只接受顺序完整的三个受审 UI 状态转换',()=>{expect(parseWorkorderV7(plan(),ids)).toHaveLength(3);});
it.each(['目标替换','缺少步骤','绕过前置状态','交换顺序','任意选择器','任意脚本','顶层地址','遗漏断言','扩大预算','重用断言编号','跨版本'])('%s 不准入',variant=>{
  const p=plan();
  switch(variant){
    case '目标替换':p.targetId='other';break;
    case '缺少步骤':p.operations.pop();break;
    case '绕过前置状态':Object.assign(p.operations[2]!,{from:'起始页'});break;
    case '交换顺序':p.operations.reverse();break;
    case '任意选择器':Object.assign(p.operations[0]!,{selector:'#menu'});break;
    case '任意脚本':Object.assign(p.operations[0]!,{evaluate:'noop'});break;
    case '顶层地址':Object.assign(p,{url:'https://invalid.example'});break;
    case '遗漏断言':p.assertions.pop();break;
    case '扩大预算':p.maxOperations++;break;
    case '重用断言编号':p.assertions[2]!.id=p.assertions[0]!.id;break;
    case '跨版本':p.version=6;break;
  }
  expect(()=>parseWorkorderV7(p,ids)).toThrow();
});
