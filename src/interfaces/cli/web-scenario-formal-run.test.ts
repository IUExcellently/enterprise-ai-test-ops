import { chmodSync, cpSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import { chromium } from 'playwright-core';
import { it, expect, vi } from 'vitest';
import { fileURLToPath } from 'node:url';
import type * as ScenarioFormalModule from './web-scenario-formal-run.js';
import type { ScenarioRunInput } from './web-scenario-formal-run.js';
import { assess } from '../../core/assessment/model.js';
import { compareRegression } from '../../core/assessment/regression.js';
import { rehearseFormalClosure } from '../../adapters/fs-run-store/evidence-archive-closure.js';
import { copySyntheticArchive } from '../../adapters/fs-run-store/evidence-archive.js';
import { scanAssetPath } from '../../adapters/fs-asset-source/index.js';

const sha=(c:string)=>'sha256:'+c.repeat(64);
const modulePath=fileURLToPath(new URL('../../../dist/interfaces/cli/web-scenario-formal-run.js',import.meta.url));
const {assembleScenarioRun,runSupervisedScenario}=await import(modulePath) as typeof ScenarioFormalModule;
const time='2026-12-10T00:00:00.000Z';
const approved={origin:{method:'manual',createdBy:{type:'human',id:'synthetic-author'},createdAt:time},
  review:{status:'approved',approval:{by:{type:'human',id:'synthetic-reviewer'},at:time,scope:'single'}}};
function setup(port:number){
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'scenario-store-engineering-')));
  const assets=join(dir,'assets'),runsDir=join(dir,'runs'),ledger=join(dir,'ledger'),file=join(dir,'plan.json'),scopeFile=join(dir,'scope.json');
  for(const p of [assets,runsDir,ledger])mkdirSync(p,{mode:0o700});
  const put=(where:string,value:unknown)=>writeFileSync(where,JSON.stringify(value,null,2)+'\n');
  const v={schemaVersion:1,version:1,...approved};
  put(join(assets,'req-engineering.json'),{...v,kind:'Requirement',id:'req-engineering',title:'合成工程申请',priority:'medium'});
  put(join(assets,'ac-engineering.json'),{...v,kind:'AcceptanceCriterion',id:'ac-engineering',title:'工程布局',requirement:{id:'req-engineering',version:1},
    statement:'安全工程测试只使用独立替身。',verification:'automated'});
  put(join(assets,'tc-engineering.json'),{...v,kind:'TestCase',id:'tc-engineering',title:'工程表单',priority:'medium',testType:'ui',
    automation:{status:'automated',entry:'trusted-generated-engineering.mjs'},covers:[{id:'ac-engineering',version:1}],steps:[{id:'open',action:'操作合成替身'}]});
  put(join(assets,'gate-engineering.json'),{...v,kind:'QualityGatePolicy',id:'gate-engineering',title:'工程门禁',
    rules:[{id:'no-failed',type:'status-limit',level:'blocking',params:{status:'Failed',max:0}}]});
  put(file,{scenarioVersion:1,steps:[{op:'navigate',path:'/engineering-form'},
    {op:'fill',role:'textbox',name:'Sample',value:'Synthetic'},
    {op:'submit',name:'Apply',method:'POST',path:'/engineering-submit'},
    {op:'expect-text',role:'heading',name:'Done',value:'Done'},{op:'expect-no-horizontal-overflow',toleranceCssPx:0}]});
  put(scopeFile,{scopeVersion:1,routes:[{method:'GET',path:'/engineering-list',redirect:null},
    {method:'GET',path:'/engineering-form',redirect:null},{method:'POST',path:'/engineering-submit',redirect:'/engineering-list'}]});
  const input:ScenarioRunInput={file,scopeFile,assets,runsDir,target:'http://127.0.0.1:'+port+'/engineering-list',
    viewports:['375x900','1280x900'],caseRef:'tc-engineering@1',gateRef:'gate-engineering@1',fixtureDigests:[sha('a'),sha('b'),sha('c'),sha('a')],
    limits:{maxRequests:8,maxPostRequests:2,maxRequestBytes:256,maxResponseBytes:8192,timeoutMs:18000,requestTimeoutMs:2500},
    posts:[{step:3,body:'sample=Synthetic'}]};
  return {dir,input,ledger};
}
function grant(input:ScenarioRunInput){
  const {binding}=assembleScenarioRun(input),now=Date.now();
  return Buffer.from(JSON.stringify({version:1,approvalId:'engineeringapproval12345',
    approvedAt:new Date(now-1000).toISOString(),expiresAt:new Date(now+120000).toISOString(),executionDigest:binding.executionDigest}));
}
it('缺独立授权、绑定漂移和轮次重复均不允许打开浏览器或监听器',async()=>{
  const {dir,input,ledger}=setup(43992);
  const openViewport=vi.fn(),launchBrowser=vi.fn();
  try{
    const receipt=grant(input);
    await expect(runSupervisedScenario(input,{acquire:()=>Promise.resolve(null),openViewport,launchBrowser})).rejects.toThrow();
    await expect(runSupervisedScenario({...input,posts:[{step:3,body:'sample=Other'}]},
      {acquire:()=>Promise.resolve({approvalBytes:receipt,round:1,ledgerDir:ledger}),openViewport,launchBrowser})).rejects.toThrow();
    expect(openViewport).not.toHaveBeenCalled();expect(launchBrowser).not.toHaveBeenCalled();
    expect(readdirSync(input.runsDir)).toEqual([]);expect(readdirSync(ledger)).toEqual([]);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

const engine=process.env.TESTOPS_SCENARIO_FORMAL_PROBE==='1'&&process.platform!=='win32'?it:it.skip;
const close=(server:Server)=>new Promise<void>((ok,bad)=>{server.close(e=>e?bad(e):ok());server.closeAllConnections();});
engine('独立真实环回工程对照：逐视口初始化、失败截图绑定、入库门禁和恢复',async()=>{
  const reserve=createServer(); reserve.listen(0,'127.0.0.1');await once(reserve,'listening');
  const addr=reserve.address();if(!addr||typeof addr==='string')throw Error('no-addr');
  const {port}=addr;await close(reserve);
  const {dir,input,ledger}=setup(port);
  try{
    const receipt=grant(input); const starts:string[]=[];
    const run=async (round:number,fault:boolean)=>{
      const authority:Parameters<typeof runSupervisedScenario>[1]={
        acquire:()=>Promise.resolve({approvalBytes:receipt,round,ledgerDir:ledger}),
        launchBrowser:async()=>({browser:await chromium.launch({headless:true}),engineVersion:'1.65.2'}),
        async openViewport({configuration,target,fixtureDigest}){
          const identity='engineering-'+String(round)+'-'+configuration;
          starts.push(identity);
          let submitted=false;
          const server=createServer((req,res)=>{
            const wrap=(s:string)=>'<!doctype html><html><head><style>html,body{margin:0}</style></head><body>'+s+'</body></html>';
            if(req.method==='GET'&&req.url==='/engineering-form'&&!submitted){
              res.writeHead(200,{'content-type':'text/html; charset=utf-8'});
              res.end(wrap('<form action="/engineering-submit" method="post"><label>Sample<input name="sample"></label><button>Apply</button></form>'));
            }else if(req.method==='POST'&&req.url==='/engineering-submit'&&!submitted){
              const chunks:Buffer[]=[];req.on('data',(b:Buffer)=>chunks.push(b));
              req.on('end',()=>{if(Buffer.concat(chunks).toString()!=='sample=Synthetic'){res.writeHead(400);res.end();return;}
                submitted=true;res.writeHead(303,{location:'/engineering-list'});res.end();});
            }else if(req.method==='GET'&&req.url==='/engineering-list'&&submitted){
              res.writeHead(200,{'content-type':'text/html; charset=utf-8'});
              res.end(wrap('<h1>Done</h1><section style="width:'+(fault?500:250)+'px">Synthetic example</section>'));
            }else{res.writeHead(409);res.end();}
          });
          server.listen(port,'127.0.0.1');await once(server,'listening');
          return {identity,close:()=>close(server),
            ownsListener:(origin,digest)=>{const a=server.address();return origin===new URL(target).origin&&digest===fixtureDigest&&
              server.listening&&!!a&&typeof a!=='string'&&a.address==='127.0.0.1'&&a.port===port;}};
        },
      };
      return {out:await runSupervisedScenario(input,authority),authority};
    };
    const fault=await run(2,true);
    const clean=await run(4,false);
    expect(fault.out.assessment).toMatchObject({valid:true,gate:{outcome:'blocked'},summary:{counts:{Failed:1,Passed:1}}});
    expect(clean.out.assessment).toMatchObject({valid:true,gate:{outcome:'passed'},summary:{counts:{Failed:0,Passed:2}}});
    expect(starts).toHaveLength(4);
    expect(new Set(starts).size).toBe(4);
    expect(readdirSync(ledger)).toHaveLength(2);
    const sources=readdirSync(join(fault.out.dir,'evidence')).map(f=>({f,e:JSON.parse(readFileSync(join(fault.out.dir,'evidence',f),'utf8')) as {type:string;step?:string;location:{path:string}}}));
    const shot=sources.find(s=>s.e.type==='screenshot');
    expect(sources).toHaveLength(3);
    expect(shot?.e.step).toBe('s5');
    expect(compareRegression(scanAssetPath(fault.out.dir),scanAssetPath(clean.out.dir),'tc-engineering','web-375x900')).toMatchObject({outcome:'observed-recovery'});
    // 由真实正式工程输出创建独立合成副本，归档后移开副本，不动原运行。
    const copy=join(dir,'formal-copy'),archive=join(dir,'formal-archive'),restored=join(dir,'formal-restored');
    cpSync(fault.out.dir,copy,{recursive:true});
    const protect=(path:string)=>{
      if(!lstatSync(path).isDirectory())return;
      chmodSync(path,0o700);
      for(const child of readdirSync(path))protect(join(path,child));
    };
    protect(copy);
    const closure=rehearseFormalClosure(copy);
    copySyntheticArchive('archive',copy,archive,closure.manifest,closure.fingerprint);
    renameSync(copy,join(dir,'detached-formal-copy'));
    copySyntheticArchive('restore',archive,restored,closure.manifest,closure.fingerprint);
    const recovered=join(restored,'data');
    expect(rehearseFormalClosure(recovered).fingerprint).toBe(closure.fingerprint);
    expect(assess(scanAssetPath(recovered))).toMatchObject({valid:true,gate:{outcome:'blocked'}});
    expect(readFileSync(join(recovered,'web-scenario-binding.txt'))).toEqual(readFileSync(join(fault.out.dir,'web-scenario-binding.txt')));
    const bad=join(dir,'copy');cpSync(fault.out.dir,bad,{recursive:true});

    // 对拷贝做故障注入，原失败事实和原 PNG 保持不变。
    writeFileSync(join(bad,shot!.e.location.path),'broken');
    expect(compareRegression(scanAssetPath(bad),scanAssetPath(clean.out.dir),'tc-engineering','web-375x900')).not.toMatchObject({outcome:'observed-recovery'});
    rmSync(join(bad,shot!.e.location.path));
    rmSync(join(bad,'evidence',shot!.f));
    expect(assess(scanAssetPath(bad))).toMatchObject({valid:true,summary:{counts:{Failed:1}},
      gate:{outcome:'blocked',checks:expect.arrayContaining([expect.objectContaining({id:'run:declarative-web-evidence',outcome:'fail'})]) as unknown}});
    await expect(runSupervisedScenario(input,clean.authority)).rejects.toThrow();
    expect(starts).toHaveLength(4);
  }finally{rmSync(dir,{recursive:true,force:true});}
},60000);
