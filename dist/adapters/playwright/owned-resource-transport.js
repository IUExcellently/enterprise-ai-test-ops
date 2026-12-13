import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
/** 仅固定第一方演示源；没有目标 URL、代理、文件或 JS 输入。 */
const resources = [
    ['/', 'text/html; charset=utf-8', '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/style.css"><main><button type="button">查看状态</button><output></output></main><script src="/app.js" defer></script>'],
    ['/style.css', 'text/css; charset=utf-8', 'main { display: grid; gap: 8px }'],
    ['/app.js', 'text/javascript; charset=utf-8', "document.querySelector('button').addEventListener('click',async()=>{const r=await fetch('/state.json');document.querySelector('output').textContent=(await r.json()).label})"],
    ['/state.json', 'application/json; charset=utf-8', '{"label":"已就绪"}'],
];
const sha = (b) => createHash('sha256').update(b).digest('hex');
// 用固定 Node 子程序通过单一套接字目的取件；不根据响应内容、重定向或页面请求扩展源。
const client = `
const http=require('node:http'), crypto=require('node:crypto');
const [port,encoded]=process.argv.slice(1), manifest=JSON.parse(encoded);
const token=require('node:fs').readFileSync(0,'utf8');
let size=0; const receipts=[];
async function take(m) {
  return new Promise((resolve,reject)=>{
    const req=http.get({host:'127.0.0.1',port:Number(port),path:m.path,agent:false,
      headers:{'x-session':token},timeout:1100},res=>{
      if(res.statusCode!==200||res.headers.location||res.headers['content-type']!==m.type||
        res.headers['content-length']!==String(m.size)){res.destroy();reject(Error('metadata'));return}
      let bytes=0;const hash=crypto.createHash('sha256');
      res.on('data',b=>{bytes+=b.length;size+=b.length;if(bytes>m.size||size>2048){req.destroy(Error('size'));return}hash.update(b)});
      res.on('error',reject);
      res.on('end',()=>{const digest=hash.digest('hex');if(bytes!==m.size||digest!==m.digest)reject(Error('integrity'));else resolve({path:m.path,size:bytes,digest})});
    });
    req.on('timeout',()=>req.destroy(Error('timeout')));req.on('error',reject);
  });
}
(async()=>{if(manifest.length!==4)throw Error('count');for(const m of manifest)receipts.push(await take(m));console.log(JSON.stringify(receipts))})().catch(()=>{process.exitCode=1});
`;
/** 返回中介实际接收的回执，不推断浏览器执行、文件隔离或用户批准。 */
export async function probeOwnedResourceTransport() {
    if (arguments.length)
        throw Error('不接受外部目标、资源或参数');
    const common = { browserStarted: false, browserRequests: 0, browserIsolation: 'unverified', productionHttp: 'blocked', formalExecution: false };
    if (process.platform !== 'darwin')
        return { ...common, status: 'unsupported' };
    const token = randomBytes(32).toString('hex'), seen = new Set();
    const manifest = resources.map(([path, type, body]) => ({ path, type, size: Buffer.byteLength(body), digest: sha(body) }));
    let requests = 0, sent = 0;
    const service = createServer((req, res) => {
        requests++;
        const i = resources.findIndex(([path]) => req.url === path), row = resources[i], m = manifest[i];
        if (!row || !m || req.method !== 'GET' || req.headers['x-session'] !== token || seen.has(m.path) || requests > 4 || sent + m.size > 2048) {
            res.writeHead(403);
            res.end();
            return;
        }
        seen.add(m.path);
        sent += m.size;
        res.writeHead(200, { 'content-type': m.type, 'content-length': m.size, 'cache-control': 'no-store' });
        res.end(row[2]);
    });
    try {
        await new Promise((r, j) => { service.once('error', j); service.listen(0, '127.0.0.1', r); });
        const address = service.address();
        if (!address || typeof address === 'string')
            throw Error('address');
        const profile = '(version 1)(allow default)(deny network*)(allow network-outbound (remote ip "localhost:' + address.port + '"))';
        const stdout = await new Promise((resolve, reject) => {
            const child = execFile('/usr/bin/sandbox-exec', ['-p', profile, process.execPath, '-e', client, String(address.port), JSON.stringify(manifest)], { timeout: 6500, killSignal: 'SIGKILL', env: { PATH: '/usr/bin:/bin' }, maxBuffer: 4096 }, (err, value) => err ? reject(Error('mediator-child-failed')) : resolve(value));
            child.stdin?.on('error', () => reject(Error('mediator-input-failed')));
            child.stdin?.end(token);
        });
        const receipts = JSON.parse(stdout), expected = manifest.map(({ path, size, digest }) => ({ path, size, digest }));
        if (JSON.stringify(receipts) !== JSON.stringify(expected) || requests !== 4 || seen.size !== 4)
            throw Error('receipt');
        return { ...common, status: 'verified', mediatorRequests: requests, totalBytes: sent, resources: expected };
    }
    finally {
        if (service.listening)
            await new Promise((resolve, reject) => { service.close(e => e ? reject(e) : resolve()); service.closeAllConnections(); });
    }
}
