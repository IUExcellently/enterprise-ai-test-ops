import { execFile } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const bin = fileURLToPath(new URL('../../../bin/testops.js',import.meta.url));

it('实际 CLI 只做结构审核：不请求目标、不留产物，也不接受执行授权参数',async () => {
  const root=mkdtempSync(join(tmpdir(),'testops-web-review-'));
  const plan=join(root,'plan.json');
  let hits=0;
  const server=createServer((_,res)=>{hits++;res.writeHead(204).end();});
  try {
    await new Promise<void>((ok,bad)=>{server.once('error',bad);server.listen(0,'127.0.0.1',ok);});
    const addr=server.address();
    if (!addr || typeof addr==='string') throw new Error('无法绑定合成零流量探针');
    writeFileSync(plan,JSON.stringify({planVersion:1,fixture:'profile-v1',steps:[
      {op:'fill',role:'textbox',length:5},{op:'click',role:'button'},{op:'expect-text',role:'status',text:'Saved'},
    ]}));
    const target='http://127.0.0.1:'+addr.port+'/profile';
    const invoke=(args:string[])=>new Promise<{exit:number; stdout:string;stderr:string}>((ok,bad)=>{
      execFile(process.execPath,[bin,...args],{cwd:root,timeout:8000},(err,stdout,stderr)=>{
        if (err && typeof err.code!=='number') {bad(new Error(err.message,{cause:err}));return;}
        ok({exit:typeof err?.code==='number'?err.code:0,stdout,stderr});
      });
    });
    const args=['web-plan-review',plan,'--target',target,'--viewport','375x900','--viewport','1280x900','--evidence','failure-screenshot','--json'];
    const result=await invoke(args);
    expect(result.exit,result.stdout).toBe(0);
    const receipt = JSON.parse(result.stdout) as {reviewDigest:string};
    expect(receipt).toMatchObject({reportVersion:1,outcome:'review-only',target,executed:false,browserStarted:false,
      authorization:'not-granted',evidence:'failure-screenshot',viewports:[{width:375,height:900},{width:1280,height:900}]});
    expect(receipt.reviewDigest).toMatch(/^[0-9a-f]{64}$/);
    expect((await invoke([...args,'--approved-sha256',receipt.reviewDigest])).exit).toBe(2);
    const nonExecution = await invoke(['plan',plan,'--target',target,'--approved-sha256',receipt.reviewDigest,'--json']);
    expect(nonExecution.exit).toBe(1);
    expect(nonExecution.stdout).toContain('approval-mismatch');
    expect((await invoke(['web-plan-review',plan,'--target',target])).exit).toBe(2);
    expect((await invoke(['web-plan-review',plan,'--target',target,'--viewport','375x900','--viewport','375x900'])).exit).toBe(1);
    expect(hits).toBe(0);
    expect(readdirSync(root)).toEqual(['plan.json']);
  } finally {
    if (server.listening) await new Promise<void>(r=>server.close(()=>r()));
    rmSync(root,{recursive:true,force:true});
  }
},25000);

it.skipIf(process.platform==='win32')('只读预览不通过符号链接读取计划',async()=>{
  const root=mkdtempSync(join(tmpdir(),'testops-web-review-link-'));
  try {
    const plan=join(root,'plan.json'), link=join(root,'link.json');
    writeFileSync(plan,JSON.stringify({planVersion:1,fixture:'profile-v1',steps:[{op:'expect-value',role:'textbox',length:0}]}));
    symlinkSync(plan,link);
    const result=await new Promise<{exit:number;stdout:string}>((ok,bad)=>{
      execFile(process.execPath,[bin,'web-plan-review',link,'--target','http://127.0.0.1:43129/','--viewport','375x900','--json'],
        {cwd:root,timeout:8000},(err,stdout)=>{
          if(err && typeof err.code!=='number') {bad(new Error(err.message,{cause:err}));return;}
          ok({exit:typeof err?.code==='number'?err.code:0,stdout});
        });
    });
    expect(result.exit).toBe(1);
    expect(result.stdout).toContain('invalid-review');
  } finally {
    rmSync(root,{recursive:true,force:true});
  }
});
