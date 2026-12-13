import {expect,it} from 'vitest';
import {parseOrderedOperations} from './declarative-operations.js';

const ids=['pickup','change','delivery'];
const operations=ids.map((stepId,i)=>({stepId,kind:'select-option',label:i===1?'周期':'交接 方式',
  fromOption:i===0?'自取':i===1?'今天':'配送',option:i===0?'配送':i===1?'明天':'自取'}));
const assertions=ids.map(stepId=>({stepId,kind:'visible',id:stepId+'-visible',label:'配送 地点',expected:true}));
const plan={version:3,maxOperations:9,operations,assertions};

it('同一步同控件不能通过换 ID 或空格重复计算谓词，更不能同时断言相反结果',()=>{
  for(const [expected,reason] of [[true,'duplicate-predicate'],[false,'conflicting-predicate']] as const){
    const duplicate={...assertions[0]!,label:'配送  地点',id:'alternative',expected};
    expect(()=>parseOrderedOperations({...plan,assertions:[assertions[0],duplicate,...assertions.slice(1)]},ids)).toThrow(reason);
  }
});
it('不同控件的同类断言与同一控件的不同谓词可并存，非相邻动作保留各自选中链',()=>{
  const a=assertions[0]!;
  expect(parseOrderedOperations({...plan,assertions:[a,{...a,id:'shown-date',label:'日期'},
    {...a,id:'required-place',kind:'required'},...assertions.slice(1)]},ids)).toEqual(operations);
  const broken=operations.map((o,i)=>i===2?{...o,label:'交接  方式',fromOption:'自取'}:o);
  expect(()=>parseOrderedOperations({...plan,operations:broken},ids)).toThrow('discontinuous-selection');
});

it('仅 V4 接受有明确布尔预期的启用态，旧版、未知谓词及相互矛盾的预期均拒绝',()=>{
  const first={...assertions[0]!,kind:'enabled',expected:false};
  const v4={...plan,version:4,assertions:[first,...assertions.slice(1)]};
  expect(parseOrderedOperations(v4,ids)).toEqual(operations);
  for(const version of [2,3,5])expect(()=>parseOrderedOperations({...v4,version},ids)).toThrow();
  for(const bad of [{...first,expected:'false'},{...first,kind:'clickable'}])
    expect(()=>parseOrderedOperations({...v4,assertions:[bad,...assertions.slice(1)]},ids)).toThrow('assertion');
  expect(()=>parseOrderedOperations({...v4,assertions:[first,{...first,id:'alternate',expected:true},...assertions.slice(1)]},ids)).toThrow('conflicting-predicate');
});
