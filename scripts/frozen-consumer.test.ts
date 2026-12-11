import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const tool=fileURLToPath(new URL('./verify-frozen-consumer.mjs',import.meta.url));
it.skipIf(process.platform==='win32')('独立的制品或来源钉住不匹配时在安装前拒绝；不继承同版升级，不默认读取公共依赖',()=>{
  const dir=mkdtempSync(join(tmpdir(),'frozen-consumer-negative-'));
  try{
    const file='ai-testops-0.2.0-alpha.7.tgz',bytes=Buffer.from('不允许执行的工程替身'),commit='1'.repeat(40);
    const sha=createHash('sha256').update(bytes).digest('hex');
    const manifest={schemaVersion:1,version:'0.2.0-alpha.7',source:{commit},artifact:{file,sha256:sha,size:bytes.length,
      integrity:'sha512-'+createHash('sha512').update(bytes).digest('base64')},
      files:[{path:'package.json',size:2}],runtimeDependencyBaseline:[{path:'node_modules/yaml',version:'2.9.1',
        integrity:'sha512-'+Buffer.alloc(64,0).toString('base64')}]};
    writeFileSync(join(dir,file),bytes);writeFileSync(join(dir,'release-manifest.json'),JSON.stringify(manifest));
    writeFileSync(join(dir,'SHA256SUMS'),sha+'  '+file+'\n');
    const probe=(args:string[],reason:string)=>{
      const r=spawnSync(process.execPath,[tool,...args],{encoding:'utf8',timeout:5000});
      expect(r.status).toBe(1);expect(r.stderr).toContain(reason);expect(readFileSync(join(dir,file))).toEqual(bytes);
    };
    const args=['--release',dir,'--sha256',sha,'--commit',commit];
    probe(['--release',dir,'--sha256','2'.repeat(64),'--commit',commit],'摘要不一致');
    probe(['--release',dir,'--sha256',sha,'--commit','3'.repeat(40)],'来源提交不一致');
    probe([...args,'--previous',dir],'旧制品参数必须完整');
    probe([...args,'--previous',dir,'--previous-sha256',sha,'--previous-commit',commit],'需要不同版本');
    if(process.platform!=='win32')probe(args,'冷缓存缺少运行时依赖');
    writeFileSync(join(dir,'SHA256SUMS'),sha+' *'+file+'\n');
    probe(args,'SHA256SUMS 不一致');
  }finally{rmSync(dir,{recursive:true,force:true});}
});

it.skipIf(process.platform==='win32')('独立的合成 npm 包从公开 CLI 走冷装、重装、核心诊断及夹具交接，不代表产品候选验收',()=>{
  const dir=mkdtempSync(join(tmpdir(),'frozen-consumer-public-shape-'));
  try{
    const root=join(dir,'package'), version='99.0.0-alpha.1', commit='a'.repeat(40), file='ai-testops-'+version+'.tgz';
    const cli=`#!/usr/bin/env node
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
const args=process.argv.slice(2);
if(args[0]==='--version')console.log('99.0.0-alpha.1');
else if(args[0]==='setup'){
 if(args.includes('--apply')){
  mkdirSync(join(process.cwd(),'.testops'),{recursive:true});
  const folder=join(process.cwd(),'.qoder/skills/testops-web-sit');mkdirSync(folder,{recursive:true});
  writeFileSync(join(folder,'SKILL.md'),'工程替身');
 }
 console.log(JSON.stringify({ok:true}));
}else if(args[0]==='doctor')console.log(JSON.stringify({ok:true,checks:[{id:'project',status:'ready'}]}));
else if(args.join(' ')==='table-core-consumer --fixture')console.log(JSON.stringify({
 reportVersion:1,fixture:'fixed-table-market',authorization:'not-granted',fixtureDigests:['a','b','c'].map(x=>'sha256:'+x.repeat(64)),
 allowedAssets:[{path:'/',sha256:'a'.repeat(64)},{path:'/assets/index-test.js',sha256:'b'.repeat(64)}]}));
else process.exitCode=1;
`;
    const input: Record<string,string>={
      'package.json':JSON.stringify({name:'ai-testops',version,type:'module',bin:{testops:'bin/testops.js'}}),
      'bin/testops.js':cli,'contracts/table-consumer.md':'table-core-consumer --fixture','skills/testops-web-sit/SKILL.md':'工程替身',
    };
    for(const [path,value] of Object.entries(input)){
      const parts=path.split('/');parts.pop();mkdirSync(join(root,...parts),{recursive:true});writeFileSync(join(root,path),value);
    }
    chmodSync(join(root,'bin/testops.js'),0o755);
    const packed=spawnSync('tar',['-czf',join(dir,file),'-C',dir,'package']);expect(packed.status).toBe(0);
    const bytes=readFileSync(join(dir,file)),sha=createHash('sha256').update(bytes).digest('hex');
    const manifest={schemaVersion:1,version,source:{commit},artifact:{file,sha256:sha,size:bytes.length,
      integrity:'sha512-'+createHash('sha512').update(bytes).digest('base64')},runtimeDependencyBaseline:[],
      files:Object.entries(input).map(([path,str])=>({path,size:Buffer.byteLength(str)}))};
    writeFileSync(join(dir,'release-manifest.json'),JSON.stringify(manifest));
    writeFileSync(join(dir,'SHA256SUMS'),sha+'  '+file+'\n');
    const r=spawnSync(process.execPath,[tool,'--release',dir,'--sha256',sha,'--commit',commit],{encoding:'utf8',timeout:25000});
    expect(r.status,r.stderr).toBe(0);
    const summary=JSON.parse(r.stdout) as {productChecks:{stage:string;fixture:string;scope:string}[];rollback:string};
    expect(summary.productChecks.map(x=>[x.stage,x.fixture,x.scope])).toEqual([
      ['clean','verified-shape','offline-no-browser-no-model'],['repeat','verified-shape','offline-no-browser-no-model'],
    ]);expect(summary.rollback).toBe('not-tested');
  }finally{rmSync(dir,{recursive:true,force:true});}
},30000);
