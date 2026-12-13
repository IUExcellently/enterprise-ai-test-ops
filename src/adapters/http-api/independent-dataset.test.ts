import {once} from 'node:events';
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {expect,it} from 'vitest';
import {prepareIndependentDataset as bind} from './independent-dataset.js';
import {prepareIndependentWorkflow,runIndependentWorkflow} from './independent-workflow.js';
const buf=(v:unknown)=>Buffer.from(JSON.stringify(v));
const catalog=buf({version:1,id:'inventory',operations:[{id:'item',input:{values:['a','b']},
  fields:{'/available':{values:[true,false]}},routes:[{argument:'a',path:'/items/a'},{argument:'b',path:'/items/b'}]}]});
const plan={id:'lookup',steps:[{id:'item',operation:'item',needs:[],argument:{literal:'a'},
  expectStatus:200,assertions:[{pointer:'/available',equals:true}]}]};
const map=buf({version:1,step:'item'}), doc={version:1,id:'stock-rows',rows:[{key:'first',value:'a'},{key:'second',value:'b'}]};
const apply=(data:Uint8Array)=>bind(catalog,buf(plan),data,map);
it('JSON 数据原件仅改变已审 literal；行号与计划字节可复核，断言保持独立',()=>{
 const raw=buf(doc),bound=apply(raw);
 expect(bound.maxRequests).toBe(2);
 expect(bound.datasetDigest).toBe('sha256:'+createHash('sha256').update(raw).digest('hex'));
 expect(bound.rows.map(r=>[r.key,r.sourceRow,r.sourcePointer])).toEqual([['first',1,'/rows/0'],['second',2,'/rows/1']]);
 for(const [i,r] of bound.rows.entries()){
  expect(JSON.parse(r.planBytes.toString())).toEqual({...plan,steps:[{...plan.steps[0],argument:{literal:doc.rows[i]!.value}}]});
  expect(prepareIndependentWorkflow(catalog,r.planBytes).planDigest).toBe(r.planDigest);
 }
 expect(apply(Buffer.concat([raw,Buffer.from('\n')])).datasetDigest).not.toBe(bound.datasetDigest);
 expect(raw.equals(buf(doc))).toBe(true);
});
it('拒绝重复键、越界值、改写预期/操作、超限、空行及未知列，不返回部分结果',()=>{
 for(const bad of [[{key:'x',value:'b',equals:false}],[{key:'x',value:'a'},{key:'x',value:'b'}],
   [{key:'x',value:'c'}],[{key:'x',value:1}],[{key:'x',value:'=a'}],[],
   Array.from({length:33},(_,i)=>({key:'r'+i,value:'a'}))]){
  expect(()=>apply(buf({...doc,rows:bad}))).toThrow();
 }
 expect(()=>apply(Buffer.from('{"version":1,"version":1,"id":"stock-rows","rows":[]}'))).toThrow();
 expect(()=>bind(catalog,buf(plan),buf(doc),buf({version:1,step:'elsewhere'}))).toThrow();
 expect(()=>bind(catalog,buf(plan),buf(doc),buf({version:1,step:'item',operation:'new'}))).toThrow();
});

it.skipIf(process.env.TESTOPS_DATASET_LOOPBACK_SMOKE!=='1')('同一预期的两行 JSON 进入独立回环服务；每行保留真实断言',async()=>{
 const requested:string[]=[];
 const server=createServer((request,response)=>{
  const path=request.url??'';
  if(request.method!=='GET'||!['/items/a','/items/b'].includes(path)){response.writeHead(404);response.end();return;}
  requested.push(path);
  response.writeHead(200,{'content-type':'application/json'});
  response.end(JSON.stringify({available:path==='/items/a'}));
 });
 try{
  const ready=once(server,'listening');server.listen(0,'127.0.0.1');await ready;
  const addr=server.address();
  if(!addr||typeof addr==='string'||addr.address!=='127.0.0.1')throw Error('非回环环境');
  const origin='http://127.0.0.1:'+addr.port,rows=apply(buf(doc)).rows;
  const statuses=[];
  for(const row of rows){
   const observed=await runIndependentWorkflow(catalog,row.planBytes,{origin});
   expect(observed.requests).toBe(1);
   statuses.push(observed.results[0]?.status);
  }
  expect(statuses).toEqual(['Passed','Failed']);
  expect(requested).toEqual(['/items/a','/items/b']);
 }finally{if(server.listening){const done=once(server,'close');server.close();server.closeAllConnections();await done;}}
});
