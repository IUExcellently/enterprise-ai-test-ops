import {mkdtempSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {expect,it} from 'vitest';
import {runCli} from './main.js';

it('公开批次 CLI 拒绝指定计划、注册或直接启用运行，部署检查不授予信任',async()=>{
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'testops-batch-command-')));
  let output='',errors='';
  const call=(args:string[])=>runCli(['reviewed-batch',...args],{version:'0.0.0',name:'testops'},
    {stdout:s=>{output+=s;},stderr:s=>{errors+=s;}});
  try{
    expect(await call(['--help'])).toBe(0);
    expect(output).toContain('断开不得重发提交');
    expect(await call(['register','plan.json'])).toBe(2);
    expect(await call(['submit','endpoint.json','--plan','plan.json'])).toBe(2);
    expect(await call(['report','endpoint.json','--out'])).toBe(2);
    expect(await call(['deployment-check',dir,'1.5'])).toBe(2);
    output='';expect(await call(['deployment-check',dir,String(process.getuid?.()??0)])).toBe(1);
    expect(JSON.parse(output)).toMatchObject({productionTrustEstablished:false,changedSystem:false});
    expect(await call(['submit',join(dir,'missing-credential.json')])).toBe(1);
    expect(errors).toContain('不要重发');
  }finally{rmSync(dir,{recursive:true,force:true});}
});
