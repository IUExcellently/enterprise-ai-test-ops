import type {PersonnelFrame} from '../../adapters/playwright/synthetic-personnel-session.js';
import type {SessionFrame} from '../../adapters/playwright/synthetic-bounded-option.js';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { expect,it } from 'vitest';

const cli=fileURLToPath(new URL('../../../bin/testops.js',import.meta.url));
const server=fileURLToPath(new URL('../../../dist/interfaces/mcp/explorer-lab.js',import.meta.url));
function wire(mode='--synthetic-only'){
  const child=spawn(process.execPath,[server,mode],{stdio:['pipe','pipe','pipe']});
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

it.skipIf(process.platform!=='darwin'||process.env.TESTOPS_PROJECT_PAGE_PROBE!=='1')('独立 stdio 在已核验合成表单选择一次真实选项；旧快照不重放',async()=>{
  const mcp=wire('--synthetic-option-only');
  try{
    await mcp.start();
    const tool=(name:string,args:object={})=>mcp.call('tools/call',{name,arguments:args});
    const body=(r:Record<string,unknown>)=>JSON.parse((r.result as {content:[{text:string}]}).content[0].text) as Record<string,unknown>;
    expect(await mcp.call('tools/list')).toMatchObject({result:{tools:[{name:'observe_option'},{name:'choose_observed_option'}]}});
    expect(await tool('observe_option',{url:'https://example.invalid'})).toMatchObject({result:{isError:true}});
    const first=body(await tool('observe_option'));
    expect(first).toMatchObject({controlLabel:'交接方式',optionLabel:'配送',fieldLabel:'配送地点',visible:false,required:false,formal:false});
    const ticket=first.ticket as Record<string,string>;
    expect(await tool('choose_observed_option',{...ticket,sessionId:'different'})).toMatchObject({result:{isError:true}});
    const [one,two]=await Promise.all([tool('choose_observed_option',ticket),tool('choose_observed_option',ticket)]);
    expect(two).toMatchObject({result:{isError:true}});
    expect(body(one)).toMatchObject({sessionId:ticket.sessionId,httpRequests:1,browserNetworkRequests:0,formal:false,closed:true,
      observations:[{observationId:ticket.observationId,isVisible:false,required:false},{isVisible:true,required:true}],
      transitions:[{from:ticket.observationId,optionLabel:'配送'}]});
    expect(await tool('choose_observed_option',ticket)).toMatchObject({result:{isError:true}});
  }finally{await mcp.close();}
},30000);

it.skipIf(process.platform!=='darwin'||process.env.TESTOPS_PROJECT_PAGE_PROBE!=='1')('独立 stdio 在固定内存页面连续选择、回退；旧票据、超预算及任意地址均拒绝',async()=>{
  const mcp=wire('--synthetic-session-only');
  try{
    await mcp.start();
    const tool=(name:string,args:object={})=>mcp.call('tools/call',{name,arguments:args});
    const frame=(r:Record<string,unknown>)=>JSON.parse((r.result as {content:[{text:string}]}).content[0].text) as SessionFrame;
    expect(await tool('observe_option',{url:'https://example.invalid'})).toMatchObject({result:{isError:true}});
    const a=frame(await tool('observe_option'));
    expect(a).toMatchObject({generation:0,remaining:3,selectedLabel:'自取',visible:false,transitions:[]});
    const choose=(t:object)=>tool('choose_observed_option',t);
    expect(await choose({...a.ticket,sessionId:'other'})).toMatchObject({result:{isError:true}});
    const [one,duplicate]=await Promise.all([choose(a.ticket!),choose(a.ticket!)]);
    expect(duplicate).toMatchObject({result:{isError:true}});
    const b=frame(one);
    expect(b).toMatchObject({generation:1,remaining:2,visible:true,required:true,selectedLabel:'配送'});
    const c=frame(await choose(b.ticket!));
    expect(c).toMatchObject({stateId:a.stateId,generation:2,visible:false,required:false,selectedLabel:'自取'});
    expect(c.observationId).not.toBe(a.observationId);
    expect(await choose(a.ticket!)).toMatchObject({result:{isError:true}});
    const d=frame(await choose(c.ticket!));
    expect(d).toMatchObject({generation:3,remaining:0,ticket:null,networkRequests:0,formal:false,executedTest:false,transitions:[
      {from:a.observationId,to:b.observationId},{from:b.observationId,to:c.observationId},{from:c.observationId} ]});
    expect(await choose(c.ticket!)).toMatchObject({result:{isError:true,content:[{text:'lab-budget-exhausted'}]}});
  }finally{await mcp.close();}
},40000);

it.skipIf(process.platform!=='darwin'||process.env.TESTOPS_PROJECT_PAGE_PROBE!=='1')('构建后 stdio 人员候选：真实分支检索、失效、回退与预算耗尽',async()=>{
  const mcp=wire('--synthetic-personnel-only');
  try{
    await mcp.start();
    const list=await mcp.call('tools/list');
    expect((list.result as {tools:{name:string}[]}).tools.map(t=>t.name)).toEqual(['observe_personnel','choose_personnel_candidate']);
    const call=(name:string,args:object={})=>mcp.call('tools/call',{name,arguments:args});
    const frame=(r:Record<string,unknown>)=>JSON.parse((r.result as {content:[{text:string}]}).content[0].text) as PersonnelFrame;
    let current=frame(await call('observe_personnel'));
    const ticket=current.candidates.find(c=>c.label==='无匹配')!.ticket;
    expect(await call('choose_personnel_candidate',{...ticket,value:'任意输入'})).toMatchObject({result:{isError:true}});
    const counts=[current.results.length];
    for(const label of ['无匹配','清空查询','合成甲','清空查询']){
      current=frame(await call('choose_personnel_candidate',current.candidates.find(c=>c.label===label)!.ticket));
      counts.push(current.results.length);
    }
    expect(counts).toEqual([3,0,3,1,3]);
    expect(current).toMatchObject({networkRequests:0,remaining:0,formal:false});
    expect(await call('choose_personnel_candidate',ticket)).toMatchObject({result:{isError:true}});
  }finally{await mcp.close();}
},40000);

it.skipIf(process.platform!=='darwin'||process.env.TESTOPS_PROJECT_PAGE_PROBE!=='1')('统一 MCP：只能从同一当前工单观察选取候选，不接受任意目标',async()=>{
  const mcp=wire('--synthetic-unified-only');
  try{
    await mcp.start();
    expect(await mcp.call('tools/list')).toMatchObject({result:{tools:[{name:'read_checkpoint'},{name:'observe_candidates'},{name:'choose_candidate'}]}});
    const tool=(name:string,args:object)=>mcp.call('tools/call',{name,arguments:args});
    expect(await tool('observe_candidates',{target:'https://example.invalid'})).toMatchObject({result:{isError:true}});
    const read=(r:Record<string,unknown>)=>JSON.parse((r.result as {content:[{text:string}]}).content[0].text) as {stateId:string;candidates:{candidateId:string}[]};
    const first=read(await tool('observe_candidates',{target:'workorder'}));
    const input={candidateId:first.candidates[0]!.candidateId};
    expect(read(await tool('choose_candidate',input)).stateId).toBe('detail');
    expect(await tool('choose_candidate',input)).toMatchObject({result:{isError:true}});
  }finally{await mcp.close();}
},30000);
