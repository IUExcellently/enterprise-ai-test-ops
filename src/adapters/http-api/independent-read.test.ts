import { createServer } from 'node:http';
import { createServer as tlsServer } from 'node:https';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createIndependentReadTransport as transport } from './independent-read.js';

type Server = ReturnType<typeof createServer> | ReturnType<typeof tlsServer>;
async function start(server: Server) {
  await new Promise<void>((resolve,reject) => { server.once('error', reject); server.listen(0,'127.0.0.1',resolve); });
  const address = server.address(); if (!address || typeof address === 'string') throw new Error('端口不可用');
  return address.port;
}
async function stop(server: Server) {
  await new Promise<void>((resolve,reject) => { server.close(e => e ? reject(e) : resolve()); server.closeAllConnections(); });
}
const config = { operations:[{id:'item',method:'GET',path:'/items/a'}] as const, maxRequests:1,timeoutMs:2000,maxBytes:500 };
it('未登记路径、非规范 Origin 及预先取消的计划在建连前阻断', async()=>{
  const origin='http://127.0.0.1:23456';
  expect(()=>transport({...config,origin:'http://localhost:23456'})).toThrow('config');
  expect(()=>transport({...config,origin,operations:[{id:'a',path:'/items/../x',method:'GET'}]})).toThrow('operation');
  const t=transport({...config,origin});
  await expect(t.read('unknown')).rejects.toThrow('admission');
  await expect(t.read('item',AbortSignal.abort())).rejects.toThrow('cancelled');
});

describe.skipIf(process.env.TESTOPS_INDEPENDENT_HTTP_SMOKE !== '1')('只在显式工程验证中打开回环监听',()=>{
it('目标独立于目录和预期：仅已登记路径能发请求，真实数据由服务决定', async () => {
  const hits:string[] = [];
  const server = createServer((req,res) => {hits.push(req.method + ' ' + req.url); res.setHeader('Content-Type','application/json'); res.end('{"open":false}');});
  const port = await start(server);
  try {
    const t = transport({...config,origin:'http://127.0.0.1:'+port});
    await expect(t.read('/another')).rejects.toThrow('admission');
    expect(await t.read('item')).toEqual({status:200,bytes:14,cacheControl:null,json:{open:false}});
    await expect(t.read('item')).rejects.toThrow('admission');
    expect(hits).toEqual(['GET /items/a']);
  } finally { await stop(server); }
});
it('真实 Header 模式丢弃正文、拒绝重复值且不跟随跳转', async () => {
  let calls=0;
  const server=createServer((_req,res)=>{
    calls++;
    if(calls===1) res.setHeader('Cache-Control','no-store');
    if(calls===2) res.setHeader('Cache-Control',['private','no-store']);
    if(calls===3){res.statusCode=302;res.setHeader('Location','/other');}
    res.end('synthetic');
  });const port=await start(server);
  try{
    const open=()=>transport({...config,origin:'http://127.0.0.1:'+port,operations:[{id:'item',path:'/items/a',method:'GET',response:'headers-only'}]});
    expect(await open().read('item')).toEqual({status:200,cacheControl:'no-store',json:null,bytes:9});
    await expect(open().read('item')).rejects.toThrow('header');
    await expect(open().read('item')).rejects.toThrow('status');
    expect(calls).toBe(3);
  }finally{await stop(server);}
});
it('预算超限后不再发送，对无效目录及目标先拒绝',async()=>{
  let calls=0;
  const server=createServer((_req,res)=>{calls++;res.setHeader('Content-Type','application/json');res.end('1234');});
  const port=await start(server);const origin='http://127.0.0.1:'+port;
  try{
    expect(()=>transport({...config,origin:'http://localhost:'+port})).toThrow();
    expect(()=>transport({...config,origin,operations:[{id:'item',method:'GET',path:'/items/..'}]})).toThrow();
    const t=transport({...config,origin,maxBytes:3,maxRequests:2});
    await expect(t.read('item')).rejects.toThrow('bytes');
    await expect(t.read('item')).rejects.toThrow('admission');expect(calls).toBe(1);
  }finally{await stop(server);}
});
it('独立 HTTPS 服务通过临时专用证书和 IP 身份校验；不信任的证书不发送 HTTP 请求',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'testops-read-tls-'));
  try{
    for(const name of ['server','other']){
      execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=synthetic-only',
        '-addext','subjectAltName=IP:127.0.0.1','-keyout',join(dir,name+'.key'),'-out',join(dir,name+'.crt')],{stdio:'ignore',timeout:10000});
    }
    const caPem=await readFile(join(dir,'server.crt'),'utf8');let hits=0;
    const server=tlsServer({key:await readFile(join(dir,'server.key')),cert:caPem},(_req,res)=>{hits++;res.setHeader('cache-control','no-store');res.end();});
    const port=await start(server);const origin='https://127.0.0.1:'+port, operations=[{id:'meta',method:'HEAD',path:'/meta'}] as const;
    try{
      expect(await transport({...config,origin,operations,caPem}).read('meta')).toEqual({status:200,cacheControl:'no-store',bytes:0,json:null});
      await expect(transport({...config,origin,operations,caPem:await readFile(join(dir,'other.crt'),'utf8')}).read('meta')).rejects.toThrow('connection');
      expect(hits).toBe(1);
    }finally{await stop(server);}
  }finally{await rm(dir,{recursive:true,force:true});}
});

it('在途取消后关闭请求，整次传输不可继续', async()=>{
  const ctrl=new AbortController();
  const server=createServer((_req,res)=>{res.writeHead(200,{'content-type':'application/json'});res.write('[');ctrl.abort();});
  const port=await start(server);
  try {
    const t=transport({...config,origin:'http://127.0.0.1:'+port,maxRequests:2,signal:ctrl.signal});
    await expect(t.read('item')).rejects.toThrow('cancelled');
    await expect(t.read('item')).rejects.toThrow('cancelled');
  }finally{await stop(server);}
});
});
