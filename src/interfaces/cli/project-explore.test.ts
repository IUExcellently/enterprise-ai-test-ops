import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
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
import { readXlsx } from '../../adapters/spreadsheet-xlsx/index.js';

const bin=fileURLToPath(new URL('../../../bin/testops.js',import.meta.url));
const fixture=()=>realpathSync.native(mkdtempSync(join(tmpdir(),'testops-project-explorer-')));
const call=(root:string,args:string[])=>JSON.parse(execFileSync(process.execPath,[bin,'project-explore',...args,'--json'],
  {cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']})) as Record<string,unknown>;
const text=(x:unknown)=>typeof x==='string'?x:'';
const sha='sha256:'+'b'.repeat(64);
const write=(root:string,file:string,value:unknown)=>writeFileSync(join(root,file),JSON.stringify(value));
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
    expect(call(p,['scope',id,'scope.json','--save'])).toMatchObject({kind:'scope',authorization:'not-granted',data:{stage:'D'}});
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
