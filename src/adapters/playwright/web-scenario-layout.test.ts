import {expect,it,vi} from 'vitest';
import {makeWebScenarioReview} from '../../core/generation/web-scenario-review.js';
import {observeScenarioLayout} from './web-scenario-layout.js';

const encode=(v:unknown)=>Buffer.from(JSON.stringify(v));
const review=makeWebScenarioReview(encode({scenarioVersion:1,steps:[{op:'navigate',path:'/requests'},
  {op:'expect-no-horizontal-overflow',toleranceCssPx:0}]}),encode({scopeVersion:1,routes:[{method:'GET',path:'/requests',redirect:null}]}),
'http://127.0.0.1:43972/requests',['375x900'],'failure-screenshot');
it('布局结果关联计划步骤、页面和视口，拒绝页面漂移并显式保留不可判定',async()=>{
  const viewport={width:375,height:900};
  const locator=vi.fn(()=>({elementHandle:()=>Promise.resolve({evaluate:()=>Promise.resolve([375,410]),dispose:()=>Promise.resolve()})}));
  const page={url:()=>review.target,viewportSize:()=>viewport,locator} as unknown as Parameters<typeof observeScenarioLayout>[3];
  expect(await observeScenarioLayout(review,2,viewport,page)).toMatchObject({step:2,planDigest:review.planDigest,viewport,observation:{status:'failed',overflowPx:35}});
  locator.mockClear();
  const bad={...page,url:()=>review.target+'/new'};
  expect(await observeScenarioLayout(review,2,viewport,bad)).toMatchObject({observation:{status:'indeterminate',reason:'binding-mismatch'}});
  expect(await observeScenarioLayout(review,2,{width:1280,height:900},page)).toMatchObject({observation:{status:'indeterminate'}});
  expect(locator).not.toHaveBeenCalled();
});
