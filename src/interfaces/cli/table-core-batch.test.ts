import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { basename,join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { expect,it,vi } from 'vitest';
import type * as Batch from './table-core-batch.js';
import type * as Single from './table-core-formal-run.js';
import { canonicalJson } from '../../core/assets/index.js';
import { renderBatchResultsCsv, renderBatchResultsXlsx } from '../../core/table-batch-results/index.js';
import { writeResultWorkbookSheets } from '../../core/table-results/xlsx.js';
import { readCsv } from '../../core/table-intake/index.js';
import { prepareTableBatch } from '../../core/table-intake/batch.js';
import { readXlsx } from '../../adapters/spreadsheet-xlsx/index.js';
import { rehearseFormalClosure } from '../../adapters/fs-run-store/evidence-archive-closure.js';
import { withTableBatchSession } from '../../adapters/fs-run-store/table-batch-session.js';

const batch=await import(fileURLToPath(new URL('../../../dist/interfaces/cli/table-core-batch.js',import.meta.url))) as typeof Batch;
const single=await import(fileURLToPath(new URL('../../../dist/interfaces/cli/table-core-formal-run.js',import.meta.url))) as typeof Single;
const sha=(v:string)=>createHash('sha256').update(v).digest('hex');
const date='2026-12-11T00:00:00Z';
const html='<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><button id="open">打开示例目录</button><main hidden><h1>示例目录</h1><button id="pick">选中北风助手</button><input aria-label="输入框"></main><script src="/assets/index-demo-batch.js"></script>';
const script="fetch('/api/experts').then(r=>r.json()).then(d=>{document.querySelector('#open').onclick=()=>document.querySelector('main').hidden=false;document.querySelector('#pick').onclick=()=>{document.querySelector('input').value=d.label}})";
const close=(server:Server)=>new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();});

function setup(port:number,useWorkbook=false){
  const dir=realpathSync.native(mkdtempSync(join(tmpdir(),'testops-batch-core-')));
  const assets=join(dir,'assets'),runsDir=join(dir,'runs'),rounds=join(dir,'rounds'),batchDir=join(dir,'batch');
  for(const p of [assets,runsDir,rounds,batchDir])mkdirSync(p,{mode:0o700});
  const source=join(dir,useWorkbook?'original.xlsx':'original.csv'),manifest=join(dir,'manifest.json'),mappingFile=join(dir,'mapping.json');
  const cells=(x:string)=>['CASE-'+x,'批次对照'+x,'打开示例目录\n选中北风助手\n发送','目录可见\n输入框显示北风助手\n发送结果'];
  const columns=['编号','标题','操作','预期'];
  const raw=useWorkbook?writeResultWorkbookSheets([{name:'市场',rows:[columns,cells('A'),cells('B')]},
    {name:'切换',rows:[columns,cells('C')]}]):
    Buffer.from(columns.join(',')+'\n'+['A','B','C'].map(x=>cells(x).map(v=>'"'+v+'"').join(',')).join('\n')+'\n');
  const rule=(sheet:string,rows:number[])=>({version:1,sourceId:'batch-engineering',sheet,headerRow:1,
    columns:{caseId:'编号',title:'标题',steps:'操作',expected:'预期'},scope:{description:'仅本机合成选中，不发送',stopCondition:'输入框显示北风助手',
      excludedActions:['发送'],rows:rows.map(row=>({row,throughStep:2,expectedByStep:[{step:1,line:1},{step:2,line:2}]}))}});
  const mapping=Buffer.from(JSON.stringify({version:1,mappings:useWorkbook?[rule('市场',[2,3]),rule('切换',[2])]:[rule('CSV',[2,7,12])]}));
  const prepared=prepareTableBatch(raw,mapping,useWorkbook?readXlsx(raw,true):[readCsv(raw)],date);
  const cases=prepared.entries.filter(x=>x.path.startsWith('assets/'));
  const gateId='gate-batch-eng';
  writeFileSync(source,raw);
  writeFileSync(mappingFile,mapping);
  const sources=new Map<string,string>();
  for(const [i,e] of prepared.entries.filter(e=>e.path.startsWith('sheets/')).entries()){
    const file=i?join(dir,'manifest-'+i+'.json'):manifest;
    writeFileSync(file,e.bytes);
    const data=JSON.parse(Buffer.from(e.bytes).toString('utf8')) as {cases:{caseId:string}[]};
    for(const r of data.cases)sources.set(r.caseId,file);
  }
  writeFileSync(join(assets,gateId+'.json'),JSON.stringify({schemaVersion:1,kind:'QualityGatePolicy',id:gateId,version:1,title:'批次工程门禁',
    origin:{method:'manual',createdBy:{type:'program',id:'engineering'},createdAt:date},review:{status:'draft'},
    rules:[{id:'none-failed',type:'status-limit',level:'blocking',params:{status:'Failed',max:0}}]}));
  for(const e of cases)writeFileSync(join(assets,basename(e.path)),e.bytes);
  const entries=cases.map(e=>{
    const path=join(assets,basename(e.path)),base=JSON.parse(Buffer.from(e.bytes).toString('utf8')) as {id:string};
    const f:Single.TableCoreInput={assets,runsDir,source,manifest:sources.get(base.id)!,caseId:base.id,gateId,target:'http://127.0.0.1:'+port+'/',
      fixtureDigests:['normal','fault','reset'].map(x=>'sha256:'+sha(x)) as [string,string,string],
      allowedAssets:[{path:'/',sha256:sha(html)},{path:'/assets/index-demo-batch.js',sha256:sha(script)}]};
    const proposal=single.assembleTableCoreRun(f);
    writeFileSync(path,JSON.stringify({...base,automation:{status:'automated',entry:'table-core-plan.json'},links:proposal.links}));
    return f;
  });
  const request:Batch.CoreBatchInput={batchId:'engineering-batch',mappingFile,
    deadlineMs:Date.now()+120000,maxCases:3,maxUnits:12,cases:entries.map((input,i)=>({input,timeoutMs:20000,
      dependsOn:i===1?[entries[0]!.caseId]:[],excludedExpectedLines:[3]}))};
  const {plan,material}=batch.prepareSupervisedTableCoreBatch(request);
  const {privateKey,publicKey}=generateKeyPairSync('ed25519');
  const expiresAt=new Date(Date.now()+130000).toISOString();
  const seal=(reviewDigest:string,num:number)=>{
    const data={authority:'ai-testops-table-consumer-v1',reviewDigest,nonce:String(num).padStart(32,'0'),round:1,
      approvedAt:new Date(Date.now()-1000).toISOString(),expiresAt};
    return Buffer.from(JSON.stringify({...data,signature:sign(null,Buffer.from(canonicalJson(data)),privateKey).toString('base64url')}));
  };
  const trust={reviewerId:'ephemeral-synthetic-reviewer',key:publicKey},batchApproval=seal(plan.reviewDigest,1);
  const caseApprovals=new Map(material.items.map((x,i)=>[x.id,seal(x.executionDigest,i+2)]));
  return {dir,batchDir,runsDir,raw,source,request,host:{trust,batchApproval,caseApprovals,roundLedgerRoot:rounds}};
}
it('独立审批失败不启动浏览器、不登记用例；存量会话不允许并行恢复',async()=>{
  const f=setup(43182);
  const core={launchBrowser:vi.fn(),openViewport:vi.fn()};
  try{
    const invalid={...f.host,core,batchApproval:Buffer.from('{}')};
    await expect(batch.superviseTableCoreBatch(f.request,f.batchDir,invalid,'create')).rejects.toThrow();
    const altered={...f.request,maxUnits:8};
    await expect(batch.superviseTableCoreBatch(altered,f.batchDir,{...f.host,core},'create')).rejects.toThrow();
    await withTableBatchSession(f.batchDir,f.request.batchId,async()=>{
      await expect(batch.superviseTableCoreBatch(f.request,f.batchDir,{...f.host,core},'create')).rejects.toThrow();
    });
    expect(core.launchBrowser).not.toHaveBeenCalled();
    expect(readdirSync(f.batchDir)).toEqual([]);
    expect(readdirSync(f.runsDir)).toEqual([]);
  }finally{rmSync(f.dir,{recursive:true,force:true});}
});
it.skipIf(process.env.TESTOPS_TABLE_BATCH_PROBE!=='1'||process.platform==='win32')('真实 Chrome 子 Run：失败后依赖阻塞，无关项继续，回读原表、证据和门禁',async()=>{
  const probe=createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');
  const address=probe.address();if(!address||typeof address==='string')throw Error('测试端口未分配');
  const port=address.port;await close(probe);
  const f=setup(port,true);
  let launches=0,escaped=0;
  const host={...f.host,core:{
    launchBrowser:async()=>{launches++;return {browser:await chromium.launch({channel:'chrome',headless:true}),engineVersion:'1.65.2'};},
    async openViewport({configuration}:{configuration:string}){
      const srv=createServer((req,res)=>{
        if(req.method==='GET'&&req.url==='/')res.writeHead(200,{'content-type':'text/html'}).end(html);
        else if(req.method==='GET'&&req.url==='/assets/index-demo-batch.js')res.writeHead(200,{'content-type':'text/javascript'}).end(script);
        else if(req.method==='GET'&&req.url==='/api/experts')res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({label:launches===1?'独立工程对象':'北风助手'}));
        else{escaped++;res.writeHead(409).end();}
      });
      srv.listen(port,'127.0.0.1');await once(srv,'listening');
      return {identity:'batch-eng-'+launches+'-'+configuration,ownsListener:()=>srv.listening,close:()=>close(srv)};
    },
  }};
  try{
    const out=await batch.superviseTableCoreBatch(f.request,f.batchDir,host,'create');
    if(out.stopReason){
      const native=readdirSync(f.runsDir).map(id=>{
        const dir=join(f.runsDir,id);
        let issue:string|undefined;
        try{rehearseFormalClosure(dir);}catch(e){issue=e instanceof Error?e.message:'未知';}
        const doc=JSON.parse(readFileSync(join(dir,id+'.json'),'utf8')) as {state:string;abortReason?:unknown};
        return {id,state:doc.state,abortReason:doc.abortReason,issue};
      });
      throw Error(JSON.stringify({stopReason:out.stopReason,native}));
    }
    expect(out.states.map(x=>x.state)).toEqual(['failed','dependency-blocked','passed']);
    const resumed=await batch.superviseTableCoreBatch(f.request,f.batchDir,host,'resume');
    expect(resumed.head).toBe(out.head);
    expect(launches).toBe(2);
    expect(escaped).toBe(0);
    const report=await batch.projectSupervisedTableCoreBatch(f.request,f.batchDir,host.batchApproval,host.caseApprovals,host.trust);
    expect(report).toMatchObject({gate:'blocked',included:3,executed:2,requiredSlots:12,observedSlots:8});
    expect(report.rows.filter(x=>x.originalId==='CASE-C').every(x=>x.sheet==='切换'&&x.row===2)).toBe(true);
    await expect(batch.projectSupervisedTableCoreBatch(f.request,f.batchDir,host.batchApproval,host.caseApprovals,host.trust,'sha256:'+'1'.repeat(64))).rejects.toThrow();
    const differentTrust={...host.trust,key:generateKeyPairSync('ed25519').publicKey};
    await expect(batch.projectSupervisedTableCoreBatch(f.request,f.batchDir,host.batchApproval,host.caseApprovals,differentTrust)).rejects.toThrow();
    expect(report.counts).toMatchObject({Passed:1,Failed:1,Blocked:1});
    const csv=renderBatchResultsCsv(report);
    for(const s of ['CASE-A','CASE-B','CASE-C','范围排除','门禁原因'])expect(csv).toContain(s);
    const workbook=readXlsx(renderBatchResultsXlsx(report),true);
    expect(workbook.map(s=>s.name)).toEqual(['批次汇总','用例明细','断言明细','证据索引','候选缺陷','排除和待确认']);
    expect(workbook.flatMap(s=>s.rows.flatMap(row=>row.values))).toContain('CASE-C');
    expect(readFileSync(f.source)).toEqual(f.raw);
    const first=report.states[0]?.reservedRunId;
    if(!first)throw Error('缺少已绑定 Run ID');
    writeFileSync(join(f.runsDir,first,'table-core-binding.txt'),'漂移');
    await expect(batch.projectSupervisedTableCoreBatch(f.request,f.batchDir,host.batchApproval,host.caseApprovals,host.trust)).rejects.toThrow();
  }finally{rmSync(f.dir,{recursive:true,force:true});}
},90000);

it('公开命令重算材料，只读输出审核摘要，不接受运行参数',()=>{
  const f=setup(43183);
  try{
    const cases=f.request.cases.map((x,i)=>{
      const file='single-'+i+'.json';
      const input=x.input;
      writeFileSync(join(f.dir,file),JSON.stringify({...input,version:1,assets:'assets',runsDir:'runs',
        source:'original.csv',manifest:'manifest.json'}));
      return {input:file,dependsOn:x.dependsOn,timeoutMs:x.timeoutMs,excludedExpectedLines:x.excludedExpectedLines};
    });
    const path=join(f.dir,'batch.json');
    const {batchId,deadlineMs,maxCases,maxUnits}=f.request;
    writeFileSync(path,JSON.stringify({version:1,batchId,deadlineMs,maxCases,maxUnits,mapping:'mapping.json',cases}));
    const bin=fileURLToPath(new URL('../../../bin/testops.js',import.meta.url));
    const call=(flag:string)=>execFileSync(process.execPath,[bin,'table-batch-preflight',path,flag],{encoding:'utf8',stdio:['ignore','pipe','pipe']});
    expect(JSON.parse(call('--json'))).toMatchObject({outcome:'review-required',authorization:'not-granted',executed:false,
      browserStarted:false,reviewDigest:batch.prepareSupervisedTableCoreBatch(f.request).plan.reviewDigest});
    expect(()=>call('--run')).toThrow();
    writeFileSync(f.request.mappingFile,'{}');
    expect(()=>call('--json')).toThrow();
    expect(readdirSync(f.batchDir)).toEqual([]);
    expect(readdirSync(f.runsDir)).toEqual([]);
  }finally{rmSync(f.dir,{recursive:true,force:true});}
});
it('浏览器启动失败保留已预留的原生 Run，重新打开不再派发',async()=>{
  const f=setup(43184);
  const core={launchBrowser:vi.fn().mockRejectedValue(Error('合成浏览器关闭')),openViewport:vi.fn()};
  try{
    const host={...f.host,core};
    const out=await batch.superviseTableCoreBatch(f.request,f.batchDir,host,'create');
    expect(out.states.map(x=>x.state)).toEqual(['indeterminate','stopped','stopped']);
    const id=readdirSync(f.runsDir)[0];
    expect(id).toBeDefined();
    const report=await batch.projectSupervisedTableCoreBatch(f.request,f.batchDir,host.batchApproval,host.caseApprovals,host.trust);
    expect(report.gate).toBe('blocked');
    expect(report.states[0]?.reservedRunId).toBe(id);
    expect(report.observedSlots).toBe(0);
    expect(await batch.superviseTableCoreBatch(f.request,f.batchDir,host,'resume')).toMatchObject({head:out.head});
    expect(core.launchBrowser).toHaveBeenCalledTimes(1);
    expect(core.openViewport).not.toHaveBeenCalled();
  }finally{rmSync(f.dir,{recursive:true,force:true});}
});
