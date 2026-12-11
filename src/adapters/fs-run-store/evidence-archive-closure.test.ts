import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, cpSync, linkSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import type { TestRun } from '../../core/assets/index.js';
import { RUN_ID, RUN_DIR, VALID_DIR } from '../../core/assets/__fixtures__/helpers.js';
import { copySyntheticArchive } from './evidence-archive.js';
import { rehearseFormalClosure } from './evidence-archive-closure.js';
const temps: string[] = [];
afterEach(() => { for (const p of temps.splice(0)) rmSync(p,{ recursive:true, force:true }); });
function fixture() {
  const base = mkdtempSync(join(realpathSync(tmpdir()), 'testops-closure-')); temps.push(base);
  const root = join(base, RUN_ID); cpSync(join(VALID_DIR, RUN_DIR), root, {recursive:true});
  for (const [folder,id] of [['requirements','req-login'],['acceptance-criteria','ac-login-001']] as const)
    copyFileSync(join(VALID_DIR,folder,id+'.yaml'),join(root,'snapshot',id+'@1.yaml'));
  function protect(p:string) { chmodSync(p,0o700); for(const n of readdirSync(p)) if(statSync(join(p,n)).isDirectory()) protect(join(p,n)); }
  protect(root); return root;
}
it('正式单次合成运行和附件闭合；归档保留原名，移走源后独立恢复并逐件复验', () => {
  const root = fixture(), result = rehearseFormalClosure(root);
  expect(result.copyReady).toBe(true);
  const archive = root+'-archive', restored = root+'-restore';
  copySyntheticArchive('archive',root,archive,result.manifest,result.fingerprint);
  expect(()=>copySyntheticArchive('archive',root,archive,result.manifest,result.fingerprint)).toThrow();
  expect(result.entries.some(e=>e.path.endsWith('submit.png') && e.size===68)).toBe(true);
  expect(rehearseFormalClosure(root,result.closureDigest)).toEqual(result);
  expect(()=>rehearseFormalClosure(root,'wrong')).toThrow();
  renameSync(root,root+'-moved');
  copySyntheticArchive('restore',archive,restored,result.manifest,result.fingerprint);
  expect(rehearseFormalClosure(join(restored,'data'),result.closureDigest)).toEqual(result);
  for (const e of result.entries) expect(readFileSync(join(restored,'data',e.path))).toEqual(readFileSync(join(root+'-moved',e.path)));
  expect(()=>copySyntheticArchive('restore',archive,restored,result.manifest,result.fingerprint)).toThrow();
});
it.each(['missing','changed','extra','hardlink','snapshot','running'])('拒绝不完整或未知副本 %s', fault=>{
  const root = fixture(), shot=join(root,'artifacts','exe-01jf3k8zaa4w7m2n5p6r8t0v1a','attempt-1','submit.png');
  if(fault==='missing') unlinkSync(shot);
  if(fault==='changed') writeFileSync(shot,Buffer.alloc(68));
  if(fault==='extra') writeFileSync(join(root,'unknown.txt'),'x');
  if(fault==='hardlink') linkSync(shot,join(root,'artifacts','extra'));
  if(fault==='snapshot') unlinkSync(join(root,'snapshot','req-login@1.yaml'));
  if(fault==='running') { const f=join(root,RUN_ID+'.json'); writeFileSync(f,readFileSync(f,'utf8').replace('"completed"','"running"')); }
  expect(()=>rehearseFormalClosure(root)).toThrow();
});

const hashOf = (s:string) => 'sha256:'+createHash('sha256').update(s).digest('hex');
function withBinding() {
  const root=fixture(), runFile=join(root,RUN_ID+'.json'), file=join(root,'web-scenario-binding.txt');
  const record=JSON.parse(readFileSync(runFile,'utf8')) as TestRun;
  const data={executionDigest:hashOf('执行'),fixtureDigest:hashOf('夹具'),runnerDigest:hashOf('执行器'),
    evidencePolicyDigest:hashOf('证据策略'),round:2,maxRequests:12,maxPostRequests:4};
  const side={version:2,runId:RUN_ID,...data}, raw=JSON.stringify(side)+'\n';
  const anchor={...data,digest:hashOf(raw)}, planDigest=hashOf('计划');
  record.labels=['declarative-web-plan','declarative-web-scenario'];
  const cfg=(width:number)=>({id:'web-'+width+'x400',browser:{name:'chromium'},viewport:{width,height:400}});
  record.configurations=[cfg(300),cfg(600)];
  record.plan[0].configurations=['web-300x400','web-600x400'];
  record.execution={engine:{name:'playwright',version:'1.65.2'},scripts:[{path:'approved-web-plan.json',size:24,digest:planDigest},
    {path:'approved-web-scope.json',size:30,digest:hashOf('范围')}],
    declarativeWeb:{planDigest,reviewDigest:hashOf('评审'),executionDigest:data.executionDigest,scenarioBinding:anchor}};
  for(const n of readdirSync(join(root,'executions'))) {
    const p=join(root,'executions',n);
    writeFileSync(p,readFileSync(p,'utf8').replace('chromium-desktop','web-300x400').replace('webkit-iphone','web-600x400'));
  }
  writeFileSync(runFile,JSON.stringify(record)); writeFileSync(file,raw,{mode:0o600,flag:'wx'});
  return {root,runFile,file,raw,anchor,side,record};
}
it('正式多页面合成副本：归档、移走源、独立恢复绑定和完整闭包',()=>{
  const {root,raw,anchor}=withBinding(), archive=root+'-archive',restored=root+'-restored';
  const closed=rehearseFormalClosure(root);
  const manifest=JSON.parse(closed.manifest.toString()) as {bindingDigest?:string};
  expect(manifest.bindingDigest).toBe(anchor.digest);
  copySyntheticArchive('archive',root,archive,closed.manifest,closed.fingerprint);
  renameSync(root,root+'-moved');
  copySyntheticArchive('restore',archive,restored,closed.manifest,closed.fingerprint);
  expect(readFileSync(join(restored,'data','web-scenario-binding.txt'),'utf8')).toBe(raw);
  expect(rehearseFormalClosure(join(restored,'data'),closed.closureDigest)).toEqual(closed);
  writeFileSync(join(archive,'data','web-scenario-binding.txt'),raw.replace('"round":2','"round":3'));
  expect(()=>copySyntheticArchive('restore',archive,restored+'-drift',closed.manifest,closed.fingerprint)).toThrow();
});
it.each(['missing','legacy','unlabelled','wrongDigest','wrongRun','unknownKey','round','fixtureDigest','runnerDigest','evidencePolicyDigest','maxRequests','maxPostRequests'])(
  '旁车缺失或绑定漂移拒绝 %s',fault=>{
    const {root,file,runFile,record,anchor,side}=withBinding();
    if(fault==='missing')unlinkSync(file);
    else if(fault==='legacy')delete record.execution?.declarativeWeb?.scenarioBinding;
    else if(fault==='unlabelled')record.labels=['declarative-web-plan'];
    else if(fault==='wrongDigest')anchor.digest=hashOf('其他字节');
    else {
      const patch = fault==='wrongRun' ? {runId:'run-'+'0'.repeat(26)} : fault==='unknownKey' ? {other:true} :
        {[fault]:fault.endsWith('Digest')?hashOf('替换'):3};
      const changed=JSON.stringify({...side,...patch});
      writeFileSync(file,changed); anchor.digest=hashOf(changed);
    }
    writeFileSync(runFile,JSON.stringify(record));
    expect(()=>rehearseFormalClosure(root)).toThrow();
  });

function tableFixture() {
  const root=fixture(), file=join(root,'table-core-binding.txt'), runFile=join(root,RUN_ID+'.json');
  const run=JSON.parse(readFileSync(runFile,'utf8')) as TestRun;
  const side={version:1,runId:RUN_ID,executionDigest:hashOf('执行'),fixtureDigest:hashOf('夹具'),runnerDigest:hashOf('执行器'),
    evidencePolicyDigest:hashOf('策略'),sourceDigest:hashOf('工作表'),round:2};
  const raw=JSON.stringify(side), pin={path:'table-core-binding.txt',size:raw.length,digest:hashOf(raw)};
  run.labels=['supervised-table-core'];
  run.execution={engine:{name:'playwright-core',version:'1.65.2'},scripts:[
    {path:'table-core-plan.json',size:4,digest:hashOf('plan')},{path:'table-core-config.json',size:4,digest:hashOf('conf')},pin]};
  writeFileSync(file,raw); writeFileSync(runFile,JSON.stringify(run));
  return {root,file,runFile,run,side,pin,raw};
}
it('表格副本独立恢复并从恢复字节复验；归档漂移不准恢复',()=>{
  const {root,raw}=tableFixture(), archive=root+'-archive',restored=root+'-restored', closed=rehearseFormalClosure(root);
  copySyntheticArchive('archive',root,archive,closed.manifest,closed.fingerprint);
  renameSync(root,root+'-moved');
  copySyntheticArchive('restore',archive,restored,closed.manifest,closed.fingerprint);
  expect(rehearseFormalClosure(join(restored,'data'),closed.closureDigest)).toEqual(closed);
  const under=(r:string)=>join(r,'data','table-core-binding.txt');
  expect(readFileSync(under(restored),'utf8')).toBe(raw);
  writeFileSync(under(archive),raw.replace('"round":2','"round":3'));
  expect(()=>copySyntheticArchive('restore',archive,restored+'-bad',closed.manifest,closed.fingerprint)).toThrow();
});
it.each(['missing','unlabelled','unbound','duplicate','size','hash','cross','version','round','malformed','extra','mixed'])(
  '表格旁车缺失、伪造及混合场景拒绝：%s',fault=>{
    const {root,file,runFile,run,side,pin}=tableFixture();
    if(fault==='missing')unlinkSync(file);
    else if(fault==='unlabelled')run.labels=[];
    else if(fault==='unbound')run.execution!.scripts!.pop();
    else if(fault==='duplicate')run.execution!.scripts!.push(pin);
    else if(fault==='size')pin.size++;
    else if(fault==='hash')pin.digest=hashOf('其他内容');
    else if(fault==='mixed')writeFileSync(join(root,'web-scenario-binding.txt'),'{}');
    else {
      const other=JSON.stringify({...side,...(fault==='cross'?{runId:'run-'+'0'.repeat(26)}:fault==='version'?{version:2}:
        fault==='round'?{round:4}:fault==='malformed'?{sourceDigest:'sha256:bad'}:{unexpected:true})});
      pin.size=other.length;pin.digest=hashOf(other);writeFileSync(file,other);
    }
    writeFileSync(runFile,JSON.stringify(run));expect(()=>rehearseFormalClosure(root)).toThrow();
});
