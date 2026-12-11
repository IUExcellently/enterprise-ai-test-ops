// 本机合成目录服务：只读、精确静态清单、不记录载荷，不实现发送或任务端点。
import {createServer} from 'node:http';
import {readFileSync,readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {parseArgs} from 'node:util';

const {values:{port='0',mode='healthy'}}=parseArgs({options:{port:{type:'string'},mode:{type:'string'}}});
if(!/^(0|[1-9][0-9]{0,4})$/u.test(port)||Number(port)>65535||!['healthy','wrong-selection','restored'].includes(mode))throw new Error('无效的合成启动参数');
const root=fileURLToPath(new URL('./public/build/',import.meta.url));
const index=readFileSync(join(root,'index.html'));
const assets=new Map([['/',{type:'text/html; charset=utf-8',body:index}],['/market',{type:'text/html; charset=utf-8',body:index}]]);
for(const name of readdirSync(join(root,'assets'))){
  if(!/^[A-Za-z0-9_-]+\.(js|css)$/u.test(name))throw new Error('未知的构建资产');
  assets.set('/assets/'+name,{type:name.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8',body:readFileSync(join(root,'assets',name))});
}
const experts=[
  ['north','北风助手','办公','整理笔记','yes'],['south','南风助手','技术','核对信息','no'],
  ['west','西风助手','办公','安排日程','no'],['east','东风助手','技术','设备清单','yes']
].map(([id,name,domain,description,installed])=>({id,name,domain,description,installed:installed==='yes',selectionLabel:mode==='wrong-selection'&&id==='north'?'南风助手':name}));
const api=Buffer.from(JSON.stringify(experts));
let denied=0,apiReads=0;
const server=createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; object-src 'none'; form-action 'none'; frame-ancestors 'none'");
  const addr=server.address();
  if(!addr||typeof addr==='string'||req.headers.host!=='127.0.0.1:'+addr.port||req.method!=='GET'){denied++;res.writeHead(403).end();return;}
  if(req.url==='/api/experts'){apiReads++;res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'}).end(api);return;}
  const asset=assets.get(req.url??'');
  if(!asset){denied++;res.writeHead(404).end();return;}
  res.writeHead(200,{'Content-Type':asset.type}).end(asset.body);
});
server.requestTimeout=10000;server.headersTimeout=10000;server.keepAliveTimeout=1000;
server.listen(Number(port),'127.0.0.1',()=>{const addr=server.address();if(!addr||typeof addr==='string')throw new Error('无有效的环回地址');
  console.log(JSON.stringify({origin:'http://127.0.0.1:'+addr.port,port:addr.port,mode}));});
function close(){server.close(()=>{process.stderr.write(JSON.stringify({event:'closed',apiReads,denied})+'\n');});server.closeAllConnections();}
process.once('SIGTERM',close);process.once('SIGINT',close);
