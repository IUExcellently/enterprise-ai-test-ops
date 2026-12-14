import {createHash,generateKeyPairSync,randomBytes,sign} from 'node:crypto';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createServer} from 'node:http';

import {chromium} from 'playwright-core';
import {expect,it} from 'vitest';
import {runEfficientWeb,type EfficientWebBridge} from '../src/adapters/browser-worker/efficient-web.js';
import {dispatchArgs,dispatchWrapper} from '../src/adapters/playwright/reviewed-dispatch-executor.js';
import {compileEfficientWeb,verifyEfficientWebSources} from '../src/core/generation/efficient-web.js';
import {runCli} from '../src/interfaces/cli/main.js';
import {prepareEfficientWebAdmissionV2,verifyEfficientWebAdmissionV2} from '../src/core/generation/efficient-web-admission.js';
import {reserveEfficientWebAttempt,readEfficientWebAttempt,settleEfficientWebAttempt} from '../src/adapters/fs-run-store/efficient-web-attempt.js';

const pilot = new URL('../examples/independent-efficiency-pilot/',import.meta.url);
// 文件与地址均为工程测试固定条目，运行计划无法提供其替代值。
const pages = [
  ['/', 'index.html', 'text/html', 'document'],
  ['/style.css', 'style.css', 'text/css', 'stylesheet'],
  ['/app.mjs', 'app.mjs', 'text/javascript', 'script'],
  ['/routing.mjs', 'routing.mjs', 'text/javascript', 'script'],
  ['/form.mjs', 'form.mjs', 'text/javascript', 'script'],
] as const;
const origin='https://testops-booking.invalid';
const digest=(data:Uint8Array)=>'sha256:'+createHash('sha256').update(data).digest('hex');
async function withCapacity<T>(available:2|4,use:(pull:()=>Promise<string>)=>Promise<T>){
  let requests=0;
  const server=createServer((req,res)=>{
    if(req.url!=='/api/capacity'||req.method!=='GET'||++requests!==1){
      res.writeHead(404,{'connection':'close'}).end();
      return;
    }
    res.writeHead(200,{'content-type':'application/json','connection':'close'})
      .end(JSON.stringify({available}));
  });
  try{
    await new Promise<void>((resolve,reject)=>{
      server.once('error',reject);
      server.listen(0,'127.0.0.1',resolve);
    });
    const address=server.address();
    if(!address||typeof address==='string'||address.address!=='127.0.0.1')throw Error('合成回环服务未就绪');
    const result=await use(async()=>{
      const response=await fetch('http://127.0.0.1:'+address.port+'/api/capacity',
        {redirect:'error',signal:AbortSignal.timeout(1800)});
      if(response.status!==200||response.headers.get('content-type')!=='application/json')throw Error('合成响应不匹配');
      const data=await response.text();
      if(data!==JSON.stringify({available}))throw Error('合成返回不匹配');
      return data;
    });
    expect(requests).toBe(1);
    return result;
  }finally{
    if(server.listening)await new Promise<void>((resolve,reject)=>server.close(err=>{if(err)reject(err);else resolve();}));
  }
}

async function cli(...argv:string[]){
  let stdout='',stderr='';
  const code=await runCli(['efficient-test',...argv],{name:'testops',version:'engineering'},{
    stdout:s=>{stdout+=s;},stderr:s=>{stderr+=s;},
  });
  if(code!==0)throw Error('工程 CLI 未通过：'+stderr);
  return JSON.parse(stdout) as unknown;
}

it.runIf(process.env.TESTOPS_EFFICIENT_WEB_PROJECT==='1'&&process.platform==='darwin')(
  '独立预约项目：索引、独立原文、脚本编译、浏览器批量执行及复用对照',async()=>{
    const path=await mkdtemp('/private/tmp/testops-efficient-booking-');
    try{
      const project=decodeURIComponent(pilot.pathname);
      const prdFile=decodeURIComponent(new URL('requirements.md',pilot).pathname);
      const uedFile=decodeURIComponent(new URL('ued.md',pilot).pathname);
      const prdBytes=await readFile(prdFile);
      const uedBytes=await readFile(uedFile);
      const sourceFiles=['public/app.mjs','public/form.mjs','public/routing.mjs'];
      const [manifest,snapshot,planFile,wrapper]=['manifest.json','snapshot.json','plan.json','chrome'].map(s=>join(path,s)) as [string,string,string,string];
      await writeFile(manifest,JSON.stringify({version:1,files:sourceFiles}));
      let mark=performance.now();
      const first=await cli('source-manifest',manifest,'--project',project);
      const coldIndexMs=performance.now()-mark;
      const indexed=first as {snapshot:{files:{path:string;sha256:string}[]};graph:unknown};
      expect(first).toMatchObject({canExecute:false,cache:{indexed:3,reused:0}});
      expect(indexed.graph).toBeDefined();
      await writeFile(snapshot,JSON.stringify(first));
      mark=performance.now();
      const second=await cli('source-manifest',manifest,'--project',project,'--prior',snapshot);
      const reusedIndexMs=performance.now()-mark;
      expect(second).toMatchObject({cache:{indexed:0,reused:3},impact:{changed:[],maySkipRegression:false}});
      // 原样冻结 Astra 生成的候选；本地审查来源、编号、动作范围及故障判定。
      await writeFile(planFile,await readFile(new URL('astra-plan.json',pilot)));
      mark=performance.now();
      const planned=await cli('compile-web',planFile,'--prd',prdFile,'--ued',uedFile) as
        ReturnType<typeof compileEfficientWeb> & {sourceByteCheck:unknown};
      const compileMs=performance.now()-mark;
      const verified=verifyEfficientWebSources(planned.plan,[{source:'PRD',bytes:prdBytes},{source:'UED',bytes:uedBytes}]);
      expect(planned.planDigest).toBe(verified.planDigest);
      expect(planned.sourceByteCheck).toEqual(verified);
      const scope=join(path,'scope.json');
      await writeFile(scope,JSON.stringify({scopeVersion:1,routes:[{method:'GET',path:'/booking',redirect:null}]}));
      expect(await cli('handoff-web',planFile,'--scope',scope,'--target','http://127.0.0.1:8192/booking','--viewport','1280x720'))
        .toMatchObject({outcome:'blocked',executionAuthorized:false,apiAuthorized:false,uiAuthorized:false,securityAuthorized:false});
      const fixedScopePath=decodeURIComponent(new URL('astra-scope-v2.json',pilot).pathname);
      const fixedScopeBytes=await readFile(fixedScopePath);
      const fixedReview=await cli('review-web-v2',planFile,'--scope',fixedScopePath,
        '--prd',prdFile,'--ued',uedFile);
      expect(fixedReview).toMatchObject({outcome:'review-only',planDigest:planned.planDigest,
        scriptDigest:planned.scriptDigest,executionAuthorized:false,formalReady:false});
      expect((fixedReview as {steps:unknown[]}).steps).toHaveLength(26);
      const catalogPath=decodeURIComponent(new URL('capacity-api-catalog.json',pilot).pathname);
      const catalogDigest=digest(await readFile(catalogPath));
      const apiHandoff=await cli('bind-web-api',planFile,'--catalog',catalogPath,'--catalog-digest',catalogDigest,
        '--prd',prdFile,'--ued',uedFile);
      expect(apiHandoff).toMatchObject({executionAuthorized:false});
      // 缓存所接收的摘要只是调用方的声明；正式使用仍需独立可信的绑定。
      const graphDigest=digest(Buffer.from(JSON.stringify(indexed.graph)));
      const bindings=join(path,'bindings.json'),priorAssets=join(path,'asset-snapshot.json');
      await writeFile(bindings,JSON.stringify({version:1,projectDigest:digest(Buffer.from(project)),
        graphDigest,runtimeDigest:digest(Buffer.from('booking-engineering-observation-contract')),
        adapterDigest:digest(Buffer.from('engineering-web-v3')),policyDigest:digest(Buffer.from('deny-native-network-v1')),
        browser:'chromium',browserVersion:'158.0.8127.37',viewport:{width:1280,height:720,dpr:1},plans:[planned.plan]}));
      await writeFile(priorAssets,JSON.stringify(await cli('reuse-web',bindings)));
      expect(await cli('reuse-web',bindings,'--prior',priorAssets)).toMatchObject({executionAuthorized:false,maySkipRegression:false,
        impact:{reuseCandidates:['tc-astra-booking-preview']}});
      expect(planned.assertions).toHaveLength(17);
      expect([...new Set(planned.assertions.map(a=>a.ref))].sort())
        .toEqual(['AC-01','AC-02','AC-03','UI-01','UI-02']);
      expect(planned.plan.steps).toHaveLength(26);
      expect(planned.plan.sourceFiles).toEqual(indexed.snapshot.files.map(f=>({path:f.path,digest:'sha256:'+f.sha256})));
      expect(planned).toMatchObject({executionAuthorized:false,evidenceAuthorized:false,formalReady:false});
      expect(digest(Buffer.from(planned.script))).toBe(planned.scriptDigest);
      type Execute=(input:{
        runEfficientWeb:typeof runEfficientWeb;
        page:Parameters<typeof runEfficientWeb>[0];
        pinnedDigest:string;
        signal:AbortSignal;
        verifyBoundary:Parameters<typeof runEfficientWeb>[4];
        bridge:EfficientWebBridge;
      })=>ReturnType<typeof runEfficientWeb>;
      const {default:execute}=await import('data:text/javascript;base64,'+Buffer.from(planned.script).toString('base64')) as { default:Execute };
      const bytes=await Promise.all(pages.map(p=>readFile(new URL('public/'+p[1],pilot))));
      const actualFiles=pages.flatMap((row,i)=>row[3]==='script'?[{path:'public/'+row[1],digest:digest(bytes[i]!)}]:[])
        .sort((a,b)=>a.path.localeCompare(b.path));
      expect(planned.plan.sourceFiles).toEqual(actualFiles);
      for(const assertion of planned.assertions){
        const doc=assertion.source==='PRD'?prdBytes:uedBytes;
        expect(doc.toString('utf8').split('\n').some(line=>line.startsWith('- '+assertion.ref+' '))).toBe(true);
      }
      const fixtureDigest=digest(Buffer.from(JSON.stringify(pages.map((p,i)=>[p[0],p[3],digest(bytes[i]!)]))));
      const executorDigest=digest(await readFile(new URL('../src/adapters/browser-worker/efficient-web.ts',import.meta.url)));
      const reviewer=generateKeyPairSync('ed25519'),authorizer=generateKeyPairSync('ed25519');
      const pins={reviewer:{author:'engineering-reviewer',key:reviewer.publicKey},
        authorizer:{author:'engineering-authorizer',key:authorizer.publicKey}};
      const materials=[{source:'PRD',bytes:prdBytes},{source:'UED',bytes:uedBytes}] as const;
      const ledger=join(path,'attempts');
      await mkdir(ledger,{mode:0o700});
      await writeFile(wrapper,dispatchWrapper,{mode:0o700,flag:'wx'});
      const browser=await chromium.launch({executablePath:wrapper,args:[...dispatchArgs],
        env:{HOME:path,TMPDIR:path,PATH:'/usr/bin:/bin'},timeout:8000});
      try{
        const rounds:{variant:string;ms:number;status:string;observed:number}[]=[];
        for(const variant of ['normal','fault','recovery'] as const)await withCapacity(variant==='fault'?2:4,async pull=>{
          const now=Date.now();
          const binding={projectId:'booking-engineering',runId:'run-'+variant,
            fixtureDigest:digest(Buffer.from(fixtureDigest+':'+String(variant==='fault'?2:4))),executorDigest,isolationDigest:digest(Buffer.from(dispatchWrapper)),
            evidencePolicyDigest:digest(Buffer.from('engineering-deny-all-evidence')),
            nonce:randomBytes(32).toString('hex'),notBeforeMs:now-1000,expiresMs:now+60000,
            timeoutMs:13000,maxRequests:6};
          // 两个临时工程私钥只为测试断言活着，绝不写盘或充作用户的正式审核。
          const unsigned=prepareEfficientWebAdmissionV2(planned.plan,fixedScopeBytes,materials,binding,pins);
          const signatures={reviewer:sign(null,unsigned.reviewerMessage,reviewer.privateKey),
            authorizer:sign(null,unsigned.authorizerMessage,authorizer.privateKey)};
          const verified=verifyEfficientWebAdmissionV2(planned.plan,fixedScopeBytes,materials,binding,pins,signatures,Date.now());
          const packetPath=join(path,'packet-'+variant+'.json'),trustPath=join(path,'trust-'+variant+'.json');
          const publicPin=(pin:typeof pins.reviewer)=>{
            const bytes=pin.key.export({type:'spki',format:'der'});
            return {author:pin.author,publicSpki:bytes.toString('base64'),keyDigest:digest(bytes)};
          };
          await writeFile(packetPath,JSON.stringify({binding,reviewer:signatures.reviewer.toString('base64'),
            authorizer:signatures.authorizer.toString('base64')}),{mode:0o600});
          await writeFile(trustPath,JSON.stringify({reviewer:publicPin(pins.reviewer),authorizer:publicPin(pins.authorizer)}),{mode:0o600});
          expect(await cli('verify-web-admission',planFile,'--scope',fixedScopePath,'--packet',packetPath,
            '--trust',trustPath,'--prd',prdFile,'--ued',uedFile)).toEqual({...verified,trustSource:'caller-supplied-public-pins'});
          const workflowPath=join(path,'workflow-'+variant+'.json');
          const workflowPrior=join(path,'checkpoint-'+variant+'.json');
          const workflow={version:1,projectDigest:digest(Buffer.from(binding.projectId)),policyDigest:binding.evidencePolicyDigest,
            runtimeDigest:binding.isolationDigest,reviewerDigest:digest(pins.reviewer.key.export({type:'spki',format:'der'})),
            sourceDigest:binding.fixtureDigest,oracleDigest:digest(Buffer.concat([prdBytes,uedBytes])),
            planDigest:planned.planDigest,scriptDigest:planned.scriptDigest,reviewDigest:verified.reviewDigest,
            admissionDigest:null as string|null,hostDigest:null,dispatch:'not-submitted',reportDigest:null};
          await writeFile(workflowPath,JSON.stringify(workflow));
          const stage=await cli('workflow',workflowPath);
          expect(stage).toMatchObject({nextAction:'request-independent-admission',dispatchAllowed:false,replayAllowed:false});
          await writeFile(workflowPrior,JSON.stringify(stage));
          workflow.admissionDigest=verified.packageKey;
          await writeFile(workflowPath,JSON.stringify(workflow));
          expect(await cli('workflow',workflowPath,'--prior',workflowPrior)).toMatchObject({
            nextAction:'check-protected-host',state:'blocked',executionAuthorized:false,dispatchAllowed:false,replayAllowed:false,
          });
          expect(verified).toMatchObject({executionAllowed:false,executionAuthorized:false,consumed:false});
          const attempt={attemptDigest:verified.replayKey,admissionDigest:verified.packageKey,executorDigest};
          reserveEfficientWebAttempt(ledger,attempt);
          expect(()=>reserveEfficientWebAttempt(ledger,attempt)).toThrow();
          const ctx=await browser.newContext({offline:true,serviceWorkers:'block',acceptDownloads:false,
            viewport:{width:1280,height:720},deviceScaleFactor:1});
          try{
            const page=await ctx.newPage(),frame=page.mainFrame();
            const seen=new Set<string>();
            let violations=0,status:number|undefined;
            page.on('response',response=>{
              if(response.url()===origin+'/api/capacity'&&response.request().method()==='GET')status=response.status();
            });
            await ctx.routeWebSocket('**/*',socket=>{violations++;return socket.close();});
            await ctx.route('**/*',async route=>{
              const req=route.request(),url=req.url();
              const i=pages.findIndex(p=>origin+p[0]===url&&p[3]===req.resourceType());
              const api=url===origin+'/api/capacity'&&req.resourceType()==='fetch'&&page.url()===origin+'/booking';
              if((i<0&&!api)||seen.has(url)||req.method()!=='GET'||req.postData()!==null||
                req.redirectedFrom()||req.frame()!==frame){
                violations++;
                await route.abort();
                return;
              }
              seen.add(url);
              const headers={'cache-control':'no-store','x-content-type-options':'nosniff',
                'content-security-policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; form-action 'none'; frame-src 'none'; base-uri 'none'"};
              if(api)await route.fulfill({status:200,contentType:'application/json',headers,
                body:await pull()});
              else await route.fulfill({status:200,contentType:pages[i]![2],headers,body:bytes[i]!});
            });
            await page.goto(origin+'/',{timeout:3500});
            let expectedPath='/';
            function verifyBoundary(active:typeof page){
              if(active!==page||violations||ctx.pages().length!==1||page.frames().length!==1||
                page.url()!==origin+expectedPath)throw Error('独立样例越出边界');
            }
            const timeStart=performance.now();
            const result=await execute({runEfficientWeb,page,pinnedDigest:planned.planDigest,
              signal:AbortSignal.timeout(13000),verifyBoundary,bridge:{
                async navigate(route,signal){
                  signal.throwIfAborted();
                  if(route!=='/booking'||page.url()!==origin+'/')throw Error('未登记路由');
                  await page.getByRole('link',{name:'进入预约',exact:true}).click({timeout:1800});
                  if(page.url()!==origin+route)throw Error('路由未到达');
                  expectedPath=route;
                },
                async responseStatus(route,signal){
                  signal.throwIfAborted();
                  if(route!=='/api/capacity')throw Error('未登记的观测');
                  if(status===undefined){
                    const response=await page.waitForResponse(r=>r.url()===origin+route&&r.request().method()==='GET',{timeout:1500});
                    if(!seen.has(origin+route))throw Error('未观察到本轮请求');
                    return response.status();
                  }
                  return status;
                },
              }});
            const elapsedMs=performance.now()-timeStart;
            const mustFail=variant==='fault';
            expect(result).toMatchObject({status:mustFail?'Failed':'Passed',completed:mustFail?22:26,
              remaining:mustFail?4:0,modelCalls:0,nativeRun:null,evidenceCount:0});
            expect(result.observed.filter(Boolean)).toHaveLength(mustFail?13:17);
            expect(page.url()).toBe(origin+'/booking');
            expect(seen.size).toBe(6);
            expect(violations).toBe(0);
            const projectionFile=join(path,'outcome-'+variant+'.json');
            await writeFile(projectionFile,JSON.stringify({plan:planned.plan,outcome:result,
              binding:{planDigest:planned.planDigest,admissionDigest:verified.packageKey,executorDigest}}));
            const projected=await cli('report-web-preview',projectionFile) as {
              observationDigest:string;counts:{passed:number;failed:number;blocked:number}
            };
            expect(projected).toMatchObject({counts:{passed:mustFail?13:17,failed:mustFail?1:0,blocked:mustFail?3:0},
              formalReady:false,evidenceEligible:false,nativeRun:null});
            settleEfficientWebAttempt(ledger,attempt,{kind:'observed',observationDigest:projected.observationDigest});
            expect(readEfficientWebAttempt(ledger,attempt)).toMatchObject({state:'observed',mayRetry:false});
            rounds.push({variant,ms:elapsedMs,status:result.status,observed:result.observed.length});
          }finally{await ctx.close();}
        });
        console.log(JSON.stringify({kind:'engineering-only',browser:browser.version(),deniedRequests:0,nodeLoopbackGets:3,
          samePlanDigest:planned.planDigest,indexed:3,reused:3,criteria:5,assertions:17,
          indexAndCompileMs:{coldIndexMs,reusedIndexMs,compileMs},engineModelCalls:0,draftSource:'previous-astra-plan',hostModelCalls:null,hostTokens:null,rounds}));
      }finally{await browser.close();}
    }finally{await rm(path,{recursive:true,force:true});}
  },55000);

it.runIf(process.env.TESTOPS_EFFICIENT_WEB_PROJECT==='1'&&process.platform==='darwin')(
  '提前产生的同路径响应不能冒充之后的点击响应',async()=>{
    const dir=await mkdtemp('/private/tmp/testops-stale-response-');
    const host='https://testops-early-read.invalid';
    const wrapper=join(dir,'chrome');
    try{
      await writeFile(wrapper,dispatchWrapper,{mode:0o700,flag:'wx'});
      const browser=await chromium.launch({executablePath:wrapper,args:[...dispatchArgs],
        env:{HOME:dir,TMPDIR:dir,PATH:'/usr/bin:/bin'},timeout:8000});
      try{
        const ctx=await browser.newContext({offline:true,serviceWorkers:'block'});
        const page=await ctx.newPage(),frame=page.mainFrame();
        let hits=0,unexpected=0,passiveCallbacks=0;
        await ctx.route('**/*',async route=>{
          const r=route.request();
          if(r.frame()!==frame||r.method()!=='GET'||r.redirectedFrom()||r.postData()!==null){
            unexpected++;await route.abort();return;
          }
          const headers={'content-security-policy':"default-src 'none'; script-src 'self'; connect-src 'self'; form-action 'none'"};
          if(r.url()===host+'/'&&r.resourceType()==='document')
            await route.fulfill({status:200,contentType:'text/html; charset=utf-8',headers,body:'<!doctype html><meta charset="utf-8"><button id="prefetch">首页加载</button><button data-testid="read">读取</button><script src="/fixed.js"></script>'});
          else if(r.url()===host+'/fixed.js'&&r.resourceType()==='script')
            await route.fulfill({status:200,contentType:'text/javascript',headers,
              body:"document.querySelector('#prefetch').onclick=()=>{ void fetch('/api/capacity'); }"});
          else if(r.url()===host+'/api/capacity'&&r.resourceType()==='fetch'&&++hits===1)
            await route.fulfill({status:200,contentType:'application/json',headers,body:'{"available":4}'});
          else{unexpected++;await route.abort();}
        });
        await page.goto(host+'/',{timeout:3000});
        const target={by:'testid',name:'read'};
        const input={version:1,caseId:'tc-stale-response',steps:[
          {op:'navigate',path:'/booking'},
          {op:'click',target},
          {op:'expect-response',path:'/api/capacity',expected:200,source:'PRD',ref:'AC-03',digest:'sha256:'+'a'.repeat(64)},
        ]};
        const {planDigest}=compileEfficientWeb(input);
        const outcome=await runEfficientWeb(page,input,planDigest,AbortSignal.timeout(9000),()=>{
          if(unexpected||page.url()!==host+'/')throw Error('固定夹具边界错误');
        },{
          async navigate(){
            await Promise.all([page.waitForResponse(host+'/api/capacity',{timeout:1600}),
              page.getByRole('button',{name:'首页加载',exact:true}).click({timeout:1500})]);
          },
          responseStatus(){passiveCallbacks++;return Promise.resolve(200);},
        });
        expect(outcome).toMatchObject({status:'Unknown',completed:0,observed:[],evidenceCount:0});
        expect({hits,unexpected,passiveCallbacks}).toEqual({hits:1,unexpected:0,passiveCallbacks:0});
      }finally{await browser.close();}
    }finally{await rm(dir,{recursive:true,force:true});}
  },15000);
