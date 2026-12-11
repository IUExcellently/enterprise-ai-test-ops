import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { expect,it } from 'vitest';

const cli=fileURLToPath(new URL('../../../bin/testops.js',import.meta.url));
const server=fileURLToPath(new URL('../../../dist/interfaces/mcp/explorer-lab.js',import.meta.url));
function wire(){
  const child=spawn(process.execPath,[server,'--synthetic-only'],{stdio:['pipe','pipe','pipe']});
  const lines=createInterface({input:child.stdout});let seq=0;
  const inflight=new Map<number,(message:Record<string,unknown>)=>void>();
  lines.on('line',line=>{
    const result=JSON.parse(line) as Record<string,unknown>;
    if(typeof result.id==='number'){inflight.get(result.id)?.(result);inflight.delete(result.id);}
  });
  const write=(o:object)=>child.stdin.write(JSON.stringify({jsonrpc:'2.0',...o})+'\n');
  const call=(method:string,params:unknown={})=>new Promise<Record<string,unknown>>(ok=>{
    const id=++seq;inflight.set(id,ok);write({id,method,params});
  });
  const start=async()=>{
    await call('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'loopback-harness',version:'1'}});
    write({method:'notifications/initialized'});
  };
  const close=()=>{child.stdin.end();return new Promise<void>(ok=>{if(child.exitCode!==null)ok();else child.once('close',()=>ok());});};
  return {call,start,close};
}
function decode(r:Record<string,unknown>){
  const content=(r.result as {content:[{text:string}]}).content[0].text;
  return JSON.parse(content) as {frame:{sessionId:string;targetId:string;observationId:string;stateId:string;
    candidates:{controlId:string;action:string}[]};formal:boolean;executedTest:boolean};
}
it('实际 stdio 工具面有界且仅暴露四个受控方法；不启动浏览器',async()=>{
  expect(cli).toMatch(/bin\/testops\.js$/u);
  const mcp=wire();
  try{
    expect(await mcp.call('tools/list')).toMatchObject({error:{code:-32002}});
    await mcp.start();
    const r=await mcp.call('tools/list');
    const tools=(r.result as {tools:{name:string}[]}).tools;
    expect(tools.map(t=>t.name)).toEqual(['observe_structure','inspect_control','propose_navigation','propose_disclosure']);
    expect(await mcp.call('tools/call',{name:'evaluate_script',arguments:{text:'not executed'}})).toMatchObject({
      result:{isError:true,content:[{text:'lab-tool-not-permitted'}]}});
    expect(await mcp.call('tools/call',{name:'observe_structure',arguments:{target:'https://example.invalid'}})).toMatchObject({
      result:{isError:true,content:[{text:'lab-invalid-arguments'}]}});
    expect(await mcp.call('resources/list')).toMatchObject({error:{code:-32601}});
  }finally{await mcp.close();}
},15000);
it.skipIf(process.env.TESTOPS_PROJECT_PAGE_PROBE!=='1')('实际 MCP 客户端协议观察和跟随合成链接，拒绝重放；断联关闭',async()=>{
  const mcp=wire();
  try{
    await mcp.start();
    const first=decode(await mcp.call('tools/call',{name:'observe_structure'}));
    const {candidates, ...snapshot}=first.frame;
    const c=candidates.find(x=>x.action==='navigate');
    expect(c).toBeDefined();
    const args={...snapshot,controlId:c?.controlId};
    // MCP 只接受当前观察绑定，普通宿主不需要 URL、选择器或脚本。
    const clean={sessionId:args.sessionId,targetId:args.targetId,stateId:args.stateId,observationId:args.observationId,controlId:args.controlId};
    const next=decode(await mcp.call('tools/call',{name:'propose_navigation',arguments:clean}));
    expect(next.formal).toBe(false);expect(next.executedTest).toBe(false);
    expect(next.frame.observationId).not.toBe(first.frame.observationId);
    const expanded=next.frame.candidates.find(i=>i.action==='expand-disclosure');
    expect(expanded).toBeDefined();
    const decision={observationId:next.frame.observationId,stateId:next.frame.stateId,targetId:next.frame.targetId,
      sessionId:next.frame.sessionId,controlId:expanded?.controlId};
    expect(await mcp.call('tools/call',{name:'propose_disclosure',arguments:{...decision,action:'click'}})).toMatchObject({
      result:{isError:true,content:[{text:'lab-operation-not-permitted'}]}});
    const fresh=decode(await mcp.call('tools/call',{name:'propose_disclosure',arguments:{...decision,action:'expand-disclosure'}}));
    expect(fresh.frame.stateId).not.toBe(next.frame.stateId);
    expect(fresh.frame.candidates.some(i=>i.action==='navigate')).toBe(true);

    expect(await mcp.call('tools/call',{name:'propose_navigation',arguments:clean})).toMatchObject({
      result:{isError:true,content:[{text:'lab-stale-observation'}]}});
  }finally{await mcp.close();}
},35000);
