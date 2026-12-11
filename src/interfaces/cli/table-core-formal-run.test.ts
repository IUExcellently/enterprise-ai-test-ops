import { createHash } from 'node:crypto';
import { createServer,type Server } from 'node:http';
import { once } from 'node:events';
import { mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,renameSync,rmSync,symlinkSync,writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename,join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { expect,it,vi } from 'vitest';
import type * as PreflightModule from './table-core-preflight.js';
import type * as Module from './table-core-formal-run.js';
import { prepareTableCases,readCsv } from '../../core/table-intake/index.js';
import { rehearseFormalClosure } from '../../adapters/fs-run-store/evidence-archive-closure.js';
import { copySyntheticArchive } from '../../adapters/fs-run-store/evidence-archive.js';
import { scanAssetPath } from '../../adapters/fs-asset-source/index.js';
import { compareRegression } from '../../core/assessment/regression.js';
import { renderTableResults } from '../../core/table-results/index.js';

const mod=await import(fileURLToPath(new URL('../../../dist/interfaces/cli/table-core-formal-run.js',import.meta.url))) as typeof Module;
const {runTableCorePreflight}=await import(fileURLToPath(new URL('../../../dist/interfaces/cli/table-core-preflight.js',import.meta.url))) as typeof PreflightModule;
const sha=(v:string)=>createHash('sha256').update(v).digest('hex');
const time='2026-12-11T00:00:00Z';
const approval={status:'approved',approval:{by:{type:'human',id:'engineering-only-fixture'},at:time,scope:'single'}};
const html='<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><button id="open">打开示例目录</button><main hidden><h1>示例目录</h1><button id="pick">选中北风助手</button><input aria-label="输入框"></main><script src="/assets/index-reviewproof.js"></script>';
const script="fetch('/api/experts').then(r=>r.json()).then(d=>{document.querySelector('#open').onclick=()=>document.querySelector('main').hidden=false;document.querySelector('#pick').onclick=()=>{document.querySelector('input').value=d.label}})";
function make(port:number){
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'table-core-runstore-engineering-')));
  const assets=join(dir,'assets'),runsDir=join(dir,'runs'),ledger=join(dir,'ledger'),source=join(dir,'sample.csv'),manifest=join(dir,'manifest.json');
  for(const p of [assets,runsDir,ledger])mkdirSync(p,{mode:0o700});
  const raw=Buffer.from('编号,标题,操作,预期\nENG-621,结构化证据工程替身,"打开示例目录\n选中北风助手\n发送","目录可见\n输入框显示北风助手\n发送结果"\n');
  const mapping=Buffer.from(JSON.stringify({version:1,sourceId:'sanitized-proof',sheet:'CSV',headerRow:1,
    columns:{caseId:'编号',title:'标题',steps:'操作',expected:'预期'},scope:{description:'仅结构化观测工程替身',stopCondition:'输入框显示北风助手',
      excludedActions:['发送'],rows:[{row:2,throughStep:2,expectedByStep:[{step:1,line:1},{step:2,line:2}]}]}}));
  const prepared=prepareTableCases(raw,mapping,[readCsv(raw)],time);
  const entry=prepared.entries[0]!,base=JSON.parse(Buffer.from(entry.bytes).toString('utf8')) as {id:string};
  const file=join(assets,basename(entry.path)), gateId='gate-engineering';
  writeFileSync(source,raw);writeFileSync(manifest,prepared.entries.at(-1)!.bytes);writeFileSync(file,entry.bytes);
  writeFileSync(join(assets,gateId+'.json'),JSON.stringify({schemaVersion:1,kind:'QualityGatePolicy',id:gateId,version:1,title:'工程门禁',
    origin:{method:'manual',createdBy:{type:'program',id:'engineering'},createdAt:time},review:approval,
    rules:[{id:'none-failed',type:'status-limit',level:'blocking',params:{status:'Failed',max:0}}]}));
  const input:Module.TableCoreInput={assets,runsDir,source,manifest,caseId:base.id,gateId,target:'http://127.0.0.1:'+port+'/',
    fixtureDigests:['sha256:'+sha('engineering-normal'),'sha256:'+sha('engineering-fault'),'sha256:'+sha('engineering-reset')],
    allowedAssets:[{path:'/',sha256:sha(html)},{path:'/assets/index-reviewproof.js',sha256:sha(script)}]};
  const proposal=mod.assembleTableCoreRun(input);
  writeFileSync(file,JSON.stringify({...base,review:approval,automation:{status:'automated',entry:'table-core-plan.json'},links:proposal.links}));
  return {dir,ledger,input};
}
it('同源材料或审批缺失都拒绝，启动回调和运行目录没有副作用',async()=>{
  const {dir,input,ledger}=make(43162),launchBrowser=vi.fn(),openViewport=vi.fn();
  try{
    await expect(mod.runSupervisedTableCore(input,{acquire:()=>Promise.resolve(null),launchBrowser,openViewport})).rejects.toThrow();
    await expect(mod.runSupervisedTableCore(input,{acquire:()=>Promise.resolve({executionDigest:'wrong',nonce:'syntheticapproval62100000',
      round:1,ledgerDir:ledger,expiresAt:Date.now()+3000}),launchBrowser,openViewport})).rejects.toThrow();
    expect(launchBrowser).not.toHaveBeenCalled();expect(openViewport).not.toHaveBeenCalled();expect(readdirSync(input.runsDir)).toEqual([]);
    writeFileSync(input.source,'漂移');expect(()=>mod.assembleTableCoreRun(input)).toThrow();
  }finally{rmSync(dir,{recursive:true,force:true});}
});
it('已安装命令将同一材料绑定为待审，不生成运行或授权；漂移、外部路径及链接均拒绝',()=>{
  const {dir,input,ledger}=make(43162), file=join(dir,'input.json');
  const description={...input,version:1,assets:'assets',runsDir:'runs',source:'sample.csv',manifest:'manifest.json'};
  const stdout=vi.fn(),stderr=vi.fn(),io={stdout,stderr};
  const inspect=(value:unknown)=>{
    stdout.mockClear();writeFileSync(file,JSON.stringify(value));
    const exit=runTableCorePreflight([file,'--json'],io);
    const output:unknown=JSON.parse(stdout.mock.calls[0]![0] as string);
    return {exit,output};
  };
  try{
    const before=readFileSync(input.source), expected=mod.assembleTableCoreRun(input);
    const actual=inspect(description);
    expect(actual.exit).toBe(0);
    expect(actual.output).toMatchObject({
      outcome:'review-required',executionDigest:expected.executionDigest,scope:expected.scope,reviewLinks:expected.links,
      authorization:'not-granted',executed:false,browserStarted:false,fixtureVerification:'declared-only',
    });
    const reject=(value:unknown)=>expect(inspect(value)).toEqual({exit:1,output:{
      reportVersion:1,outcome:'table-core-preflight-rejected',authorization:'not-granted',executed:false,browserStarted:false,
    }});
    for(const invalid of [{...description,approval:true},{...description,target:'https://example.invalid/'},
      {...description,source:'../sample.csv'},{...description,source:input.source},
      {...description,allowedAssets:[{...description.allowedAssets[0],script:'no'}]},
      {...description,allowedAssets:[description.allowedAssets[0],{path:'/assets/unrelated.js',sha256:'b'.repeat(64)}]}])reject(invalid);
    if(process.platform!=='win32'){
      symlinkSync(input.source,join(dir,'alias.csv'));
      reject({...description,source:'alias.csv'});
    }
    expect(readFileSync(input.source)).toEqual(before);
    writeFileSync(input.source,'独立工程替身漂移');reject(description);
    expect(readdirSync(input.runsDir)).toEqual([]);expect(readdirSync(ledger)).toEqual([]);
    expect(runTableCorePreflight([file,'--run'],io)).toBe(2);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
it('受信一次性授权只晋升运行内快照，启动异常仍永久消费轮次且不改原资产',async()=>{
  const {input,dir,ledger}=make(43163);
  try{
    const a=mod.assembleTableCoreRun(input);
    for(const item of [a.testcase,a.gate])writeFileSync(item.file,JSON.stringify({...item.doc,review:{status:'draft'}}));
    const before=mod.assembleTableCoreRun(input);
    const launchBrowser=vi.fn(()=>Promise.reject(Error('工程替身不启动浏览器')));
    const openViewport=vi.fn();
    const authority={acquire:(_scope:typeof before.scope,digest:string)=>Promise.resolve({
      executionDigest:digest,nonce:'independentapprovaltest001',round:1 as const,expiresAt:Date.now()+10000,
      ledgerDir:ledger,assetReview:{reviewerId:'offline-independent-reviewer',approvedAt:time},
    }),launchBrowser,openViewport};
    const r=await mod.runSupervisedTableCore(input,authority);
    expect(r.assessment.valid&&r.assessment.gate.outcome).not.toBe('passed');
    for(const snap of [before.testcase,before.gate]){
      const approved:unknown=JSON.parse(readFileSync(join(r.dir,'snapshot',snap.pin.id+'@'+snap.pin.version+'.json'),'utf8'));
      expect(approved).toMatchObject({review:{status:'approved',approval:{by:{type:'human',id:'offline-independent-reviewer'}}}});
      expect(readFileSync(snap.file)).toEqual(snap.bytes);
    }
    await expect(mod.runSupervisedTableCore(input,authority)).rejects.toThrow();
    expect(launchBrowser).toHaveBeenCalledTimes(1);
    expect(openViewport).not.toHaveBeenCalled();
    expect(readdirSync(ledger)).toHaveLength(1);
    expect(readdirSync(input.runsDir)).toHaveLength(1);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
const close=(server:Server)=>new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();});
it.skipIf(process.env.TESTOPS_TABLE_CORE_PROBE!=='1'||process.platform==='win32')('独立 Chrome 与正式记录格式联验：正常、错误实体、恢复，截图及门禁不相互污染',async()=>{
  const reserve=createServer();reserve.listen(0,'127.0.0.1');await once(reserve,'listening');
  const addr=reserve.address();if(!addr||typeof addr==='string')throw Error();
  const port=addr.port;await close(reserve);
  const {dir,input,ledger}=make(port);
  let escaped=0;
  try{
    const trial=async(round:1|2|3)=>{
      const result=await mod.runSupervisedTableCore(input,{
        acquire:(_scope,digest)=>Promise.resolve({executionDigest:digest,nonce:'syntheticapproval62100000',round,ledgerDir:ledger,expiresAt:Date.now()+25000}),
        launchBrowser:async()=>({browser:await chromium.launch({channel:'chrome',headless:true}),engineVersion:'1.65.2'}),
        async openViewport({configuration}){
          const srv=createServer((req,res)=>{
            if(req.method==='GET'&&req.url==='/')res.writeHead(200,{'content-type':'text/html'}).end(html);
            else if(req.method==='GET'&&req.url==='/assets/index-reviewproof.js')res.writeHead(200,{'content-type':'text/javascript'}).end(script);
            else if(req.method==='GET'&&req.url==='/api/experts')res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({label:round===2?'独立工程对象':'北风助手'}));
            else{escaped++;res.writeHead(409).end();}
          });
          srv.listen(port,'127.0.0.1');await once(srv,'listening');
          return {identity:'engineering-'+round+'-'+configuration,ownsListener:()=>srv.listening,close:()=>close(srv)};
        },
      });
      const m=JSON.parse(readFileSync(join(result.dir,result.runId+'.json'),'utf8')) as {state:string;abortReason?:unknown};
      expect(m.state,JSON.stringify(m.abortReason)).toBe('completed');
      expect(readdirSync(result.dir)).not.toContain('.work');
      expect(result.assessment.valid).toBe(true);
      if(!result.assessment.valid)throw Error();
      expect(result.assessment.rows.map(r=>r.status)).toEqual(round===2?['Failed','Failed']:['Passed','Passed']);
      expect(result.assessment.rows.map(r=>r.evidence.length)).toEqual(round===2?[2,2]:[1,1]);
      expect(result.assessment.gate.outcome).toBe(round===2?'blocked':'passed');
      const csv=renderTableResults(scanAssetPath(result.dir),readFileSync(input.manifest));
      expect(csv).toContain(result.runId);
      return result;
    };
    await trial(1);const failed=await trial(2),root=join(failed.dir,failed.runId+'.json');
    const preserved=readFileSync(root);
    const recovered=await trial(3);
    const oldScan=scanAssetPath(failed.dir),newScan=scanAssetPath(recovered.dir);
    const proofs=[readFileSync(join(failed.dir,"table-core-binding.txt")),readFileSync(join(recovered.dir,"table-core-binding.txt"))] as const;
    for(const config of ["desktop","mobile"])
      expect(compareRegression(oldScan,newScan,input.caseId,config,proofs).outcome).toBe("observed-recovery");
    expect(compareRegression(oldScan,newScan,input.caseId,"desktop",[proofs[1],proofs[0]]).outcome).toBe("inconclusive");
    expect(readFileSync(root)).toEqual(preserved);expect(escaped).toBe(0);
    // 只移动本测试所创建的目录，确保恢复不借用原件。
    const rehearsal=rehearseFormalClosure(failed.dir),archive=join(dir,"archive"),restored=join(dir,"restored");
    copySyntheticArchive("archive",failed.dir,archive,rehearsal.manifest,rehearsal.fingerprint);
    renameSync(failed.dir,join(dir,"removed-original"));
    copySyntheticArchive("restore",archive,restored,rehearsal.manifest,rehearsal.fingerprint);
    const restoredData=join(restored,"data");
    expect(rehearseFormalClosure(restoredData).fingerprint).toBe(rehearsal.fingerprint);
    expect(readFileSync(join(restoredData,failed.runId+".json"))).toEqual(preserved);
    const archivedProof=readFileSync(join(restoredData,"table-core-binding.txt"));
    for(const config of ["desktop","mobile"])
      expect(compareRegression(scanAssetPath(restoredData),newScan,input.caseId,config,[archivedProof,proofs[1]]).outcome).toBe("observed-recovery");
    await expect(trial(3)).rejects.toThrow();
  }finally{rmSync(dir,{recursive:true,force:true});}
},65000);
