import { existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach,beforeEach,describe,expect,it } from 'vitest';
import { runSetup } from './setup.js';

type SetupReceipt={
  mode:string;
  runtime:{browserLaunch:string};
  steps:{id:string;result:{state?:string;changes?:string[]}}[];
};

describe('项目接入',()=>{
  let root:string;
  beforeEach(()=>{root=realpathSync(mkdtempSync(join(tmpdir(),'testops-setup-')));});
  afterEach(()=>rmSync(root,{recursive:true,force:true}));
  function invoke(extra:string[]=[]){
    let out='';
    const code=runSetup(['--project',root,'--tool','codex','--json',...extra],{name:'testops',version:'test'},{stdout:t=>{out+=t;},stderr:()=>{}});
    return {code,data:out?JSON.parse(out) as SetupReceipt:undefined};
  }
  it('默认只读；明确执行可回读、重复调用不重写',()=>{
    expect(invoke().data?.mode).toBe('preview');expect(readdirSync(root)).toEqual([]);
    const first=invoke(['--apply']);expect(first.code).toBe(0);
    expect(first.data?.steps.at(-1)?.result.state).toBe('present');
    const again=invoke(['--apply']);expect(again.code).toBe(0);
    expect(again.data?.steps.find((s:{id:string})=>s.id==='init-apply')?.result.changes).toEqual([]);
    expect(again.data?.steps.find((s:{id:string})=>s.id==='skill-apply')?.result.state).toBe('present');
    expect(readdirSync(root).sort()).toEqual(['.agents','.testops']);
  });
  it('任一侧预检冲突时不先写另一侧',()=>{
    const d=join(root,'.agents','skills','testops-web-sit');mkdirSync(d,{recursive:true});writeFileSync(join(d,'SKILL.md'),'保留');
    expect(invoke(['--apply']).code).toBe(1);
    expect(existsSync(join(root,'.testops'))).toBe(false);
    expect(readFileSync(join(d,'SKILL.md'),'utf8')).toBe('保留');
  });
  it('web 缺依赖不安装、不初始化；仅看见清单不当作浏览器通过',()=>{
    expect(invoke(['--apply','--profile','web']).code).toBe(1);
    expect(readdirSync(root)).toEqual([]);
    const pkg=join(root,'node_modules','@playwright','test');mkdirSync(pkg,{recursive:true});writeFileSync(join(pkg,'package.json'),'{}');
    const preview=invoke(['--profile','web']);expect(preview.code).toBe(0);
    expect(preview.data?.runtime.browserLaunch).toBe('unverified');
    expect(readdirSync(root)).toEqual(['node_modules']);
  });
  it('拒绝重复、冲突参数和不存在的项目目录',()=>{
    expect(invoke(['--apply','--dry-run']).code).toBe(2);
    expect(invoke(['--tool','kiro']).code).toBe(2);
    rmSync(root,{recursive:true});expect(invoke(['--apply']).code).toBe(1);expect(existsSync(root)).toBe(false);
  });
});
