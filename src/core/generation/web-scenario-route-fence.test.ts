import { expect,it } from 'vitest';
import {makeWebScenarioReview} from './web-scenario-review.js';
import {prepareScenarioRouteFence} from './web-scenario-route-fence.js';
const origin='http://127.0.0.1:43975',url=origin+'/requests';
const encode=(v:unknown)=>Buffer.from(JSON.stringify(v));
const review=makeWebScenarioReview(encode({scenarioVersion:1,steps:[{op:'navigate',path:'/requests/new'},
  {op:'submit',name:'提交',method:'POST',path:'/requests'},{op:'expect-no-horizontal-overflow',toleranceCssPx:0}]}),
encode({scopeVersion:1,routes:[{method:'GET',path:'/requests/new',redirect:null},
  {method:'GET',path:'/requests',redirect:null},{method:'POST',path:'/requests',redirect:'/requests'}]}),
url,['375x900'],'failure-screenshot');
it('仅完成本次允许的同源 POST、303、单次 GET 及终点，旧请求不复用',()=>{
  const fence=prepareScenarioRouteFence(review,2);
  expect(fence.complete(url)).toBe(false);
  expect(fence.request({method:'POST',url,topLevel:true})).toBe(true);
  expect(fence.response({status:303,location:'/requests'})).toBe(true);
  expect(fence.request({method:'GET',url,topLevel:true})).toBe(true);
  expect(fence.response({status:200})).toBe(true);
  expect(fence.complete(url)).toBe(true);
  expect(fence.request({method:'GET',url,topLevel:true})).toBe(false);
  expect(fence.complete(url)).toBe(false);
});
it('未知跳转状态、非主框架、额外路径或提前 GET 永久拒绝该操作',()=>{
  for(const attempt of [{method:'POST',url:url+'?status=pending',topLevel:true},{method:'POST',url,topLevel:false},{method:'GET',url,topLevel:true}]){
    const fence=prepareScenarioRouteFence(review,2);
    expect(fence.request(attempt)).toBe(false);
    expect(fence.request({method:'POST',url,topLevel:true})).toBe(false);
  }
  for(const wrong of [{status:302,location:'/requests'},{status:303,location:url},{status:303,location:'/requests/new'}]){
    const fence=prepareScenarioRouteFence(review,2);
    expect(fence.request({method:'POST',url,topLevel:true})).toBe(true);
    expect(fence.response(wrong)).toBe(false);
    expect(fence.complete(url)).toBe(false);
  }
  expect(()=>prepareScenarioRouteFence(review,3)).toThrow();
});
