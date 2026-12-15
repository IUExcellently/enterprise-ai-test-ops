import { describe, expect, it } from 'vitest';
import { runCli } from './main.js';
import { browserArguments, browserResult } from './browser.js';

describe('专用浏览器 CLI',()=>{
  it('标准入口说明并拒绝内部命令',async()=>{
    let out='';
    const cli=(args:string[])=>runCli(['browser',...args],{name:'testops',version:'test'},
      {stdout:s=>{out+=s;},stderr:s=>{out+=s;}});
    expect(await cli(['--help'])).toBe(0);
    expect(out).toContain('device-apply');
    out='';
    expect(await cli(['serve','--json'])).toBe(2);
    expect(out).toContain('"ok":false');
  });
  it('项目目录和端口固定，源参数显式传递',()=>{
    const v=browserArguments(['start','--project','alpha','--port','9431','--allow-origin','https://a.test']);
    expect(v.argv[1]).toMatch(/\.testops-chrome-dev-alpha$/);
    expect(v.argv.slice(2)).toEqual(['start','--node',process.execPath,'--port','9431','--allow-origin','https://a.test']);
    expect(browserArguments(['device-apply','2','iphone-6-plus','--json']).argv).toEqual(['device-apply','2','iphone-6-plus']);
  });
  it.each([
    'status --project ../beta','start --port 0','start --port 9222 --port 9223',
    'start --allow-origin https://user@a.test','start --allow-origin https://a.test/x',
    'status --node other','start --mcp-entry x','start --project aaa','device-apply 0 phone',
    'resolve abc invalid','batch --json','device-reset 2x','status --custom x',
  ])('拒绝非法参数 %s',line=>{
    expect(()=>browserArguments(line.split(' '))).toThrow();
  });
});

describe('浏览器结果不能假绿',()=>{
  it.each(['failed','blocked','passed'])('批次状态 %s',status=>{
    const value={version:2,mode:'local-engineering-observation',writesAttempted:0,status,steps:[{status}]};
    expect(browserResult('batch',value)).toBe(status==='passed'?0:1);
    expect(browserResult('batch',{...value,steps:[{status:'failed'}]})).toBe(1);
  });
  it('设备漂移和原始工具错误不能通过',()=>{
    expect(browserResult('device-apply',{matches:false})).toBe(1);
    expect(browserResult('device-apply',{matches:true})).toBe(0);
    expect(()=>browserResult('batch',[{isError:true}])).toThrow();
  });
});
