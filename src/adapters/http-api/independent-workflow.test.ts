import {createServer} from 'node:http';
import {once} from 'node:events';
import {expect,it} from 'vitest';
import {prepareIndependentWorkflow,runIndependentWorkflow} from './independent-workflow.js';

const bytes=(v:unknown)=>Buffer.from(JSON.stringify(v));
const catalog={version:1,id:'shelf',operations:[
  {id:'list',input:null,fields:{'/key':{values:['alpha','beta']}},routes:[{argument:null,path:'/shelves'}]},
  {id:'item',input:{values:['alpha','beta']},fields:{'/available':{values:[false,true]}},
    routes:[{argument:'alpha',path:'/items/alpha'},{argument:'beta',path:'/items/beta'}]},
]};
const plan={id:'shelf-plan',steps:[
  {id:'find',operation:'list',needs:[],argument:null,expectStatus:200,assertions:[{pointer:'/key',equals:'beta'}]},
  {id:'check',operation:'item',needs:['find'],argument:{from:'find',pointer:'/key'},expectStatus:200,assertions:[{pointer:'/available',equals:true}]}
]};
it('两份原件分别绑定，目录必须完整且不得携带服务响应或跨域路由',()=>{
  const summary=prepareIndependentWorkflow(bytes(catalog),bytes(plan));
  expect(summary.stepExpectations).toEqual([{id:'find',assertions:2},{id:'check',assertions:2}]);
  expect(prepareIndependentWorkflow(bytes(catalog),Buffer.concat([bytes(plan),Buffer.from(' ')])).planDigest).not.toBe(summary.planDigest);
  expect(()=>prepareIndependentWorkflow(bytes({...catalog,rows:[]}),bytes(plan))).toThrow();
  for (const routes of [[{argument:'alpha',path:'/items/alpha'}],[{argument:'alpha',path:'/one'},{argument:'alpha',path:'/two'}],
    [{argument:'alpha',path:'/same'},{argument:'beta',path:'/same'}],[{argument:'alpha',path:'//elsewhere'},{argument:'beta',path:'/beta'}]]){
    expect(()=>prepareIndependentWorkflow(bytes({...catalog,operations:[catalog.operations[0],{...catalog.operations[1],routes}]}),bytes(plan))).toThrow();
  }
});
it('独立本机工程服务控制实际状态；同一目录计划消费提取值，不能按预期生成响应',async()=>{
  const hits:string[]=[];
  const service=createServer((req,res)=>{
    hits.push(req.url??''); res.setHeader('Content-Type','application/json');
    res.end(JSON.stringify(req.url==='/shelves'?{key:'beta'}:{available:false}));
  });
  try{
    const ready=once(service,'listening');service.listen(0,'127.0.0.1');await ready;
    const addr=service.address();if(!addr||typeof addr==='string')throw Error('没有分配地址');
    const result=await runIndependentWorkflow(bytes(catalog),bytes(plan),{origin:'http://127.0.0.1:'+addr.port});
    expect(hits).toEqual(['/shelves','/items/beta']);expect(result.requests).toBe(2);
    expect(result.results.map(r=>[r.status,r.passedAssertions])).toEqual([['Passed',2],['Failed',1]]);
    const c=new AbortController();c.abort();
    await expect(runIndependentWorkflow(bytes(catalog),bytes(plan),{origin:'http://127.0.0.1:'+addr.port,signal:c.signal})).rejects.toThrow();
    expect(hits.length).toBe(2);
  }finally{if(service.listening){const closed=once(service,'close');service.close();service.closeAllConnections();await closed;}}
});
