import { execFileSync,spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { expect,it } from 'vitest';

const cli=fileURLToPath(new URL('../../../bin/testops.js',import.meta.url));
const parse=(s:string)=>JSON.parse(s) as Record<string,unknown>;
const asObj=(v:unknown)=>v as Record<string,unknown>;
const list=(v:unknown)=>v as Record<string,unknown>[];
const skip=process.platform!=='darwin'||process.env.TESTOPS_PROJECT_PAGE_PROBE!=='1';

it.skipIf(skip)('前台服务经独立 MCP 客户端真实观察、导航及回收，宿主不启动子沙箱',async()=>{
  const service=spawn(process.execPath,[cli,'project-explore','browser-lab-start','--synthetic-only','--json'],{stdio:['ignore','pipe','pipe']});
  const serviceExit=once(service,'exit');
  const ready=createInterface({input:service.stdout});
  try{
    const first=await Promise.race([
      once(ready,'line').then(a=>String(a[0])),
      serviceExit.then(()=>{throw Error('服务未就绪');}),
    ]);
    const info=parse(first);
    expect(info).toMatchObject({mode:'synthetic-only',formal:false,transport:'private-unix-socket'});
    const manifest=String(info.manifestPath);
    const status=parse(execFileSync(process.execPath,[cli,'project-explore','browser-lab-status',manifest,'--json'],{encoding:'utf8'}));
    expect(status).toMatchObject({manifest:'valid',liveness:'not-probed',executed:false});
    expect(status).not.toHaveProperty('token');
    const cfg=parse(execFileSync(process.execPath,[cli,'project-explore','qoder-lab-config','--lab-session',manifest,'--json'],{encoding:'utf8'}));
    const server=asObj(asObj(cfg.mcpServers)['testops-explorer-lab']);
    const child=spawn(String(server.command),server.args as string[],{stdio:['pipe','pipe','pipe']});
    const exited=once(child,'exit');
    const replies=createInterface({input:child.stdout})[Symbol.asyncIterator]();
    let id=0;
    function send(method:string,params:unknown){
      child.stdin.write(JSON.stringify({jsonrpc:'2.0',method,params,...(method.startsWith('notifications/')?{}:{id:++id})})+'\n');
    }
    async function response(){
      const r=await replies.next();
      if(r.done)throw Error('MCP 未返回结果');
      return parse(r.value);
    }
    const inner=(response:Record<string,unknown>)=>parse(String(list(asObj(response.result).content)[0]?.text));
    const tool=(name:string,args:object)=>send('tools/call',{name,arguments:args});
    try{
      send('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'service-qa',version:'1'}});
      expect(await response()).toMatchObject({result:{serverInfo:{name:'testops-explorer-lab'}}});
      send('notifications/initialized',{});
      send('tools/list',{});
      expect(list(asObj((await response()).result).tools).map(t=>t.name)).toEqual(
        ['observe_structure','inspect_control','propose_navigation','propose_disclosure']);
      tool('observe_structure',{});
      const observed=inner(await response());
      expect(observed).toMatchObject({mode:'synthetic-lab',formal:false,executedTest:false});
      expect(observed).toHaveProperty('frame');
      const frame=asObj(observed.frame);
      const nav=list(frame.candidates).find(v=>v.action==='navigate');
      expect(nav).toBeDefined();
      const args={sessionId:frame.sessionId,targetId:frame.targetId,stateId:frame.stateId,observationId:frame.observationId,controlId:nav?.controlId};
      tool('propose_navigation',{...args,sessionId:'foreign'});
      expect(await response()).toMatchObject({result:{isError:true,content:[{text:'lab-stale-observation'}]}});
      tool('propose_navigation',args);
      const after=inner(await response());
      expect(asObj(after.frame).stateId).not.toBe(frame.stateId);
      const opened=asObj(after.frame);
      const disclose=list(opened.candidates).find(v=>v.action==='expand-disclosure');
      expect(disclose).toBeDefined();
      tool('propose_disclosure',{sessionId:opened.sessionId,targetId:opened.targetId,stateId:opened.stateId,
        observationId:opened.observationId,controlId:disclose?.controlId,action:'expand-disclosure'});
      const seen=asObj(inner(await response()).frame);
      expect(seen.stateId).not.toBe(opened.stateId);
      expect(list(seen.candidates).some(c=>c.action==='navigate')).toBe(true);
      tool('propose_navigation',args);
      expect(await response()).toMatchObject({result:{isError:true,content:[{text:'lab-stale-observation'}]}});
    }finally{
      child.stdin.end();
      await exited;
    }
    await serviceExit;
    expect(existsSync(manifest)).toBe(false);
  }finally{
    if(service.exitCode===null&&service.signalCode===null)service.kill('SIGTERM');
    await serviceExit;
  }
},35000);
