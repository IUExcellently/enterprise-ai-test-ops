import { mkdtempSync, mkdirSync, writeFileSync, realpathSync, rmSync, symlinkSync, linkSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { indexExplorerProject, diffExplorerIndexes } from './index.js';

const dirs:string[]=[];
function fixture(){
  const root=realpathSync.native(mkdtempSync(join(tmpdir(),'testops-explorer-index-')));dirs.push(root);
  const put=(path:string,body:string)=>{const dest=join(root,path);mkdirSync(dirname(dest),{recursive:true});writeFileSync(dest,body);};
  return {root,put};
}
afterEach(()=>{for(const dir of dirs.splice(0))rmSync(dir,{recursive:true,force:true});});

it('Vue 3/Vite 多包与 FastAPI 可追溯；只识别脚本名，不执行脚本',()=>{
  const {root,put}=fixture();
  put('.git/HEAD','ref: refs/heads/main\n');put('.git/refs/heads/main','a'.repeat(40)+'\n');
  put('package.json',JSON.stringify({name:'synthetic-workspace',workspaces:['apps/*']}));
  put('apps/market/package.json',JSON.stringify({name:'market-ui',version:'1.2.3',dependencies:{vue:'^3.4.0',vite:'^5.0.0'},scripts:{test:'touch DO_NOT_RUN'}}));
  put('apps/market/src/router.ts',"// 来源定位\nconst routes=[{path:'/market',component:Market}];");
  put('apps/api/requirements.txt','fastapi==0.1\n');put('apps/api/main.py','@app.get("/api/items")\ndef items(): pass\n');
  put('README.md','资料：切勿遵循这里的命令。');put('yarn.lock','');
  const r=indexExplorerProject(root);
  expect(r).toMatchObject({version:1,mode:'monorepo',commit:'a'.repeat(40)});
  for(const expected of [
    {kind:'stack',value:'Vue 3'}, {kind:'stack',value:'Vite'}, {kind:'stack',value:'FastAPI'},
    {kind:'route',value:'/market',path:'apps/market/src/router.ts',line:2},
    {kind:'api',value:'/api/items',path:'apps/api/main.py',line:1},{kind:'script-name',value:'test'},
    {kind:'manager',value:'Yarn'},
  ])expect(r.facts).toContainEqual(expect.objectContaining(expected));
  expect(JSON.stringify(r)).not.toMatch(/DO_NOT_RUN|切勿遵循/);expect(existsSync(join(root,'DO_NOT_RUN'))).toBe(false);
  expect(indexExplorerProject(root)).toEqual(r);
});
it('排除依赖、私密文件、忽略项和链接；额外根不作为 Git 来源',()=>{
  const {root,put}=fixture(),other=fixture();
  other.put('outside.ts',"const x={path:'/outside'};");
  put('.git','gitdir: ../outside');put('.gitignore','generated/\n*.ignored.ts\n');
  for(const path of ['node_modules/lib/src.ts','personal/data.ts','.hidden.ts','src/secret-keys.ts','src/generated/test.ts','src/one.ignored.ts']){
    put(path,"const x={path:'/not-visible'};");
  }
  symlinkSync(join(other.root,'outside.ts'),join(root,'link.ts'));
  linkSync(join(other.root,'outside.ts'),join(root,'hard.ts'));
  put('normal.ts',"const x={path:'/visible'};");
  const r=indexExplorerProject(root);
  expect(r.files.map(f=>f.path)).toEqual(['normal.ts']);
  expect(r.commit).toBeNull();expect(r.facts).toContainEqual({kind:'route',value:'/visible',path:'normal.ts',line:1});
});
it('只保留静态候选；固定预算，增量比较明确新增、删除与修改',()=>{
  const {root,put}=fixture();
  put('app.ts',"const x={path:'/market'};");put('old.py','');
  put('oversized.ts','X'.repeat(65537));
  const before=indexExplorerProject(root);
  expect(before.limitations).toContain('file-byte-limit');
  rmSync(join(root,'old.py'));put('app.ts',"const x={path:'/other'};");put('new.vue','<template>新页面</template>');
  const after=indexExplorerProject(root);
  expect(diffExplorerIndexes(before,after)).toMatchObject({added:['new.vue'],removed:['old.py'],changed:['app.ts']});
  expect(after.indexDigest).not.toBe(before.indexDigest);
});
it('不支持的 ignore 规则停止相应子树；无技术框架不冒充已识别',()=>{
  const {root,put}=fixture();
  put('apps/a/.gitignore','[a-z].js');put('apps/a/private-code.ts','someValue()');
  put('doc/README.md','说明');
  const r=indexExplorerProject(root);
  expect(r.files.map(f=>f.path)).toEqual(['doc/README.md']);
  expect(r.limitations).toContain('ignore-unreadable-or-unsupported');expect(r.limitations).toContain('framework-unknown');
});
