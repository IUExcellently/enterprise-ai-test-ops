import {expect,it} from 'vitest';
import {parseReviewedV6} from './bounded-v6.js';
import {parsePersonnelOperations} from './personnel-v5.js';
const targetId='synthetic-room-booking';
const step={kind:'set-checked',stepId:'one',label:'需要设备',fromChecked:false,checked:true};
const assertion={id:'checked-one',stepId:'one',label:'需要设备',kind:'checked',expected:true};
const plan={version:6,targetId,maxOperations:4,operations:[step],assertions:[assertion]};
it('按独立包内目标能力约束；不接受外来控件、数据或任意执行字段',()=>{
  expect(parseReviewedV6(plan,['one'])).toEqual([step]);
  for(const op of [{...step,label:'input[type=checkbox]'},{...step,checked:'false'},{...step,url:'https://example.invalid'},
    {kind:'fill-approved',stepId:'one',label:'设备说明',fromText:'',text:'未经登记数据'}]){
    expect(()=>parseReviewedV6({...plan,operations:[op]},['one'])).toThrow();
  }
  expect(()=>parseReviewedV6({...plan,targetId:'https://example.invalid'},['one'])).toThrow();
  expect(()=>parseReviewedV6({...plan,assertions:[{...assertion,label:'设备说明'}]},['one'])).toThrow();
  expect(()=>parsePersonnelOperations({...plan,version:5},['one'])).toThrow();
});
it('明确输入白名单、有序状态、断言覆盖与版本隔离',()=>{
  const fill={kind:'fill-approved',stepId:'one',label:'设备说明',fromText:'',text:'投影'};
  const clear={kind:'clear',stepId:'two',label:'设备说明',fromText:'投影',text:''};
  const p={...plan,operations:[fill,clear],assertions:[assertion,{...assertion,stepId:'two',id:'obs-two'}]};
  expect(parseReviewedV6(p,['one','two'])).toEqual([fill,clear]);
  expect(()=>parseReviewedV6({...p,operations:[fill,{...clear,fromText:''}]},['one','two'])).toThrow();
  expect(()=>parseReviewedV6({...p,assertions:[assertion]},['one','two'])).toThrow();
  expect(()=>parseReviewedV6({...p,version:5},['one','two'])).toThrow();
});

it('V6 人员检索仅接受绑定到真实控件的已登记文本、行数和有序项',()=>{
  const op={kind:'fill-approved',stepId:'one',label:'人员查询',fromText:'',text:'合成甲'};
  const mk=(kind:string,label:string,expected:unknown)=>({kind,label,expected,id:kind,stepId:'one'});
  const a=[mk('input-text','人员查询','合成甲'),mk('item-count','查询结果',1),mk('ordered-items','查询结果',['合成甲'])];
  const p={...plan,targetId:'synthetic-personnel-search',operations:[op],assertions:a};
  expect(parseReviewedV6(p,['one'])).toEqual([op]);
  for(const rejected of [mk('ordered-items','查询结果',['合成甲','合成甲']),mk('item-count','查询结果',4),mk('input-text','查询结果','合成甲'),mk('ordered-items','查询结果',['页面任意文本'])])
    expect(()=>parseReviewedV6({...p,assertions:[rejected]},['one'])).toThrow();
});
