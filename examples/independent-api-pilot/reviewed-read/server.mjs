import {createServer} from 'node:http';
import {pathToFileURL} from 'node:url';

// 独立合成服务不接收测试目录、计划、预期、账号或秘密。只有缓存标头随测试对照切换。
/** @param {string | undefined} mode */
export function createReviewedReadFixture(mode) {
  if (!mode || !['normal', 'missing-header', 'restored'].includes(mode)) throw Error('未知的合成对照');
  const hits = {cache:0, list:0, detail:0};
  const server = createServer({maxHeaderSize:2048, requestTimeout:5000}, (req, res) => {
    if (req.method !== 'GET') {res.writeHead(405);res.end();return;}
    if (req.url === '/synthetic/cache-policy') {
      hits.cache++;
      res.writeHead(200, mode==='missing-header'?{}:{'Cache-Control':'private, no-store'});
      res.end();
    } else if (req.url === '/synthetic/catalog') {
      hits.list++;
      res.writeHead(200, {'Content-Type':'application/json'});
      res.end('{"featured":"sample"}');
    } else if (req.url === '/synthetic/items/sample') {
      hits.detail++;
      res.writeHead(200, {'Content-Type':'application/json'});
      res.end('{"available":true}');
    } else {res.writeHead(404);res.end();}
  });
  return {server, hits:()=>({...hits})};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const {server} = createReviewedReadFixture(process.argv[2]);
  // 仅监听回环临时端口；操作者负责在单次验收后结束进程。
  server.listen(0, '127.0.0.1', ()=>{
    const addr=server.address();
    if(!addr||typeof addr==='string'||addr.address!=='127.0.0.1')throw Error('合成服务未绑定回环');
    process.stdout.write(JSON.stringify({port:addr.port})+'\n');
  });
  const stop = ()=>{server.close();server.closeAllConnections();};
  process.once('SIGTERM',stop);
  process.once('SIGINT',stop);
}
