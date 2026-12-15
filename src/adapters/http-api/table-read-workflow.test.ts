import {once} from 'node:events';
import {createServer} from 'node:http';
import {expect,it} from 'vitest';
import {writeResultWorkbookSheets} from '../../core/table-results/xlsx.js';
import {readApiDataset} from '../spreadsheet-xlsx/api-table-dataset.js';
import {prepareIndependentDataset} from './independent-dataset.js';
import {runIndependentWorkflow} from './independent-workflow.js';

const bytes=(v:unknown)=>Buffer.from(JSON.stringify(v));
const catalog=bytes({version:1,id:'stock',operations:[{id:'lookup',input:{values:[0,5]},
  fields:{'/available':{values:[true,false]}},routes:[{argument:0,path:'/stock/zero'},{argument:5,path:'/stock/five'}]}]});
const step={id:'lookup',operation:'lookup',needs:[],argument:{literal:0},expectStatus:200,
  assertions:[{pointer:'/available',equals:true}]};
const plan=bytes({id:'read-stock',steps:[step]});
const mapping=bytes({version:1,step:'lookup'});
const csv=Buffer.from('id,quantity\nzero,0\nfive,5\n');
function bind(dataset:ReturnType<typeof readApiDataset>){
  const p=dataset.readWorkflowProjection;
  if(p.status!=='for-review')throw Error('未生成可审查投影');
  const bound=prepareIndependentDataset(catalog,plan,Buffer.from(p.json),mapping);
  expect(bound.datasetDigest).toBe(p.datasetDigest);
  expect(bound.rows.map(({sourcePointer,key})=>({sourcePointer,key}))).toEqual(
    p.rowMap.map(({sourcePointer,key})=>({sourcePointer,key})));
  expect(p.rowMap.map(row=>row.sourceRow)).toEqual([2,3]);
  expect(p.executionAuthorized).toBe(false);
  return bound;
}
it('无损投影只绑定数量，原件字节变化产生不同身份；越界整批拒绝',()=>{
  const a=bind(readApiDataset(csv,'csv'));
  const b=bind(readApiDataset(Buffer.from(csv.toString().trimEnd()),'csv'));
  expect(a.id).not.toBe(b.id);
  expect(a.rows.map(row=>(JSON.parse(row.planBytes.toString()) as {steps:unknown[]}).steps[0])).toEqual([step,{...step,argument:{literal:5}}]);
  expect(()=>bind(readApiDataset(Buffer.from('id,quantity\nzero,0\nsix,6'),'csv'))).toThrow();
  const rows=Array.from({length:33},(_,i)=>'r'+i+',0');
  const big=readApiDataset(Buffer.from('id,quantity\n'+rows.join('\n')),'csv');
  expect(big.rows).toHaveLength(33);
  expect(big.readWorkflowProjection).toEqual({status:'too-many-rows',limit:32,executionAuthorized:false});
});
it.skipIf(process.platform!=='darwin'||process.env.TESTOPS_DATASET_LOOPBACK_SMOKE!=='1')(
  'CSV 和 XLSX 原件分别按同一独立预期执行真实回环查询；保留失败行和物理行号',async()=>{
    const x=writeResultWorkbookSheets([{name:'Samples',rows:[['id','quantity'],['zero','0'],['five','5']]}]);
    const sources=[bind(readApiDataset(csv,'csv')),bind(readApiDataset(x,'xlsx','Samples'))];
    expect(sources[0]!.id).not.toBe(sources[1]!.id);
    const received:string[]=[];
    const server=createServer((req,res)=>{
      received.push(req.method+' '+req.url);
      res.writeHead(200,{'content-type':'application/json'});
      res.end(JSON.stringify({available:req.url==='/stock/zero'}));
    });
    try{
      const ready=once(server,'listening');server.listen(0,'127.0.0.1');await ready;
      const address=server.address();
      if(!address||typeof address==='string')throw Error('非回环监听');
      const origin='http://127.0.0.1:'+address.port;
      for(const source of sources){
        const statuses=[];
        for(const row of source.rows){
          const result=await runIndependentWorkflow(catalog,row.planBytes,{origin});
          expect(result.requests).toBe(1);
          statuses.push(result.results[0]?.status);
        }
        expect(statuses).toEqual(['Passed','Failed']);
      }
      expect(received).toEqual(['GET /stock/zero','GET /stock/five','GET /stock/zero','GET /stock/five']);
    }finally{
      if(server.listening){const closed=once(server,'close');server.close();server.closeAllConnections();await closed;}
    }
  });
