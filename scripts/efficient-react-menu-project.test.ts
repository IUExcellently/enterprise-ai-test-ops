import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {rolldown} from 'rolldown';
import ts from 'typescript';
import {expect,it} from 'vitest';
import {withFixedDocument} from '../src/adapters/playwright/synthetic-fixed-document.js';
import {runEfficientWeb} from '../src/adapters/browser-worker/efficient-web.js';
import {type designEfficientWeb} from '../src/core/generation/efficient-web-design.js';
import {runCli} from '../src/interfaces/cli/main.js';

const archives=[
  ['react','19.2.8','94c6b9e0785854d2e5d9628cec05c33ed017b6a9002af5e8778d4134e9ada611'],
  ['react-dom','19.2.8','1ffc99af594271b41835004a9b6789a832eacc5d153169f3bfbd1f76f9547dbb'],
  ['scheduler','0.27.0','ab26ce35ce4032f04b78cfc5bbb4cfe13358e9fe7a5433a8aa6315c3debc5095'],
] as const;
const base=process.env.TESTOPS_REACT_PILOT_TARBALL_DIR;
const sha=(bytes:Buffer|string)=>'sha256:'+createHash('sha256').update(bytes).digest('hex');
const target=(name:string)=>({by:'testid',name});
const sourcePath='public/project.tsx';
const project=new URL('../examples/independent-react-menu-pilot/',import.meta.url);
const argv=(path:string)=>['efficient-test','design-web',path];
it.runIf(process.platform==='darwin'&&typeof base==='string')(
  '真实 React：独立预期编译到异步菜单批量执行',async()=>{
    const tmp=await mkdtemp('/private/tmp/testops-react-engineering-');
    try{
      const modules=join(tmp,'node_modules');
      await mkdir(modules,{mode:0o700});
      for(const [name,version,digest] of archives){
        const archive=await readFile(join(base!,name+'-'+version+'.tgz'));
        if(sha(archive)!=='sha256:'+digest)throw Error('React 工程构件摘要不匹配');
        const packageRoot=join(modules,name);
        await mkdir(packageRoot,{mode:0o700});
        execFileSync('/usr/bin/tar',['-xzf','-','--strip-components','1','-C',packageRoot],{input:archive});
      }
      const source=await readFile(new URL(sourcePath,project),'utf8');
      const entry=join(tmp,'entry.mjs');
      const transpiled=ts.transpileModule(source,{fileName:'project.tsx',
        compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.React}});
      await writeFile(entry,transpiled.outputText,{mode:0o600});
      const bundle=await rolldown({input:entry,platform:'browser',plugins:[{name:'fixed-engineering-production-trust',
        transform(code,id){
          if(!id.startsWith(modules+'/')||!code.includes('process.env.NODE_ENV'))return;
          return {code:code.replaceAll('process.env.NODE_ENV','"production"'),map:null};
        },
      }]});
      try{
        const built=await bundle.generate({format:'iife',name:'ReactTestOpsMenu'});
        const chunk=built.output[0];
        if(built.output.length!==1||!chunk||chunk.type!=='chunk'||chunk.imports.length||
          chunk.dynamicImports.length||/<\/script/iu.test(chunk.code))throw Error('合成包不封闭');
        const prd='AC-01 | 加载之前不可选择 | false\nAC-02 | 加载完成允许选择 | true\nAC-03 | 选择东厅后更新已选择状态 | "已选择东厅"\n';
        const ued='UI-01 | 打开菜单后展开 | true\nUI-02 | 关闭菜单后收起 | false\n';
        const design={version:1,caseId:'tc-react-venue-menu',documents:[
          {source:'PRD',text:prd,digest:sha(prd)},{source:'UED',text:ued,digest:sha(ued)},
        ],sourceFiles:[{path:sourcePath,text:source,digest:sha(source)}],actions:[
          {op:'click',target:target('toggle')},{op:'click',target:target('load')},
          {op:'click',target:target('pick')},{op:'click',target:target('toggle')},
        ],bindings:[
          {after:1,source:'UED',ref:'UI-01',op:'expect-expanded',target:target('toggle')},
          {after:1,source:'PRD',ref:'AC-01',op:'expect-enabled',target:target('pick')},
          {after:2,source:'PRD',ref:'AC-02',op:'expect-enabled',target:target('pick')},
          {after:3,source:'PRD',ref:'AC-03',op:'expect-text',target:target('result')},
          {after:4,source:'UED',ref:'UI-02',op:'expect-expanded',target:target('toggle')},
        ]};
        const input=join(tmp,'design.json');
        await writeFile(input,JSON.stringify(design),{mode:0o600});
        let stdout='',stderr='';
        const begin=performance.now();
        const code=await runCli(argv(input),{name:'testops',version:'engineering'},{
          stdout:s=>{stdout+=s;},stderr:s=>{stderr+=s;},
        });
        const compileMs=performance.now()-begin;
        expect({code,stderr}).toEqual({code:0,stderr:''});
        const compiled=JSON.parse(stdout) as ReturnType<typeof designEfficientWeb>;
        expect(compiled.coverage).toHaveLength(5);
        const bytes=Buffer.from('<!doctype html><meta charset="utf-8"><div id="app"></div><script>'+chunk.code+'</script>');
        const result=await withFixedDocument(bytes,AbortSignal.timeout(11000),async(page,browser,viewport,guard)=>{
          await page.getByTestId('toggle').waitFor({state:'visible',timeout:2500});
          const start=performance.now();
          const outcome=await runEfficientWeb(page,compiled.plan,compiled.planDigest,AbortSignal.timeout(6000),guard);
          return {outcome,elapsedMs:performance.now()-start,browser,viewport};
        });
        expect(result.outcome).toMatchObject({status:'Passed',completed:9,modelCalls:0,formalReady:false,nativeRun:null,evidenceCount:0});
        expect(result.outcome.observed).toEqual([true,true,true,true,true]);
        console.log(JSON.stringify({kind:'engineering-only',framework:'react-19.2.8',compileMs,...result}));
      }finally{await bundle.close();}
    }finally{await rm(tmp,{recursive:true,force:true});}
  },24000);
