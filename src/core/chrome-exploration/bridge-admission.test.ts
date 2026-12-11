import {createHash} from 'node:crypto';
import {expect,it} from 'vitest';
import {prepareChromeExplorationConfig} from './index.js';
import {inspectChromeMcpBridge} from './bridge-admission.js';

const bytes=Buffer.from('合成包，仅用于比较字节');
const pin={version:'1.0.0',integrity:'sha512-'+createHash('sha512').update(bytes).digest('base64')};
const config=prepareChromeExplorationConfig(pin);
const tools=['inspect_control','propose_navigation','observe_structure'];
const inspect=(inventory:unknown)=>inspectChromeMcpBridge(pin,config,bytes,inventory);

it('摘要和工具名全部匹配也不连接、不授权、不声称能执行',()=>{
  expect(inspect({version:1,exposure:'mediated',tools})).toMatchObject({status:'pending-runtime-verification',executable:false,connected:false,authorization:'none',artifact:{status:'archive-bytes-match'}});
  expect(()=>inspectChromeMcpBridge(pin,config,Buffer.from('不同字节'),{})).toThrow();
});
it.each(['evaluate_script','list_network_requests','get_console_message','read_storage','connect_cdp','arbitrary'])('阻断附加工具 %s，不回显外部数据',name=>{
  const out=inspect({version:1,exposure:'mediated',tools:[...tools,name]});
  expect(out.status).toBe('blocked');expect(JSON.stringify(out)).not.toContain(name);
});
it('直接宿主、缺项、重复项和额外配置都不准入',()=>{
  for(const inv of [{version:1,exposure:'direct',tools},{version:1,exposure:'mediated',tools:[]},{version:1,exposure:'mediated',tools:[...tools,tools[0]]},{version:1,exposure:'mediated',tools,endpoint:'ignored'}]){
    expect(inspect(inv)).toMatchObject({status:'blocked',started:false,executable:false});
  }
});
