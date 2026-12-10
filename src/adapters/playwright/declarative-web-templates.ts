import { basename, isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isValidAssetId } from '../../core/assets/ids.js';
import { syntheticTarget } from '../../core/generation/target.js';

interface Viewport { id:string;width:number;height:number }
interface TemplateInput {
  readonly adapterPath:string; readonly playwrightPath:string; readonly target:string; readonly caseId:string;
  readonly planSha256:string; readonly viewports:readonly Viewport[]; readonly timeoutMs:number;
}

/** 产生可信模板的文本，不运行、不代替授权，也不读取用户提供的配置。 */
export function makeDeclarativeWebTemplates(input:TemplateInput) {
  const {adapterPath,playwrightPath,target,caseId,planSha256,viewports,timeoutMs}=input;
  if(!isAbsolute(adapterPath)||basename(adapterPath)!=='declarative-web.js'||!isAbsolute(playwrightPath)||
    !isValidAssetId('TestCase',caseId)||!/^[a-f0-9]{64}$/u.test(planSha256)||!Number.isSafeInteger(timeoutMs)||
    timeoutMs<1000||timeoutMs>120000||viewports.length<1||viewports.length>4||
    new Set(viewports.map(v=>v.id)).size!==viewports.length)throw new Error('invalid-web-template');
  const endpoint=syntheticTarget(target);
  const projects=viewports.map(({id,width,height})=>{
    if(!Number.isInteger(width)||width<240||width>1920||!Number.isInteger(height)||height<240||height>1440||
      id!=='web-'+width+'x'+height)throw new Error('invalid-web-project');
    return {name:id,use:{viewport:{width,height}}};
  });
  const config='export default '+JSON.stringify({testDir:'.',testMatch:'declarative-web.spec.mjs',workers:1,retries:0,repeatEach:1,
    timeout:timeoutMs,use:{browserName:'chromium',screenshot:'off',trace:'off',video:'off'},projects})+';\n';
  // 只保留配置的描述用途。正式 Web 从此直接调用 Playwright Core，
  // 不注册 Playwright Test 的自动 fixture，避免失败时自行采集页面摘要。
  const wrapper=`import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { observeDeclarativeWebViewport } from ${JSON.stringify(pathToFileURL(adapterPath).href)};
const require=createRequire(${JSON.stringify(playwrightPath)});
const spec=fileURLToPath(import.meta.url);
const version=require('playwright-core/package.json').version;
const slots=${JSON.stringify(projects)};
const caseId=${JSON.stringify(caseId)};
const argv=process.argv.slice(2);
if(argv.length!==1||!['--list','--execute'].includes(argv[0])) throw Error('只接受固定工作器模式');
const events=process.env.TESTOPS_REPORTER_OUTPUT;
if(!events||!isAbsolute(events)) throw Error('缺少固定事件目录');
const emit=e=>appendFileSync(events,JSON.stringify({v:1,...e})+'\\n',{mode:0o600});
const projects=slots.map(s=>({name:s.name,browserName:'chromium',viewport:s.use.viewport}));
const tests=slots.map(s=>({id:caseId+':'+s.name,title:'受信合成 Web 功能断言',tags:[caseId],project:s.name,file:spec}));
emit({type:'begin',playwrightVersion:version,projects,tests});
if(argv[0]==='--list'){emit({type:'end',status:'passed'});}
else {
  const artifactRoot=process.env.TESTOPS_WEB_ARTIFACT_ROOT;
  if(!artifactRoot||!isAbsolute(artifactRoot)) throw Error('缺少获批附件目录');
  const bytes=readFileSync(new URL('./approved-web-plan.json',import.meta.url));
  const sha=${JSON.stringify(planSha256)}, target=${JSON.stringify(endpoint)};
  let browser,failed=false;
  try {
    // 不加载 Playwright Test；不启用录屏、跟踪、日志监听或 DOM/可访问性快照。
    browser=await require(${JSON.stringify(playwrightPath)}).chromium.launch({headless:true});
    mkdirSync(artifactRoot,{recursive:true,mode:0o700});
    for(const slot of slots){
      const dir=join(artifactRoot,slot.name);
      mkdirSync(dir,{mode:0o700});
      const started=Date.now(), attachments=[];
      const attach=(name,contentType,path)=>attachments.push({name,contentType,path});
      const result=await observeDeclarativeWebViewport(browser,{bytes,target,expectedPlanSha256:sha,viewport:slot.use.viewport,
        onFailure:async page=>{
          const path=join(dir,'approved-web-failure.png');
          // 只创建一份产物，不复制到其他附件目录。
          const png=await page.screenshot({type:'png',timeout:2000,fullPage:false,animations:'disabled'});
          writeFileSync(path,png,{flag:'wx',mode:0o600});
          attach('approved-web-failure','image/png',path);
        }});
      if(!result.error && ['passed','failed'].includes(result.outcome)){
        const path=join(dir,'declarative-web-observations.json');
        const receipt={...result,version:1,configuration:slot.name,planSHA256:sha};
        writeFileSync(path,JSON.stringify(receipt)+'\\n',{flag:'wx',mode:0o600});
        attach('declarative-web-observations','application/json',path);
      }
      const steps=result.steps.filter(s=>s.status!=='not-run').map(s=>{
        const name='功能步骤 '+s.index;
        return {title:name,category:'test.step',...(s.status==='error'?{error:'观察不完整'}:{}),
          steps:s.status==='error'?[]:[{title:'功能断言应通过',category:'expect',steps:[],...(s.status==='failed'?{error:'功能断言未满足'}:{})}]};
      });
      const passed=result.outcome==='passed'&&!result.error&&steps.length>0&&result.steps.every(s=>s.status==='passed');
      failed ||= !passed;
      emit({type:'testEnd',testId:caseId+':'+slot.name,result:{retry:0,status:passed?'passed':'failed',startTime:new Date(started).toISOString(),
        duration:Date.now()-started,errors:passed?[]:['功能断言未满足或观察不完整'],attachments,stdout:'',stderr:'',steps,annotations:[]}});
      if(result.error) throw Error('Web 观察不完整');
    }
  } catch {
    failed=true; emit({type:'error',message:'受信 Web 工作器出错，不能完整验收'});
  } finally {
    try{await browser?.close();} catch {failed=true;emit({type:'error',message:'浏览器退出未确认'});}
  }
  emit({type:'end',status:failed?'failed':'passed'});process.exitCode=failed?1:0;
}
`;
  return {config,wrapper};
}
