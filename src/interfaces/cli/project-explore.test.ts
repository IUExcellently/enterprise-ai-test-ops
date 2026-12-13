import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { chromium } from 'playwright-core';
import { collectPageGraph, digestPageExploration } from '../../core/project-page-exploration/index.js';
import { syntheticPageObserver } from '../../adapters/playwright/project-page-exploration.js';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect,it } from 'vitest';
import { prepareChromeExplorationConfig } from '../../core/chrome-exploration/index.js';
import { readXlsx } from '../../adapters/spreadsheet-xlsx/index.js';

const bin=fileURLToPath(new URL('../../../bin/testops.js',import.meta.url));
const fixture=()=>realpathSync.native(mkdtempSync(join(tmpdir(),'testops-project-explorer-')));
const call=(root:string,args:string[])=>JSON.parse(execFileSync(process.execPath,[bin,'project-explore',...args,'--json'],
  {cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']})) as Record<string,unknown>;
const text=(x:unknown)=>typeof x==='string'?x:'';
const sha='sha256:'+'b'.repeat(64);
const write=(root:string,file:string,value:unknown)=>writeFileSync(join(root,file),JSON.stringify(value));
it('真实 CLI 探测本机组件但不开放浏览器直连或接受目标',()=>{
  const p=fixture();
  try{
    expect(call(p,['browser-capability'])).toMatchObject({kind:'browser-capability',authorization:'not-granted',executed:false,
      data:{directHttp:{status:'blocked'},browserStarted:false,networkRequests:0,executionAuthorized:false}});
    expect(()=>call(p,['browser-capability','http://127.0.0.1:9/'])).toThrow();
    expect(()=>call(p,['browser-capability','--save'])).toThrow();
    expect(readdirSync(p)).toEqual([]);
  }finally{rmSync(p,{recursive:true,force:true});}
},20000);
it('真实 CLI 按源码索引，不记录命令内容；落盘后跨进程增量并拒绝篡改',()=>{
  const p=fixture();
  try{
    mkdirSync(join(p,'src'));mkdirSync(join(p,'.testops'),{mode:0o700});
    write(p,'package.json',{name:'synthetic-service',version:'1.0.0',dependencies:{vue:'^3.4.0',vite:'5.0.0'},scripts:{dev:'HOSTILE-COMMAND-MARKER'}});
    writeFileSync(join(p,'src','router.ts'),"const routes = [{ path: '/market' }];\n");
    writeFileSync(join(p,'.env'),'SECRET_TEST_MARKER');
    symlinkSync(join(p,'.env'),join(p,'src','public.ts'));
    const one=call(p,['index',p,'--save']);
    expect(JSON.stringify(one)).toContain('Vue 3');
    expect(JSON.stringify(one)).toContain('/market');
    expect(JSON.stringify(one)).not.toMatch(/HOSTILE-COMMAND-MARKER|SECRET_TEST_MARKER|public\.ts|\.env/u);
    const id=text(one.artifactId);
    expect(call(p,['show',id])).toMatchObject({artifact:{kind:'index',id}});
    writeFileSync(join(p,'src','router.ts'),"const routes = [{ path: '/market' }, { path:'/saved' }];\n");
    expect(call(p,['delta',id])).toMatchObject({data:{changed:['src/router.ts']}});
    const f=join(p,'.testops','explorer',id.slice(7)+'.json');chmodSync(f,0o600);writeFileSync(f,'{}');
    expect(()=>call(p,['show',id])).toThrow();
  }finally{rmSync(p,{recursive:true,force:true});}
},20000);
it('域名和 API 地址的预览零请求；OpenAPI 只读显式的方法和路径',()=>{
  const p=fixture();
  try{
    const black=call(p,['blackbox-plan','https://functional-fixture.invalid/','--save']);
    expect(black).toMatchObject({kind:'page-plan',executed:false,authorization:'not-granted',data:{requests:0}});
    expect(()=>call(p,['blackbox-plan','https://name:secret@example.invalid/'])).toThrow();
    expect(call(p,['api-plan','https://functional-fixture.invalid/api'])).toMatchObject({kind:'api-plan',data:{operations:[]}});
    write(p,'spec.json',{openapi:'3.0.3',servers:[{url:'https://ignore.invalid/'}],paths:{'/catalog':{get:{},delete:{},trace:{}},'/%invalid':{get:{}}}});
    const a=call(p,['api-plan','https://functional-fixture.invalid/api','--openapi','spec.json']);
    expect(a).toMatchObject({executed:false,data:{omittedPaths:1,omittedOperations:1,operations:[{method:'GET',path:'/catalog',authorized:false},{method:'DELETE',path:'/catalog',authorized:false}]}});
    expect(JSON.stringify(a)).not.toContain('ignore.invalid');
  }finally{rmSync(p,{recursive:true,force:true});}
},20000);
it('已保存草案可在独立进程生成待签范围和 Excel；拒绝发送、路径跳出和覆盖',()=>{
  const p=fixture();
  try{
    const input={version:1,sourceId:'DOC-1',sources:[{id:'requirement-doc',kind:'requirement',locator:'docs/requirement.md:1',digest:sha}],
      features:[{id:'market',module:'目录',title:'浏览目录',sourceIds:['requirement-doc']}],
      claims:[{id:'claim-visible',featureId:'market',subject:'目录可见',statement:'选择前显示目录',sourceId:'requirement-doc'}],
      cases:[{id:'case-market',featureId:'market',title:'只查看示例目录',testType:'ui',category:'functional',priority:'high',
        steps:[{id:'open-market',action:'打开目录',claimId:'claim-visible'}]}]};
    write(p,'draft.json',input);
    const original=readFileSync(join(p,'draft.json'));
    const draft=call(p,['prepare','draft.json','--save']);
    expect(draft).toMatchObject({kind:'packet',executed:false,authorization:'not-granted',
      data:{defensive:{executionStatus:'not-run',checks:expect.arrayContaining([
        expect.objectContaining({surface:'browser-output',reviewStatus:'pending-human-review'}),
        expect.objectContaining({surface:'sql',applicability:'unknown'}),
      ]) as unknown}}});
    const id=text(draft.artifactId);
    const selection={includedCases:['case-market'],excludedCases:[],roles:['guest'],targets:['sandbox-web'],operations:['observe'],
      forbiddenOperations:['send'],stopConditions:['before-submit'],evidence:[],maxOperations:4,maxDurationMs:1500};
    write(p,'scope.json',selection);
    const scope=call(p,['scope',id,'scope.json','--save']);
    expect(scope).toMatchObject({kind:'scope',authorization:'not-granted',data:{stage:'D'}});
    const scopeId=text(scope.artifactId);
    const now=Date.now();
    write(p,'signer.json',{reviewerId:'reviewer',issuedAtMs:now-5000,expiresAtMs:now+120000,nonce:'c'.repeat(32)});
    const signing=call(p,['scope-signing',scopeId,'signer.json']).data as {message:Record<string,unknown>;signingBytesBase64:string};
    const {publicKey,privateKey}=generateKeyPairSync('ed25519');
    writeFileSync(join(p,'reviewer.pem'),publicKey.export({type:'spki',format:'pem'}));
    const signature=sign(null,Buffer.from(signing.signingBytesBase64,'base64'),privateKey).toString('base64url');
    write(p,'receipt.json',{...signing.message,signature});
    const verify=['--reviewer','reviewer','--public-key','reviewer.pem'];
    expect(call(p,['scope-check',scopeId,'receipt.json',...verify])).toMatchObject({executed:false,
      authorization:'not-granted',productionTrustEstablished:false,data:{scopeReview:'verified',expectationConfirmation:'not-granted'}});
    const plan={packetDigest:id,scopeDigest:signing.message.scopeDigest,planDigest:sha,scriptDigest:sha,
      caseIds:['case-market'],roles:['guest'],targets:['sandbox-web'],operations:['observe'],
      evidence:[],stopConditions:['before-submit'],maxOperations:2,maxDurationMs:500};
    write(p,'handoff.json',plan);
    const args=['scope-handoff',scopeId,'receipt.json',...verify,'--plan','handoff.json'];
    expect(call(p,args)).toMatchObject({executed:false,productionTrustEstablished:false,actualPlanOrScriptBytesVerified:false,
      data:{admission:'review-required',executionAuthorization:'not-granted',evidenceAuthorization:'not-granted'}});
    const actualPlan=Buffer.from('{"version":1,"purpose":"inert fixture"}\n');
    const actualScript=Buffer.from('仅测试摘要的脚本文本\n');
    const digest=(b:Uint8Array)=>'sha256:'+createHash('sha256').update(b).digest('hex');
    writeFileSync(join(p,'actual-plan.json'),actualPlan);
    writeFileSync(join(p,'actual-script.txt'),actualScript);
    const declared={...plan,planDigest:digest(actualPlan),scriptDigest:digest(actualScript)};
    write(p,'handoff.json',declared);
    const checkFiles=['scope-check-files',scopeId,'receipt.json',...verify,'--plan','handoff.json',
      '--plan-file','actual-plan.json','--script-file','actual-script.txt'];
    expect(call(p,checkFiles)).toMatchObject({executed:false,actualPlanOrScriptBytesVerified:true,data:{
      fileReview:'matched-declared-digests',independentStageEApproval:'not-granted',executionAuthorization:'not-granted'}});
    writeFileSync(join(p,'actual-script.txt'),Buffer.concat([actualScript,Buffer.from('x')]));
    expect(()=>call(p,checkFiles)).toThrow();
    write(p,'handoff.json',{...plan,maxOperations:5});
    expect(()=>call(p,args)).toThrow();
    write(p,'receipt.json',{...signing.message,scopeDigest:sha,signature});
    expect(()=>call(p,['scope-check',scopeId,'receipt.json',...verify])).toThrow();
    write(p,'scope.json',{...selection,operations:['send']});
    expect(()=>call(p,['scope',id,'scope.json'])).toThrow();
    expect(()=>call(p,['export',id,'--out','../result.xlsx','--format','xlsx'])).toThrow();
    const exp=call(p,['export',id,'--out','draft-cases.xlsx','--format','xlsx']);
    const content=readXlsx(readFileSync(join(p,text(exp.path))),true);
    expect(content[0]?.rows.flatMap(r=>r.values)).toContain('case-market');
    const outline=call(p,['export',id,'--out','draft-outline.json','--format','outline']);
    const stdout=execFileSync(process.execPath,[bin,'draft',text(outline.path),'--out',join(p,'validated-draft'),'--json'],
      {cwd:p,encoding:'utf8',stdio:['ignore','pipe','pipe']});
    expect(stdout).toContain('"cases":1');
    const valid=execFileSync(process.execPath,[bin,'validate',join(p,'validated-draft'),'--json'],
      {cwd:p,encoding:'utf8',stdio:['ignore','pipe','pipe']});
    expect(JSON.parse(valid) as unknown).toMatchObject({ok:true});
    expect(readFileSync(join(p,'validated-draft','test-cases','tc-case-market.json'),'utf8')).toContain('"status": "draft"');
    const trace=execFileSync(process.execPath,[bin,'trace',join(p,'validated-draft'),'--json'],
      {cwd:p,encoding:'utf8',stdio:['ignore','pipe','pipe']});
    expect(trace).toContain('tc-case-market');
    expect(()=>call(p,['export',id,'--out','draft-cases.xlsx','--format','xlsx'])).toThrow();
    expect(readFileSync(join(p,'draft.json'))).toEqual(original);
    expect(readdirSync(join(p,'.testops','explorer')).some(f=>f.startsWith('.stage'))).toBe(false);
  }finally{rmSync(p,{recursive:true,force:true});}
},20000);

it.skipIf(process.env.TESTOPS_PROJECT_PAGE_PROBE!=='1')('独立黑盒从 URL 到页面图、用例和范围：保留未知预期，未触发提交',async()=>{
  const p=fixture(),visits:string[]=[];
  const server=createServer((req,res)=>{
    visits.push(req.method+' '+req.url);
    res.setHeader('Content-Type','text/html');
    res.end(req.url==='/'?'<a href="/catalog">目录</a><a hidden href="/admin">未纳入</a>':
      '<h1 data-testid="catalog-title">测试目录</h1><form action="/send" method="post"><button>发送</button></form>');
  });
  try{
    server.listen(0,'127.0.0.1');await once(server,'listening');
    const address=server.address();if(!address||typeof address==='string')throw Error('夹具地址不可用');
    const origin='http://127.0.0.1:'+address.port;
    const preview=call(p,['blackbox-plan',origin+'/','--save']);
    expect(preview).toMatchObject({kind:'page-plan',authorization:'not-granted'});
    expect(visits).toEqual([]);
    const plan={version:1 as const,entry:origin+'/',readOnlyPaths:['/','/catalog','/admin'],testIds:['catalog-title'],
      maxPages:3,maxDepth:2,maxRequests:3,timeoutMs:12000};
    const expected=digestPageExploration(plan);
    const browser=await chromium.launch({channel:'chrome',headless:true});
    try{
      const graph=await collectPageGraph(plan,(scope,path)=>Promise.resolve(scope===expected&&plan.readOnlyPaths.includes(path)),
        syntheticPageObserver(browser,origin,()=>server.listening));
      expect(visits).toEqual(['GET /','GET /catalog']);
      expect(graph.unvisitedAllowed).toContain('/admin');
      write(p,'page-plan.json',plan);write(p,'map.json',graph);
      const map=call(p,['page-import','page-plan.json','map.json','--save']);
      expect(map).toMatchObject({kind:'page-graph',executed:false,data:{observationTrust:'not-attested',formal:false}});
      const basis=text(map.artifactId);
      // 模拟宿主的结构化输出，未调用实际模型；当前页面发现不是正式业务预期。
      write(p,'draft.json',{version:1,sourceId:'DOC-2',sources:[{id:'page-observation',kind:'observation',locator:'page-map:catalog',digest:basis}],
        features:[{id:'catalog',module:'目录',title:'观察到的目录页',sourceIds:['page-observation']}],
        claims:[{id:'heading-present',featureId:'catalog',subject:'标题规则',statement:'当前页显示测试目录；业务规则未获确认',sourceId:'page-observation'}],
        cases:[{id:'case-observed',featureId:'catalog',title:'目录特征对照',testType:'ui',category:'characterization',priority:'medium',
          steps:[{id:'observe-title',action:'观察标题',claimId:'heading-present'}]}]});
      const draft=call(p,['prepare','draft.json','--basis',basis,'--save']);
      expect(draft).toMatchObject({kind:'packet',data:{summary:{needsConfirmation:1,executed:0,verified:0},
        sourceChecks:[{id:'page-observation',state:'page-graph-linked-unattested'}]}});
      write(p,'scope.json',{includedCases:['case-observed'],excludedCases:[],roles:['guest'],targets:['local'],
        operations:['observe'],forbiddenOperations:['send'],stopConditions:['before-send'],evidence:[],maxOperations:2,maxDurationMs:5000});
      expect(call(p,['scope',text(draft.artifactId),'scope.json','--save'])).toMatchObject({authorization:'not-granted',data:{stage:'D'}});
      expect(visits).toEqual(['GET /','GET /catalog']);
    }finally{await browser.close();}
  }finally{
    server.closeAllConnections();
    if(server.listening)await new Promise<void>(ok=>server.close(()=>ok()));
    rmSync(p,{recursive:true,force:true});
  }
},30000);

it('离线任务分流、同路由状态图和跨进程恢复均不产生授权',()=>{
  const p=fixture();
  try{
    expect(call(p,['route','帮我分析这个域名并生成测试用例','--inputs','url'])).toMatchObject({
      executed:false,authorization:'not-granted',data:{matched:true,mode:'blackbox',networkRequests:0},
    });
    expect(call(p,['route','帮我总结这个网站的内容','--inputs','url'])).toMatchObject({data:{matched:false,mode:null}});
    expect(()=>call(p,['route','测试站点','--inputs','invalid'])).toThrow();
    const base={routeId:'market',roleId:'guest',viewportId:'pc',regions:['main'],controls:['details']};
    write(p,'observations.json',{version:1,targetId:'synthetic-catalog',maxStates:4,maxSteps:3,
      observations:[{...base,facets:['overview']},{...base,facets:['dialog-open']}],actions:['open-detail']});
    const preview=call(p,['state-import','observations.json']);
    expect(preview).toMatchObject({kind:'state-graph',data:{observationTrust:'not-attested',formal:false}});
    expect(preview).not.toHaveProperty('artifactId');
    const saved=call(p,['state-import','observations.json','--save']);
    const id=text(saved.artifactId);
    expect(call(p,['state-resume',id])).toMatchObject({kind:'state-resume',executed:false,
      authorization:'not-granted',authorizationInherited:false,observationTrust:'not-attested',formal:false});
    expect(call(p,['show',id])).toMatchObject({artifact:{id,kind:'state-graph'}});
    const graph=saved.data as {checkpoint:{currentStateId:string}};
    const draft={version:1,sourceId:'DOC-3',sources:[{id:'seen-dialog',kind:'observation',locator:'state:'+graph.checkpoint.currentStateId,digest:id}],
      features:[{id:'market',module:'目录',title:'目录详情',sourceIds:['seen-dialog']}],
      claims:[{id:'dialog-seen',featureId:'market',subject:'详情状态',statement:'当前可见详情弹窗，规则待确认',sourceId:'seen-dialog'}],
      cases:[{id:'view-details',featureId:'market',title:'目录详情特征',testType:'ui',category:'characterization',priority:'medium',
        steps:[{id:'read-details',action:'打开详情',claimId:'dialog-seen'}]}]};
    const moduleMap={version:1,features:[{moduleId:'catalog',featureId:'details',anchors:[
      {stateId:graph.checkpoint.currentStateId,controlId:'details'}]}]};
    write(p,'business-map.json',moduleMap);
    const map=call(p,['business-map',id,'business-map.json','--save']);
    expect(map).toMatchObject({kind:'business-map',executed:false,data:{observedStates:2,mappedStates:1,passed:0,
      features:[{expectation:'unknown'}]}});
    expect(call(p,['show',text(map.artifactId)])).toMatchObject({artifact:{kind:'business-map'}});
    const reviewDraft=call(p,['observation-drafts',id,'business-map.json','--save']);
    expect(reviewDraft).toMatchObject({kind:'observation-drafts',executed:false,authorization:'not-granted',data:{
      executed:0,passed:0,readyForFormalExecution:false,cases:[{status:'pending-review',execution:'not-run',expectation:{status:'unknown'}}]}});
    expect(call(p,['show',text(reviewDraft.artifactId)])).toMatchObject({artifact:{kind:'observation-drafts'}});
    write(p,'draft.json',draft);
    expect(call(p,['prepare','draft.json','--basis',id])).toMatchObject({data:{
      summary:{needsConfirmation:1,approved:0,executed:0,verified:0},sourceChecks:[{id:'seen-dialog',state:'state-graph-linked-unattested'}]}});
    write(p,'draft.json',{...draft,sources:[{...draft.sources[0],locator:'state:'+sha}]});
    expect(()=>call(p,['prepare','draft.json','--basis',id])).toThrow();
    write(p,'next.json',{action:'return-overview',observation:{...base,facets:['overview']}});
    const next=call(p,['state-append',id,'next.json','--save']);
    expect(text(next.artifactId)).not.toBe(id);
    expect(call(p,['show',text(next.artifactId)])).toMatchObject({artifact:{data:{previousArtifactId:id}}});

    writeFileSync(join(p,'.testops','explorer',id.slice(7)+'.json'),'{}');
    expect(()=>call(p,['state-resume',id])).toThrow();
  }finally{rmSync(p,{recursive:true,force:true});}
},20000);

it.skipIf(process.env.TESTOPS_PROJECT_PAGE_PROBE!=='1')('真实合成动态浏览器状态可跨进程导入，不转换成正式测试结果',async()=>{
  const p=fixture();
  try{
    const {observeDynamicFixture}=await import('../../adapters/playwright/project-dynamic-observer.js');
    const preview=call(p,['blackbox-plan','synthetic-market.invalid']);
    expect(preview).toMatchObject({data:{requests:0}});
    const actual=await observeDynamicFixture({fixture:'market-memory-v1',allowed:['menu'],maxActions:1,
      maxRequests:2,timeoutMs:12000,width:390,height:844},()=> 'menu',()=>true);
    expect(actual.observations[0]?.viewport).toMatchObject({width:390,height:844});
    expect(actual.graph?.checkpoint.states).toHaveLength(2);
    write(p,'normalized.json',actual.graph);
    const saved=call(p,['state-import','normalized.json','--save']);
    expect(saved).toMatchObject({executed:false,data:{formal:false,observationTrust:'not-attested',digest:actual.graph?.digest}});
    expect(call(p,['state-resume',text(saved.artifactId)])).toMatchObject({authorizationInherited:false,formal:false,executed:false});
  }finally{rmSync(p,{recursive:true,force:true});}
},30000);

it('离线 Chrome MCP 预审不启动服务；中介契约以外的工具拒绝',()=>{
  const p=fixture();
  try{
    const bytes=Buffer.from('inert package bytes for CLI tests');
    const pin={version:'1.2.3',integrity:'sha512-'+createHash('sha512').update(bytes).digest('base64')};
    write(p,'pin.json',pin);
    write(p,'proposal.json',prepareChromeExplorationConfig(pin));
    writeFileSync(join(p,'archive.bin'),bytes);
    const inventory={version:1,exposure:'mediated',tools:['observe_structure','inspect_control','propose_navigation']};
    write(p,'surface.json',inventory);
    const args=['chrome-bridge-preflight','pin.json','surface.json','--mcp-proposal','proposal.json','--archive','archive.bin'];
    expect(call(p,args)).toMatchObject({authorization:'not-granted',executed:false,data:{
      status:'pending-runtime-verification',connected:false,started:false,executable:false}});
    write(p,'surface.json',{...inventory,exposure:'direct'});
    expect(()=>call(p,args)).toThrow();
    write(p,'surface.json',{...inventory,tools:[...inventory.tools,'evaluate_script']});
    expect(()=>call(p,args)).toThrow();
  }finally{rmSync(p,{recursive:true,force:true});}
},20000);

it.skipIf(process.env.TESTOPS_PROJECT_PAGE_PROBE!=='1')('通用 Chrome 观察可以作为业务地图的精确锚点，但不是正式测试',async()=>{
  const p=fixture();
  try{
    const {exploreMemoryBrowser}=await import('../../adapters/playwright/functional-browser.js');
    const result=await exploreMemoryBrowser({targetId:'checkout',entryUrl:'https://checkout.test/portal',labels:['Region'],
      resources:[{path:'/portal',kind:'document',body:'<!doctype html><main><form><label>Region<select><option>Central</option></select></label></form></main>'}]},
      {maxActions:2,maxRequests:3,timeoutMs:15000,width:1280,height:900},()=>true,()=>null);
    expect(result).toMatchObject({mode:'trusted-memory-only',formal:false,stop:'complete'});
    const control=result.frames[0]?.structure.controls.find(c=>c.role==='combobox');
    expect(control).toBeDefined();
    write(p,'graph.json',result.graph);
    const graph=call(p,['state-import','graph.json','--save']);
    const artifactId=text(graph.artifactId);
    const state=result.graph?.checkpoint.states[0]?.stateId;
    write(p,'map.json',{version:1,features:[{moduleId:'checkout',featureId:'region-picker',
      anchors:[{stateId:state,controlId:control?.id}]}]});
    expect(call(p,['business-map',artifactId,'map.json'])).toMatchObject({authorization:'not-granted',executed:false,data:{passed:0,
      observedStates:1,mappedStates:1,features:[{featureId:'region-picker',expectation:'unknown',
        anchors:[{stateId:state,controlId:control?.id,sourceDigest:artifactId}]}]}});
    expect(call(p,['observation-drafts',artifactId,'map.json'])).toMatchObject({executed:false,data:{passed:0,cases:[
      {featureId:'region-picker',source:{stateId:state,controlId:control?.id,sourceDigest:artifactId},
        expectation:{status:'unknown'},execution:'not-run',status:'pending-review'}]}});

  }finally{rmSync(p,{recursive:true,force:true});}
},30000);

it('真实 CLI 目标配置只离线生成摘要，不把来源声明当授权',()=>{
  const p=fixture();
  try{
    write(p,'target.json',{version:1,entry:'https://ui-preview.example.test/support',
      assetOrigins:['https://static.example.test'],apiOrigins:[],maxRequests:6,maxResponseBytes:16384});
    expect(call(p,['target-preview','target.json'])).toMatchObject({executed:false,authorization:'not-granted',
      data:{origin:'https://ui-preview.example.test',status:'blocked-no-transport',networkRequests:0,executionAuthorized:false}});
    write(p,'target.json',{version:1,entry:'https://login:secret@preview.example.test/',
      assetOrigins:[],apiOrigins:[],maxRequests:6,maxResponseBytes:16384});
    expect(()=>call(p,['target-preview','target.json'])).toThrow();
  }finally{rmSync(p,{recursive:true,force:true});}
},20000);

it('真实 CLI 针对动作及前后状态生成待审草案，不宣布执行通过',()=>{
  const p=fixture();
  try{
    const base={routeId:'local-home',roleId:'reader',viewportId:'pc',regions:['main'],controls:['c-1']};
    write(p,'facts.json',{version:1,targetId:'synthetic-demo',maxStates:3,maxSteps:2,
      observations:[{...base,facets:['collapsed']},{...base,facets:['expanded'],controls:['c-1','c-2']}],actions:['expand-disclosure-c-1']});
    const state=call(p,['state-import','facts.json','--save']);
    const id=text(state.artifactId);
    const data=state.data as {checkpoint:{states:{stateId:string}[]}};
    const stateId=data.checkpoint.states[0]?.stateId;
    write(p,'group.json',{version:1,features:[{moduleId:'root-menu',featureId:'expand-menu',anchors:[{stateId,controlId:'c-1'}]}]});
    const draft=call(p,['interaction-drafts',id,'group.json','--save']);
    expect(draft).toMatchObject({kind:'interaction-drafts',executed:false,authorization:'not-granted',
      data:{features:[{candidates:[{source:{action:'expand-disclosure',controlId:'c-1'},expected:'unknown',admission:'review-required'}]}]}});
    expect(call(p,['show',text(draft.artifactId)])).toMatchObject({artifact:{kind:'interaction-drafts'}});
  }finally{rmSync(p,{recursive:true,force:true});}
},20000);

it('合成表单入口拒绝未明确选择合成模式或传入真实目标',()=>{
  const p=fixture();
  try{
    expect(()=>call(p,['form-lab','delivery-method'])).toThrow();
    expect(()=>call(p,['form-lab','https://example.invalid/','--synthetic-only'])).toThrow();
  }finally{rmSync(p,{recursive:true,force:true});}
},20000);
it.skipIf(process.env.TESTOPS_PROJECT_PAGE_PROBE!=='1')('实际 Chrome 合成选择观测可接入已有待审流程',()=>{
  const p=fixture();
  try{
    const capture=call(p,['form-lab','training-format','--synthetic-only','--save']);
    expect(capture).toMatchObject({kind:'form-lab',executed:false,authorization:'not-granted',data:{stop:'complete',passed:0}});
    const data=capture.data as {graph:{checkpoint:{states:{stateId:string}[]}}};
    const graphId=text(capture.artifactId);
    expect(call(p,['show',graphId])).toMatchObject({artifact:{kind:'state-graph',data:{observationTrust:'synthetic-engineering-only'}}});
    write(p,'group.json',{version:1,features:[{moduleId:'training',featureId:'delivery-option',
      anchors:data.graph.checkpoint.states.map(state=>({stateId:state.stateId,controlId:'choice'}))}]});
    const design=call(p,['interaction-drafts',graphId,'group.json','--save']);
    expect(design).toMatchObject({kind:'interaction-drafts',executed:false,data:{mappedEdges:3,executed:0,passed:0,
      formScenario:'selection-observation-review-only'}});
    const observedCases=design.data as {features:{candidates:{source:{change:{addedControls:string[]}}}[]}[]};
    const first=observedCases.features[0]?.candidates.find(c=>c.source.change.addedControls.includes('first'));
    expect(first).toMatchObject({expected:'unknown',admission:'review-required',source:{action:'choose-option'}});
    expect(first?.source.change).toHaveProperty('addedFacets',['missing-first','option-one']);
  }finally{rmSync(p,{recursive:true,force:true});}
},30000);

it('独立预期命令跨进程核对图锚点与签名；不能借回执授权测试',()=>{
  const p=fixture();
  try{
    const base={routeId:'home',roleId:'reader',viewportId:'pc',regions:['main'],controls:['c-1']};
    write(p,'facts.json',{version:1,targetId:'synthetic-demo',maxStates:3,maxSteps:2,
      observations:[{...base,facets:['collapsed']},{...base,facets:['expanded'],controls:['c-1','c-2']}],
      actions:['expand-disclosure-c-1']});
    const graph=call(p,['state-import','facts.json','--save']);
    const digest=text(graph.artifactId);
    const {checkpoint}=graph.data as {checkpoint:{states:{stateId:string}[]}};
    const inference='展开后显示下一层目录';
    const material={grouping:{version:1,features:[{moduleId:'menu',featureId:'expand',
      anchors:[{stateId:checkpoint.states[0]?.stateId,controlId:'c-1'}]}]},
      input:{expectationId:'expect-menu',projectId:'synthetic',caseId:'case-menu',moduleId:'menu',featureId:'expand',edgeIndex:0,inference}};
    write(p,'material.json',material);
    const asset=call(p,['expectation-prepare',digest,'material.json','--save']);
    expect(asset).toMatchObject({kind:'business-expectation',data:{initialStatus:'pending',originalInference:inference,
      originalObservation:{sourceDigest:digest,controlId:'c-1'}}});
    const id=text(asset.artifactId);
    const now=Date.now();
    const decision={action:'modify',text:'只显示可访问的下一层目录',sourceRef:'review-note'};
    write(p,'signer.json',{history:[],decision,reviewerId:'reviewer',issuedAtMs:now-1000,
      expiresAtMs:now+120000,nonce:'c'.repeat(32)});
    const signing=call(p,['expectation-signing',id,'signer.json']).data as {message:Record<string,unknown>;signingBytesBase64:string};
    const {publicKey,privateKey}=generateKeyPairSync('ed25519');
    writeFileSync(join(p,'reviewer.pem'),publicKey.export({type:'spki',format:'pem'}));
    const signature=sign(null,Buffer.from(signing.signingBytesBase64,'base64'),privateKey).toString('base64url');
    const receipt={...signing.message,signature};
    write(p,'history.json',[{decision,receipt}]);
    const args=['expectation-check',id,'history.json','--reviewer','reviewer','--public-key','reviewer.pem'];
    expect(call(p,args)).toMatchObject({authorization:'not-granted',executed:false,productionTrustEstablished:false,data:{
      revision:1,status:'modified-confirmed',confirmedBusinessExpectation:true,historyVerification:'verified',
      expectationText:decision.text,asset:{originalInference:inference},executionAuthorization:'not-granted',
      scopeAuthorization:'not-granted',evidenceAuthorization:'not-granted',planAdmission:'not-granted',passed:0}});
    const head=text((call(p,args).data as Record<string,unknown>).headDigest);
    expect(call(p,[...args,'--head',head])).toMatchObject({data:{headDigest:head,revision:1}});
    write(p,'history.json',[]);
    expect(()=>call(p,[...args,'--head',head])).toThrow();
    write(p,'history.json',[{decision:{...decision,text:'篡改'},receipt}]);
    expect(()=>call(p,args)).toThrow();
    write(p,'material.json',{...material,input:{...material.input,edgeIndex:9}});
    expect(()=>call(p,['expectation-prepare',digest,'material.json'])).toThrow();
  }finally{rmSync(p,{recursive:true,force:true});}
},20000);

it('目标待审材料明确无网络、范围签署和运行授权',()=>{
  const p=fixture();
  try{
    const review={version:1,target:{version:1,entry:'https://fixture.example.test/',assetOrigins:[],apiOrigins:[],
      maxRequests:3,maxResponseBytes:2048},projectId:'catalog',sessionId:'session-1',roleId:'guest',
      validFrom:'2026-12-11T10:00:00.000Z',validUntil:'2026-12-11T10:03:00.000Z',maxTotalBytes:8192,maxDurationMs:20000};
    write(p,'review.json',review);
    expect(call(p,['target-review','review.json'])).toMatchObject({authorization:'not-granted',executed:false,
      data:{proposedAction:'observe-only',reviewStatus:'unsigned-proposal',status:'blocked-no-transport',
        executionAuthorized:false,networkRequests:0}});
    write(p,'review.json',{...review,allowExecution:true});
    expect(()=>call(p,['target-review','review.json'])).toThrow();
  }finally{rmSync(p,{recursive:true,force:true});}
},20000);

it('动态事件工程入口拒绝未明示合成、其他目标与写入参数',()=>{
  const p=fixture();
  try{
    expect(()=>call(p,['dynamic-lab','workshop'])).toThrow();
    expect(()=>call(p,['dynamic-lab','https://example.invalid/','--synthetic-only'])).toThrow();
    expect(()=>call(p,['dynamic-lab','dispatch','--synthetic-only','--save'])).toThrow();
  }finally{rmSync(p,{recursive:true,force:true});}
},20000);
it.skipIf(process.platform!=='darwin'||process.env.TESTOPS_PROJECT_PAGE_PROBE!=='1')(
  '实际 CLI 运行无 IP 网络的动态合成夹具，结果不计正式测试',()=>{
    const p=fixture();
    try{
      const result=call(p,['dynamic-lab','workshop','--synthetic-only']);
      expect(result).toMatchObject({kind:'dynamic-lab',authorization:'not-granted',executed:false,
        data:{stop:'complete',formalPassed:0}});
    }finally{rmSync(p,{recursive:true,force:true});}
  },30000);

it('已验签预期只投影到原定草案和步骤，不改变另一断言或授予执行',()=>{
  const p=fixture();
  try{
    const home={routeId:'home',roleId:'reader',viewportId:'pc',regions:['main'],controls:['c-1'],facets:['collapsed']};
    write(p,'facts.json',{version:1,targetId:'synthetic-demo',maxStates:3,maxSteps:2,
      observations:[home,{...home,controls:['c-1','c-2'],facets:['expanded']}],actions:['expand-disclosure-c-1']});
    const source=call(p,['state-import','facts.json','--save']);
    const graphId=text(source.artifactId);
    const {checkpoint}=source.data as {checkpoint:{states:{stateId:string}[]}};
    const stateId=checkpoint.states[0]?.stateId;
    const inference='展开后展示下一层';
    const draftInput={version:1,sourceId:'DOC-2',sources:[{id:'visible-origin',kind:'observation',locator:'state:'+stateId,digest:graphId},
      {id:'wrong-origin',kind:'observation',locator:'state:'+checkpoint.states[1]?.stateId,digest:graphId}],
      features:[{id:'menu',module:'navigation',title:'目录',sourceIds:['visible-origin','wrong-origin']}],
      claims:[{id:'show-items',featureId:'menu',subject:'下层目录',statement:inference,sourceId:'visible-origin'},
        {id:'check-title',featureId:'menu',subject:'标题',statement:'标题可读',sourceId:'wrong-origin'}],
      cases:[{id:'case-menu',featureId:'menu',title:'展开目录',testType:'ui',category:'functional',priority:'high',
        roleIds:['reader'],viewportIds:['pc'],steps:[{id:'expand',action:'展开目录',claimId:'show-items'},{id:'title',action:'读取标题',claimId:'check-title'}]}]};
    write(p,'draft.json',draftInput);
    const packet=call(p,['prepare','draft.json','--basis',graphId,'--save']);
    const packetId=text(packet.artifactId);
    const before=call(p,['show',packetId]);
    const material={grouping:{version:1,features:[{moduleId:'navigation',featureId:'menu',anchors:[{stateId,controlId:'c-1'}]}]},
      input:{expectationId:'menu-expect',projectId:'synthetic',caseId:'case-menu',moduleId:'navigation',featureId:'menu',edgeIndex:0,inference}};
    write(p,'material.json',material);
    const prep=['expectation-prepare',graphId,'material.json','--save'];
    expect(()=>call(p,[...prep,'--packet',packetId,'--step','title'])).toThrow();
    expect(()=>call(p,[...prep,'--packet',packetId,'--step','missing'])).toThrow();
    expect(()=>call(p,[...prep,'--packet',packetId])).toThrow();
    const pin=call(p,[...prep,'--packet',packetId,'--step','expand']);
    expect(pin).toMatchObject({data:{caseStepBinding:{packetId,caseAssetId:'tc-case-menu',caseVersion:1,stepId:'expand',stepAction:'展开目录'}}});
    const assetId=text(pin.artifactId);
    const now=Date.now(),reviewerId='reviewer',decision={action:'modify',text:'展开后只展示可访问目录',sourceRef:'review-note'};
    write(p,'signer.json',{history:[],decision,reviewerId,issuedAtMs:now-1000,expiresAtMs:now+120000,nonce:'c'.repeat(32)});
    const signed=call(p,['expectation-signing',assetId,'signer.json']).data as {message:Record<string,unknown>;signingBytesBase64:string;reviewText:string};
    expect(signed.reviewText).toContain('展开目录');
    const {publicKey,privateKey}=generateKeyPairSync('ed25519');
    writeFileSync(join(p,'key.pem'),publicKey.export({type:'spki',format:'pem'}));
    const args=['--reviewer',reviewerId,'--public-key','key.pem'];
    const signature=sign(null,Buffer.from(signed.signingBytesBase64,'base64'),privateKey).toString('base64url');
    write(p,'history.json',[{decision,receipt:{...signed.message,signature}}]);
    const head=text((call(p,['expectation-check',assetId,'history.json',...args]).data as Record<string,unknown>).headDigest);
    const bind=['expectation-bind',assetId,'history.json','--packet',packetId,...args];
    expect(()=>call(p,bind)).toThrow();
    expect(()=>call(p,[...bind,'--head',sha])).toThrow();
    const projection=call(p,[...bind,'--head',head,'--save']);
    expect(projection).toMatchObject({kind:'assertion-draft-view',authorization:'not-granted',executed:false,data:{
      headDigest:head,reviewStatus:'draft-only',caseDraft:{id:'tc-case-menu',version:2,review:{status:'draft'},automation:{status:'none'},
        steps:[{id:'expand',expected:decision.text},{id:'title',expected:'待人工确认：标题可读'}]},scopeAuthorization:'not-granted',
      executionAuthorization:'not-granted',planAdmission:'not-granted',evidenceAuthorization:'not-granted',passed:0}});
    expect(call(p,['show',text(projection.artifactId)])).toMatchObject({artifact:{kind:'assertion-draft-view'},assertionReview:'stored-not-reverified'});
    expect(call(p,['show',packetId])).toEqual(before);
    write(p,'draft.json',{...draftInput,cases:draftInput.cases.map(c=>({...c,title:'另一版用例'}))});
    const otherId=text(call(p,['prepare','draft.json','--basis',graphId,'--save']).artifactId);
    expect(()=>call(p,['expectation-bind',assetId,'history.json','--packet',otherId,...args,'--head',head])).toThrow();
    write(p,'history.json',[{decision:{...decision,text:'不同规则'},receipt:{...signed.message,signature}}]);
    expect(()=>call(p,[...bind,'--head',head])).toThrow();
  }finally{rmSync(p,{recursive:true,force:true});}
},30000);

it('只读观察签署材料可离线跨进程复验，不启用网络、执行或采证',()=>{
  const p=fixture();
  try{
    const time=Date.now(), reviewerId='observation-reviewer', policy={maxPages:2,maxStates:4,maxOperations:8};
    const input={version:1,target:{version:1,entry:'https://observation.example.test/entry',assetOrigins:[],apiOrigins:[],
      maxRequests:3,maxResponseBytes:2048},projectId:'catalog',sessionId:'session-1',roleId:'guest',
      validFrom:new Date(time-10000).toISOString(),validUntil:new Date(time+120000).toISOString(),
      maxTotalBytes:8192,maxDurationMs:20000};
    write(p,'review.json',input);
    write(p,'signer.json',{policy,reviewerId,issuedAtMs:time-1000,expiresAtMs:time+90000,nonce:'a'.repeat(32)});
    const material=call(p,['target-observation-signing','review.json','signer.json']).data as {message:Record<string,unknown>;signingBytesBase64:string};
    const {publicKey,privateKey}=generateKeyPairSync('ed25519');
    writeFileSync(join(p,'reviewer.pem'),publicKey.export({type:'spki',format:'pem'}));
    const signature=sign(null,Buffer.from(material.signingBytesBase64,'base64'),privateKey).toString('base64url');
    const receipt={...material.message,signature};
    write(p,'receipt.json',{policy,receipt});
    const args=['target-observation-check','review.json','receipt.json','--reviewer',reviewerId,'--public-key','reviewer.pem'];
    expect(call(p,args)).toMatchObject({executed:false,authorization:'not-granted',data:{status:'blocked-no-transport',
      reviewStatus:'verified-observation-scope',executionAuthorized:false,evidenceAuthorized:false,networkRequests:0,grantConsumed:false}});
    write(p,'receipt.json',{policy:{...policy,maxPages:3},receipt});
    expect(()=>call(p,args)).toThrow();
  }finally{rmSync(p,{recursive:true,force:true});}
},20000);

it('状态图、双步骤独立签署、草稿合并、D 回执及计划原字节离线贯通；不运行',()=>{
  const p=fixture();
  try{
    const common={routeId:'menu',roleId:'reader',viewportId:'pc',regions:['main'],controls:['c-1','c-2']};
    write(p,'observations.json',{version:1,targetId:'synthetic-demo',maxStates:4,maxSteps:4,
      observations:[{...common,facets:['initial']},{...common,facets:['first']},{...common,facets:['second']}],
      actions:['expand-disclosure-c-1','expand-disclosure-c-2']});
    const graph=call(p,['state-import','observations.json','--save']);
    const graphId=text(graph.artifactId),{checkpoint}=graph.data as {checkpoint:{states:{stateId:string}[]}};
    const a=checkpoint.states[0]?.stateId,b=checkpoint.states[1]?.stateId;
    const inference=['显示导航详情','显示设置详情'];
    write(p,'draft.json',{version:1,sourceId:'DOC-21',sources:[
      {id:'first-state',kind:'observation',locator:'state:'+a,digest:graphId},
      {id:'second-state',kind:'observation',locator:'state:'+b,digest:graphId}],
      features:[{id:'menu',module:'navigation',title:'目录',sourceIds:['first-state','second-state']}],
      claims:[{id:'first-claim',featureId:'menu',subject:'导航',statement:inference[0],sourceId:'first-state'},
        {id:'second-claim',featureId:'menu',subject:'设置',statement:inference[1],sourceId:'second-state'}],
      cases:[{id:'case-menu',featureId:'menu',title:'展开两级详情',testType:'ui',category:'functional',priority:'high',
        roleIds:['reader'],viewportIds:['pc'],steps:[{id:'first',action:'展开导航',claimId:'first-claim'},
          {id:'second',action:'展开设置',claimId:'second-claim'}]}]});
    const packetId=text(call(p,['prepare','draft.json','--basis',graphId,'--save']).artifactId);
    const {publicKey,privateKey}=generateKeyPairSync('ed25519');
    const scopeKey=generateKeyPairSync('ed25519');
    writeFileSync(join(p,'reviewer.pem'),publicKey.export({type:'spki',format:'pem'}));
    writeFileSync(join(p,'scope.pem'),scopeKey.publicKey.export({type:'spki',format:'pem'}));
    const time=Date.now(), reviewerId='expected-reviewer';
    const manifest=['first','second'].map((step,i)=>{
      write(p,'material.json',{grouping:{version:1,features:[{moduleId:'navigation',featureId:'menu',
        anchors:[{stateId:a,controlId:'c-1'},{stateId:b,controlId:'c-2'}]}]},
        input:{expectationId:'expected-'+step,projectId:'synthetic',caseId:'case-menu',moduleId:'navigation',featureId:'menu',
          edgeIndex:i,inference:inference[i]}});
      const pre=call(p,['expectation-prepare',graphId,'material.json','--packet',packetId,'--step',step,'--save']);
      const expectationArtifactId=text(pre.artifactId),decision={action:'confirm',text:inference[i],sourceRef:'human-review'};
      write(p,'expect-signer.json',{history:[],decision,reviewerId,issuedAtMs:time-1000,expiresAtMs:time+180000,nonce:String(i+1).repeat(32)});
      const signed=call(p,['expectation-signing',expectationArtifactId,'expect-signer.json']).data as {message:Record<string,unknown>;signingBytesBase64:string};
      const signature=sign(null,Buffer.from(signed.signingBytesBase64,'base64'),privateKey).toString('base64url');
      const history=[{decision,receipt:{...signed.message,signature}}];
      write(p,'history.json',history);
      const {headDigest}=call(p,['expectation-check',expectationArtifactId,'history.json','--reviewer',reviewerId,
        '--public-key','reviewer.pem']).data as {headDigest:string};
      return {expectationArtifactId,head:headDigest,history};
    });
    const mergeFile=(items:unknown[])=>{
      write(p,'merge.json',{version:1,items});
      return 'sha256:'+createHash('sha256').update(readFileSync(join(p,'merge.json'))).digest('hex');
    };
    const manifestDigest=mergeFile(manifest);
    const mergeArgs=['expectation-merge',packetId,'merge.json','--reviewer',reviewerId,'--public-key','reviewer.pem'];
    const merged=call(p,[...mergeArgs,'--expectations-digest',manifestDigest,'--save']);
    expect(merged).toMatchObject({kind:'merged-assertion-draft',authorization:'not-granted',executed:false,
      data:{missingStepIds:[],caseDraft:{review:{status:'draft'},version:2,steps:[{id:'first',expected:inference[0]},{id:'second',expected:inference[1]}]}}});
    const {mergeDigest}=merged.data as {mergeDigest:string};
    const reorderedDigest=mergeFile([manifest[1],manifest[0],manifest[0]]);
    expect(()=>call(p,[...mergeArgs,'--expectations-digest',manifestDigest])).toThrow();
    expect(call(p,[...mergeArgs,'--expectations-digest',reorderedDigest])).toMatchObject({data:{mergeDigest}});
    const stopConditions=['uncertain-state'];
    write(p,'scope.json',{includedCases:['case-menu'],excludedCases:[],roles:['reader'],targets:['synthetic-demo'],operations:['assert'],
      forbiddenOperations:['send'],stopConditions,evidence:[],maxOperations:4,maxDurationMs:5000});
    const scopeId=text(call(p,['scope',packetId,'scope.json','--save']).artifactId);
    write(p,'scope-signer.json',{reviewerId:'scope-reviewer',issuedAtMs:time-1000,expiresAtMs:time+180000,nonce:'c'.repeat(32)});
    const signedScope=call(p,['scope-signing',scopeId,'scope-signer.json']).data as {message:Record<string,unknown>;signingBytesBase64:string};
    write(p,'scope-receipt.json',{...signedScope.message,
      signature:sign(null,Buffer.from(signedScope.signingBytesBase64,'base64'),scopeKey.privateKey).toString('base64url')});
    const plan={version:1,packetId,mergeDigest,caseId:'case-menu',caseVersion:2,roleId:'reader',targetId:'synthetic-demo',
      viewportId:'pc',maxDurationMs:1500,maxOperations:2,evidence:[],stopConditions,
      assertions:['first','second'].map(stepId=>({stepId,kind:'visible',locator:{by:'test-id',value:stepId},expected:true}))};
    const args=['stage-e-preflight',scopeId,'scope-receipt.json','--reviewer','scope-reviewer','--public-key','scope.pem',
      '--expectations','merge.json','--expectations-digest',reorderedDigest,'--expectation-reviewer',reviewerId,'--expectation-key','reviewer.pem','--plan-file','plan.json'];
    const planDigest=(v:unknown)=>'sha256:'+createHash('sha256').update(JSON.stringify(v)).digest('hex');
    write(p,'plan.json',plan);
    expect(call(p,[...args,'--plan-digest',planDigest(plan)])).toMatchObject({kind:'stage-e-preflight',authorization:'not-granted',
      executed:false,productionTrustEstablished:false,data:{executionAuthorized:false}});
    const changed={...plan,viewportId:'mobile'};
    write(p,'plan.json',changed);
    expect(()=>call(p,[...args,'--plan-digest',planDigest(plan)])).toThrow();
    expect(()=>call(p,[...args,'--plan-digest',planDigest(changed)])).toThrow();
    write(p,'plan.json',plan);
    const planV2={...plan,version:2,maxOperations:3,assertions:[
      {id:'first-visible',stepId:'first',kind:'visible',label:'导航详情',expected:true},
      {id:'first-required',stepId:'first',kind:'required',label:'导航详情',expected:true},
      {id:'second-visible',stepId:'second',kind:'visible',label:'设置详情',expected:true}]};
    write(p,'plan.json',planV2);
    expect(call(p,[...args,'--plan-digest',planDigest(planV2)])).toMatchObject({data:{planVersion:2,
      assertionCount:3,executionAuthorized:false}});
    const mapping={version:1,steps:['first','second'].map(stepId=>({stepId,expectationId:'expected-'+stepId,
      uncovered:[],assertions:planV2.assertions.filter(a=>a.stepId===stepId).map(a=>({id:a.id,kind:a.kind,
        label:a.label,expected:a.expected,rationale:a.kind==='required'?'核对必填约束':'核对详情可见'}))}))};
    const semanticReviewer='semantic-reviewer',semanticKey=generateKeyPairSync('ed25519');
    writeFileSync(join(p,'semantic.pem'),semanticKey.publicKey.export({type:'spki',format:'pem'}));
    write(p,'sem-material.json',{mapping,reviewerId:semanticReviewer,issuedAtMs:time-1000,expiresAtMs:time+120000,nonce:'d'.repeat(32)});
    const shared=['--expectations','merge.json','--expectations-digest',reorderedDigest,'--expectation-reviewer',reviewerId,
      '--expectation-key','reviewer.pem','--plan-file','plan.json'];
    const semantic=call(p,['assertion-semantics-signing',packetId,'sem-material.json',...shared]).data as
      {message:Record<string,unknown>;signingBytesBase64:string};
    const receipt={...semantic.message,signature:sign(null,Buffer.from(semantic.signingBytesBase64,'base64'),
      semanticKey.privateKey).toString('base64url')};
    write(p,'sem-receipt.json',{mapping,receipt});
    const semArgs=['assertion-semantics-check',packetId,'sem-receipt.json',...shared,
      '--reviewer',semanticReviewer,'--public-key','semantic.pem'];
    expect(call(p,semArgs)).toMatchObject({executed:false,authorization:'not-granted',productionTrustEstablished:false});
    const eKey=generateKeyPairSync('ed25519'),eReviewer='stage-e-reviewer';
    writeFileSync(join(p,'stage-e.pem'),eKey.publicKey.export({type:'spki',format:'pem'}));
    const eWindow={executorDigest:sha,issuedAtMs:time-1000,expiresAtMs:time+90000,nonce:'e'.repeat(32)};
    write(p,'e-review.json',eWindow);
    const eOptions=[...args.slice(1),'--plan-digest',planDigest(planV2),'--semantics','sem-receipt.json',
      '--semantic-reviewer',semanticReviewer,'--semantic-key','semantic.pem','--e-review','e-review.json',
      '--e-reviewer',eReviewer,'--e-key','stage-e.pem'];
    const eMaterial=call(p,['stage-e-signing',...eOptions]).data as {signingBytesBase64:string};
    write(p,'e-review.json',{...eWindow,signature:sign(null,Buffer.from(eMaterial.signingBytesBase64,'base64'),
      eKey.privateKey).toString('base64url')});
    expect(call(p,['stage-e-check',...eOptions])).toMatchObject({executed:false,authorization:'not-granted',executorBytesVerified:false,
      data:{purpose:'project-stage-e-review-only-v1',executionAuthorized:false,evidenceAuthorized:false,productionTrustEstablished:false}});
    expect(()=>call(p,['stage-e-check',...eOptions.map(x=>x==='stage-e.pem'?'semantic.pem':x)])).toThrow();
    write(p,'plan.json',{...planV2,assertions:planV2.assertions.filter(a=>a.id!=='first-required')});
    expect(()=>call(p,semArgs)).toThrow();
    write(p,'plan.json',plan);
    const incompleteDigest=mergeFile([manifest[0]]);
    expect(()=>call(p,[...args.map(arg=>arg===reorderedDigest?incompleteDigest:arg),'--plan-digest',planDigest(plan)])).toThrow();
  }finally{rmSync(p,{recursive:true,force:true});}
},60000);

it('合成回环入口拒绝任意访问参数，不设置结果保存模式',()=>{
  const p=fixture();
  try{
    expect(()=>call(p,['loopback-lab'])).toThrow();
    expect(()=>call(p,['loopback-lab','https://example.test/','--synthetic-only'])).toThrow();
    expect(()=>call(p,['loopback-lab','--synthetic-only','--public-key','unapproved.pem'])).toThrow();
  }finally{rmSync(p,{recursive:true,force:true});}
},20000);
it.skipIf(process.platform!=='darwin'||process.env.TESTOPS_PROJECT_PAGE_PROBE!=='1')(
  '固定合成 HTTP 在适配器真正发生，Chrome 仍不联网',()=>{
    const p=fixture();
    try{
      const sample=call(p,['loopback-lab','--synthetic-only','--save']);
      expect(sample).toMatchObject({kind:'loopback-lab',authorization:'not-granted',
        executed:false,data:{httpRequests:1,browserNetworkRequests:0,closed:true,formalPassed:0,executionAuthorized:false}});
      const data=sample.data as {graph:{checkpoint:{states:{stateId:string}[]}}};
      write(p,'group.json',{version:1,features:[{moduleId:'dispatch',featureId:'field-visibility',
        anchors:[{stateId:data.graph.checkpoint.states[0]?.stateId,controlId:'dispatch-method'}]}]});
      expect(call(p,['interaction-drafts',text(sample.artifactId),'group.json'])).toMatchObject({data:{
        mappedEdges:1,passed:0,features:[{candidates:[{expected:'unknown',source:{action:'choose-option',
          change:{addedControls:['delivery-place'],addedFacets:['field-required','field-visible']}}}]}]}});
    }finally{rmSync(p,{recursive:true,force:true});}
  },30000);
