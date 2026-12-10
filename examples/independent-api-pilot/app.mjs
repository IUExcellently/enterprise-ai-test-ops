// @ts-check
import { createServer } from 'node:http';

// 仅供本机合成验收；阶段切换不暴露为网络接口。
export async function startPilotFixture() {
  let variant = 'normal';
  /** @type {string[]} */
  const requests = [];
  const server = createServer((req, res) => {
    const known = ['/api/returns/summary', '/api/catalog/policy'].includes(req.url ?? '');
    const ok = known && req.method === 'GET';
    requests.push(ok ? 'GET ' + req.url : 'rejected');
    res.writeHead(ok ? 200 : known ? 405 : 404, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...(known && !ok ? { allow: 'GET' } : {}),
    });
    /** @type {Record<string,string|boolean|number>} */
    const body = !ok ? { error: 'rejected' } : req.url === '/api/catalog/policy'
      ? { canReturn: true } : { pendingReturns: variant === 'fault' ? 1 : 0 };
    if (ok) body.internalNote = 'fixture-private-note-must-not-leak';
    res.end(JSON.stringify(body));
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => { server.off('error', reject); resolve(undefined); });
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('无法确认合成应用环回端口');
  /** @type {Promise<void>|undefined} */
  let closing;
  return {
    target: 'http://127.0.0.1:' + address.port + '/',
    /** @param {string} next */
    setVariant(next) {
      if (!['normal', 'fault', 'recovered'].includes(next)) throw new TypeError('未知夹具阶段');
      variant = next;
    },
    traffic: () => [...requests],
    stop() {
      return closing ??= new Promise((resolve, reject) => {
        server.close(err => err ? reject(err) : resolve());
        server.closeAllConnections();
      });
    },
  };
}
