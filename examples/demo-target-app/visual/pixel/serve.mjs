// @ts-check
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { fixtureDigest } from './context.mjs';
const port=Number(process.argv[2]??0);
if (!Number.isInteger(port)||port<0||port>65535) throw new Error('无效端口');
const entries=new Map([['/',['index.html','text/html; charset=utf-8']],['/pixel.css',['pixel.css','text/css; charset=utf-8']]]);
const server=createServer((req,res)=>{
  const entry=req.method==='GET'?entries.get(req.url??''):undefined;
  if (!entry?.[0]||!entry[1]) {res.writeHead(404);res.end();return;}
  res.writeHead(200,{'content-type':entry[1],'cache-control':'no-store','x-content-type-options':'nosniff','x-testops-pixel-fixture':fixtureDigest,'content-security-policy':"default-src 'none'; style-src 'self'; script-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"});res.end(readFileSync(new URL('./site/'+entry[0],import.meta.url)));
});
server.listen(port,'127.0.0.1',()=>{ const address=server.address(); if (!address || typeof address==='string') throw new Error('未取得端口'); console.log(JSON.stringify({event:'ready',url:'http://127.0.0.1:'+address.port})); });
