import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { promisify } from 'node:util';
const exec = promisify(execFile);
// 仅运行编译时固定程序；两个端口均来自本次持有的服务器，不从调用方获取。
const client = `
const http=require('node:http');
const [approved,denied]=process.argv.slice(1).map(Number);
const get=(port)=>new Promise(resolve=>{
  const req=http.get({host:'127.0.0.1',port,path:'/fixture',agent:false,timeout:1500},res=>{
    let data='';res.setEncoding('utf8');res.on('data',s=>{data+=s;if(data.length>32)req.destroy()});
    res.on('end',()=>resolve(data));res.on('error',()=>resolve('error'));
  });
  req.on('timeout',()=>req.destroy());req.on('error',e=>resolve(e.code));
});
(async()=>{console.log(JSON.stringify([await get(approved),await get(denied),await get(approved)]))})()
`;
function fixture() {
    let attempts = 0, served = 0;
    const server = createServer((req, res) => {
        attempts++;
        if (req.method !== 'GET' || req.url !== '/fixture' || served !== 0) {
            res.writeHead(429);
            res.end('budget-denied');
            return;
        }
        served++;
        res.end('fixed-fixture');
    });
    return { server, stats: () => ({ attempts, served }) };
}
async function listen(f) {
    await new Promise((resolve, reject) => { f.server.once('error', reject); f.server.listen(0, '127.0.0.1', resolve); });
    const a = f.server.address();
    if (!a || typeof a === 'string')
        throw Error('fixture-address');
    return a.port;
}
async function close(f) {
    if (f.server.listening)
        await new Promise(resolve => { f.server.close(() => resolve()); f.server.closeAllConnections(); });
}
/** 单次工程探针：验证受信 Node 客户端的系统网络策略，不把结果继承给 Chrome。 */
export async function probeOwnedHttpBoundary() {
    if (arguments.length)
        throw Error('不接受目标或参数');
    const base = { browserStarted: false, browserHttp: 'blocked', filesystemIsolation: 'unverified', executionAuthorized: false };
    if (process.platform !== 'darwin')
        return { ...base, mediator: 'unsupported' };
    const approved = fixture(), denied = fixture();
    try {
        const port = await listen(approved), other = await listen(denied);
        const profile = '(version 1)(allow default)(deny network*)(allow network-outbound (remote ip "localhost:' + port + '"))';
        const { stdout } = await exec('/usr/bin/sandbox-exec', ['-p', profile, process.execPath, '-e', client, String(port), String(other)], { timeout: 6500, killSignal: 'SIGKILL', maxBuffer: 2048, env: { PATH: '/usr/bin:/bin' } });
        const replies = JSON.parse(stdout);
        const a = approved.stats(), d = denied.stats();
        const verified = Array.isArray(replies) && replies.length === 3 && replies[0] === 'fixed-fixture' && replies[1] === 'EPERM' && replies[2] === 'budget-denied' && a.attempts === 2 && a.served === 1 && d.attempts === 0;
        return { ...base, mediator: verified ? 'verified' : 'unverified', approved: a, denied: d };
    }
    catch {
        return { ...base, mediator: 'unavailable' };
    }
    finally {
        await Promise.all([close(approved), close(denied)]);
    }
}
