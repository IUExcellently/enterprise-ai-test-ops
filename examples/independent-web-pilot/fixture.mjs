// 纯协议夹具；轮次由评估者本地选择，请求不能改变它。不持久化表单或身份。
import { createServer } from 'node:http';

/**
 * @param {string} mode
 * @param {string|undefined} method
 * @param {string|undefined} path
 * @param {string} [body]
 * @returns {{status:number,headers:Record<string,string>,body:string}}
 */
export function profileResponse(mode, method, path, body = '') {
  if (!['normal', 'fault', 'recovery'].includes(mode)) throw new Error('未知夹具模式');
  /** @param {number} status */
  const deny = status => ({ status, headers: { 'content-type': 'text/plain' }, body: '' });
  if (path !== '/profile') return deny(404);
  if (method !== 'GET' && method !== 'POST') return deny(405);
  if (typeof body !== 'string' || (method === 'GET' ? body !== '' : !/^nick=A{0,16}$/.test(body) || body.trimEnd() !== body)) return deny(400);
  const message = method === 'GET' ? 'Ready' : mode === 'fault' || body === 'nick=' ? 'Required' : 'Saved';
  return { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'x-testops-synthetic': 'form-v1' },
    body: '<!doctype html><html lang="en"><title>Profile</title><form method="post"><label>Display name<input name="nick" maxlength="16"></label><button>Save</button></form><output role="status">' + message + '</output></html>' };
}

// 仅供经授权的执行入口显式调用；导入此模块不监听端口。
/** @param {string} mode @param {number} port */
export function startProfileFixture(mode, port) {
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !['normal','fault','recovery'].includes(mode)) throw new Error('必须指定模式与端口');
  const server = createServer({requestTimeout: 3000, headersTimeout: 3000}, (req, res) => {
    let n = 0;
    /** @type {Buffer[]} */
    const chunks = [];
    req.on('error', () => res.destroy());
    req.on('data', (/** @type {Buffer} */ chunk) => { n += chunk.length; if (n <= 21) chunks.push(chunk); else req.destroy(); });
    req.on('end', () => {
      const r = profileResponse(mode, req.method, req.url, Buffer.concat(chunks).toString('utf8'));
      res.writeHead(r.status, r.headers); res.end(r.body);
    });
  });
  return server.listen(port, '127.0.0.1');
}
