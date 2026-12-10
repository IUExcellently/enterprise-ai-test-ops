import {createServer,type RequestListener} from 'node:http';
import {once} from 'node:events';
import {expect,it} from 'vitest';
import {createScenarioTransport} from './web-scenario-transport.js';

async function probe(handler:RequestListener,run:(origin:string)=>Promise<void>){
  const server=createServer(handler);server.listen(0,'127.0.0.1');await once(server,'listening');
  const a=server.address();if(!a||typeof a==='string')throw Error();
  try{await run('http://127.0.0.1:'+a.port);}finally{const closed=once(server,'close');server.close();server.closeAllConnections();await closed;}
}
function options(origin:string){return {origin,routes:[{method:'GET' as const,path:'/sample?i=1',redirect:null},
  {method:'POST' as const,path:'/save',redirect:'/sample?i=1',allowedBodies:['name=test']}],
  ownsListener:()=>true,maxRequests:2,maxPostRequests:1,maxRequestBytes:32,maxResponseBytes:100,timeoutMs:1000};}
function input(origin:string,post=false){return {method:post?'POST' as const:'GET' as const,url:origin+(post?'/save':'/sample?i=1'),
  body:post?'name=test':null,signal:new AbortController().signal};}
it('限定写入只发送一次，返回相对跳转但不跟随；浏览器的下一次读取单独扣费',async()=>{
  let calls=0;
  await probe((req,res)=>{calls++;expect(req.headers.cookie).toBeUndefined();expect(req.headers.authorization).toBeUndefined();
    if(req.method==='POST'){let b='';req.on('data',c=>{b+=c;});req.on('end',()=>{expect(b).toBe('name=test');expect(req.headers.origin).toBe('http://'+req.headers.host);res.writeHead(303,{location:'/sample?i=1'});res.end();});}
    else{res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end('<p>ok</p>');}
  },async origin=>{const t=createScenarioTransport(options(origin));
    expect(await t.exchange(input(origin,true))).toEqual({status:303,location:'/sample?i=1'});expect(calls).toBe(1);
    expect(await t.exchange(input(origin))).toEqual({status:200,html:'<p>ok</p>'});
    await expect(t.exchange(input(origin))).rejects.toThrow();expect(t.stats()).toMatchObject({requests:2,postRequests:1});expect(calls).toBe(2);
  });
});
it.each(['owner','body','path','origin','abort'])('拒绝未授权的 %s 时未发送数据且实例不可复用',async mode=>{
  let calls=0;await probe((_req,res)=>{calls++;res.end();},async origin=>{
    const o=options(origin);o.ownsListener=()=>mode!=='owner';const t=createScenarioTransport(o),i=input(origin,true);
    if(mode==='body')i.body='name=other';if(mode==='path')i.url+='?x=1';if(mode==='origin')i.url=origin.replace('127.0.0.1','localhost')+'/save';
    if(mode==='abort')i.signal=AbortSignal.abort();
    await expect(t.exchange(i)).rejects.toThrow('scenario-exchange-denied');await expect(t.exchange(input(origin))).rejects.toThrow();
    expect(t.stats().requests).toBe(0);expect(calls).toBe(0);
  });
});
it.each(['redirect','too-large','timeout','closed','cookie'])('写入已发出后遇到 %s 一律登记结果不明且不得重试',async mode=>{
  let calls=0;await probe((req,res)=>{calls++;if(mode==='closed'){req.socket.destroy();return;}if(mode==='timeout')return;
    res.writeHead(303,{location:mode==='redirect'?'/other':'/sample?i=1',...(mode==='cookie'?{'set-cookie':'sample=1'}:{})});
    res.end(mode==='too-large'?'x'.repeat(110):'');
  },async origin=>{const o=options(origin);o.timeoutMs=mode==='timeout'?150:1000;const t=createScenarioTransport(o);
    await expect(t.exchange(input(origin,true))).rejects.toThrow('post-outcome-unknown');await expect(t.exchange(input(origin,true))).rejects.toThrow('post-outcome-unknown');
    expect(calls).toBe(1);expect(t.stats().terminal).toBe('post-outcome-unknown');
  });
});
