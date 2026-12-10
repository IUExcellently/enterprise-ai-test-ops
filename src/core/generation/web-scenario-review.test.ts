import {describe,expect,it} from 'vitest';
import {makeWebScenarioReview} from './web-scenario-review.js';

const target='http://127.0.0.1:43970/example/list';
const bytes=(v:unknown)=>Buffer.from(JSON.stringify(v));
const scope={scopeVersion:1,routes:[
  {method:'GET',path:'/example/list',redirect:null},
  {method:'GET',path:'/example/new',redirect:null},
  {method:'POST',path:'/example/new',redirect:'/example/list'},
]};
const steps=[{op:'navigate',path:'/example/new'},
  {op:'fill',role:'textbox',name:'合成项目',value:'示例申请'},
  {op:'submit',name:'提交',method:'POST',path:'/example/new'},
  {op:'expect-text',role:'status',name:'处理状态',value:'待处理'},
  {op:'expect-no-horizontal-overflow',toleranceCssPx:1}];
const run=(p=bytes({scenarioVersion:1,steps}),s=bytes(scope),t=target,v=['375x900','1280x900'])=>makeWebScenarioReview(p,s,t,v,'failure-screenshot');
describe('多页面合成 Web 只读预审',()=>{
  it('绑定实际范围、字节、布局断言和不授权态；不会启动或采集',()=>{
    const r=run();
    expect(r).toMatchObject({outcome:'review-only',executed:false,browserStarted:false,evidenceCollected:false,executionAuthorized:false,
      navigationSideEffects:'unknown',viewports:[{width:375,height:900},{width:1280,height:900}]});
    expect(r.operations.at(-1)).toMatchObject({page:'/example/list',op:'expect-no-horizontal-overflow',toleranceCssPx:1});
    const drift=run(undefined,Buffer.from(JSON.stringify(scope,null,2)));
    expect(drift.scopeDigest).not.toBe(r.scopeDigest);expect(drift.reviewDigest).not.toBe(r.reviewDigest);
    expect(run(undefined,undefined,target,['375x901']).reviewDigest).not.toBe(r.reviewDigest);
    expect(run(Buffer.from(JSON.stringify({scenarioVersion:1,steps},null,2))).planDigest).not.toBe(r.planDigest);
  });
  it('拟提交不能引入新路由、HTTP 方法、环境导航或任意代码',()=>{
    for(const step of [
      {op:'navigate',path:'//host/path'},
      {op:'navigate',path:'/example/list?secret=1'},
      {op:'navigate',path:'/example/%2e%2e'},
      {op:'submit',name:'提交',method:'DELETE',path:'/example/new'},
      {op:'submit',name:'提交',method:'POST',path:'/example/list'},
      {op:'fill',role:'css',name:'body',value:'text'},
      {op:'fill',role:'textbox',name:'合成项目',value:'${secret}'},
      {op:'eval',code:'arbitrary'},
      {op:'expect-no-horizontal-overflow',toleranceCssPx:9},
    ]) expect(()=>run(bytes({scenarioVersion:1,steps:[steps[0],step,...steps.slice(2)]}))).toThrow();
  });
  it('拒绝未经许可的重定向、重复项、重复 JSON 键和非回环地址',()=>{
    for(const routes of [[...scope.routes,scope.routes[0]],scope.routes.map(r=>r.method==='POST'?{...r,redirect:'/outside'}:r),
        scope.routes.map(r=>r.method==='POST'?{...r,redirect:'http://example.test/'}:r)]){
      expect(()=>run(undefined,bytes({...scope,routes}))).toThrow();
    }
    expect(()=>run(undefined,undefined,'https://example.test/example/list')).toThrow();
    expect(()=>run(undefined,undefined,target,['375x900','375x900'])).toThrow();
    expect(()=>run(Buffer.from('{"scenarioVersion":1,"scenarioVersion":1,"steps":[]}'))).toThrow();
  });
});
