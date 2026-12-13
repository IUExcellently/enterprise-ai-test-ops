import {describe,it,expect} from 'vitest';
import {personnelEngineeringTemplate as plan,parsePersonnelEngineeringPlan as parse} from './personnel-engineering-plan.js';
const bytes=(x:unknown)=>Buffer.from(JSON.stringify(x));
describe('固定合成搜索工程计划严格闭集',()=>{
  it('合法操作保留顺序且清空独立',()=>expect(parse(bytes(plan)).map(x=>x.action)).toEqual(['fill-approved','fill-approved','clear']));
  for(const [label,input] of Object.entries({
    自由输入:{...plan,operations:[{...plan.operations[0],token:'任意'},...plan.operations.slice(1)]},
    跳过空结果:{...plan,operations:[plan.operations[0],plan.operations[2]]},
    自选目标:{...plan,target:'https://example.invalid'},
    越权采集:{...plan,trace:true},
    改写断言:{...plan,operations:[{...plan.operations[0],expectedItems:[]},...plan.operations.slice(1)]},
    扩大选择器:{...plan,operations:[{...plan.operations[0],selector:'*'},...plan.operations.slice(1)]}
  }))it(label,()=>expect(()=>parse(bytes(input))).toThrow('personnel-plan-shape'));
});
