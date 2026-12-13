import { createServer } from 'node:http';
import { once } from 'node:events';
import { describe, expect, it } from 'vitest';
import { defensiveCacheOperation, observeDefensiveCacheRuntime, readRegisteredDefensiveCache } from './defensive-cache-runtime.js';

describe('固定独立合成目标的缓存控制观察', () => {
  it('实际 GET 的响应头决定结果，不取回正文作为证据，也不跟随重定向', async () => {
    let header: string | undefined = 'private, no-store';
    let status = 200;
    const requests: string[] = [];
    const server = createServer((req, res) => {
      requests.push(req.method + ' ' + req.url);
      if (header !== undefined) res.setHeader('Cache-Control',header);
      if (status === 302) res.setHeader('Location','/never-follow');
      res.writeHead(status,{'Content-Type':'text/plain'});
      res.end('benign-test-body');
    });
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    try {
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('无本机端口');
      const origin = 'http://127.0.0.1:' + address.port;
      const result = await readRegisteredDefensiveCache(origin);
      expect(result).toMatchObject({status:'Passed',httpStatus:200,assertions:[
        {status:'Passed'}, {status:'Passed',reason:'storage-disabled'},
      ]});
      expect(JSON.stringify(result)).not.toContain('benign-test-body');
      header = undefined;
      expect(await readRegisteredDefensiveCache(origin)).toMatchObject({status:'Failed',
        assertions:[{status:'Passed'},{status:'Failed',reason:'missing-required-header'}]});
      header = 'private, no-store';
      expect((await readRegisteredDefensiveCache(origin)).status).toBe('Passed');
      status = 302;
      expect((await readRegisteredDefensiveCache(origin)).status).not.toBe('Passed');
      expect(() => readRegisteredDefensiveCache(origin,{timeoutMs:5001})).toThrow('invalid-timeout');
      expect((await readRegisteredDefensiveCache(origin,{signal:AbortSignal.abort()})).status).toBe('Blocked');
      expect(requests).toEqual(Array(4).fill('GET ' + defensiveCacheOperation.path));
    } finally {
      const closed = once(server,'close');
      server.close(); server.closeAllConnections(); await closed;
    }
  });
  it('未识别指令、异常响应和传输失败均不泄露原件或误放行', async () => {
    for (const read of [
      () => Promise.resolve({status:200,cacheControl:'opaque-marker'}),
      () => Promise.resolve({status:700,cacheControl:'opaque-marker'}),
      () => Promise.reject(new Error('opaque-marker')),
    ]) {
      const result = await observeDefensiveCacheRuntime(read);
      expect(result.status).toBe('Blocked');
      expect(JSON.stringify(result)).not.toContain('opaque-marker');
    }
  });
});
