// @ts-check
// 示例应用服务端的进程内测试：不需要浏览器，进入 npm run verify。
import { spawn, spawnSync } from 'node:child_process';
import { createConnection } from 'node:net';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Script } from 'node:vm';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, loadPublicAssets, MAX_BODY_BYTES } from './app.mjs';
import { createDefectSet, loadCatalogIds, referencedDefectIds, renderVariant, UnknownDefectError } from './defects.mjs';
import { ACCOUNTS } from './seed.mjs';

/** @typedef {{ id: number, name: string, email: string, role: string, status: string, password?: string }} PublicUser */
/** 测试只读取自己断言的字段，因此把响应体收窄为全部可能字段的合集。 */
/** @typedef {{ user: PublicUser, items: PublicUser[], total: number, errors: Record<string, string>, error: string, message: string }} Body */

const TOKEN = 'unit-test-control-token';

/** JSON.parse 的结果先当作 unknown，再在使用处收窄。 @param {string} text @returns {unknown} */
const parseJson = (text) => JSON.parse(text);
const MAIN = fileURLToPath(new URL('./main.mjs', import.meta.url));
/** @type {(() => Promise<void>)[]} */
const cleanups = [];
afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()?.();
});

/**
 * 在随机端口启动一个应用实例。
 * @param {string[]} [defectIds]
 * @param {{ latencyMs?: number, unavailableListRequests?: number }} [opts]
 */
async function start(defectIds = [], opts = {}) {
  const { server } = createApp({ defects: createDefectSet(defectIds), controlToken: TOKEN, ...opts });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
  const address = server.address();
  const base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
  cleanups.push(() => new Promise((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }));
  /**
   * @param {string} method @param {string} path @param {unknown} [body] @param {string} [cookie]
   * @param {Record<string, string>} [headers]
   */
  const call = async (method, path, body, cookie, headers = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(cookie ? { cookie } : {}), ...headers },
      ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    });
    const text = await res.text();
    /** @type {Body} */
    let data;
    try {
      data = /** @type {Body} */ (text ? parseJson(text) : {});
    } catch {
      data = /** @type {Body} */ ({});
    }
    return { status: res.status, data, setCookie: res.headers.get('set-cookie') ?? '', headers: res.headers };
  };
  /** @param {keyof typeof ACCOUNTS} who */
  const login = async (who) => {
    const r = await call('POST', '/api/login', ACCOUNTS[who]);
    expect(r.status).toBe(200);
    return r.setCookie.split(';')[0] ?? '';
  };
  return { base, call, login };
}

describe('示例应用：业务行为（正常模式）', () => {
  it('正常登录返回用户信息并设置 HttpOnly 会话', async () => {
    const app = await start();
    const r = await app.call('POST', '/api/login', ACCOUNTS.admin);
    expect(r.status).toBe(200);
    expect(r.data.user.name).toBe('Alice Admin');
    expect(r.data.user.password).toBeUndefined();
    expect(r.setCookie).toMatch(/HttpOnly/);
    expect(r.setCookie).toMatch(/SameSite=Strict/);
  });

  it('密码大小写变体被拒绝', async () => {
    const app = await start();
    expect((await app.call('POST', '/api/login', { username: 'admin', password: ACCOUNTS.admin.password.toUpperCase() })).status).toBe(401);
  });

  it('连续 3 次输错后锁定，正确密码也被拒绝', async () => {
    const app = await start();
    const wrong = { username: 'manager', password: 'wrong' };
    expect((await app.call('POST', '/api/login', wrong)).status).toBe(401);
    expect((await app.call('POST', '/api/login', wrong)).status).toBe(401);
    expect((await app.call('POST', '/api/login', wrong)).status).toBe(423);
    const r = await app.call('POST', '/api/login', ACCOUNTS.manager);
    expect(r.status).toBe(423);
    expect(r.data.message).toContain('锁定');
  });

  it('已停用账号不能登录', async () => {
    const app = await start();
    const r = await app.call('POST', '/api/login', ACCOUNTS.disabled);
    expect(r.status).toBe(403);
    expect(r.data.error).toBe('disabled');
  });

  it('未登录访问接口返回 401', async () => {
    const app = await start();
    expect((await app.call('GET', '/api/users')).status).toBe(401);
  });

  it('分页每页 5 条，第 2 页从第 6 个用户开始且不重叠', async () => {
    const app = await start();
    const c = await app.login('admin');
    const p1 = await app.call('GET', '/api/users?page=1', undefined, c);
    const p2 = await app.call('GET', '/api/users?page=2', undefined, c);
    expect(p1.data.total).toBe(23);
    expect(p1.data.items.map((u) => u.id)).toEqual([1, 2, 3, 4, 5]);
    expect(p2.data.items.map((u) => u.id)).toEqual([6, 7, 8, 9, 10]);
    expect((await app.call('GET', '/api/users?page=0', undefined, c)).status).toBe(400);
    expect((await app.call('GET', '/api/users?page=abc', undefined, c)).status).toBe(400);
  });

  it('查询忽略大小写与首尾空白', async () => {
    const app = await start();
    const c = await app.login('viewer');
    const r = await app.call('GET', `/api/users?q=${encodeURIComponent('  FIONA ')}`, undefined, c);
    expect(r.data.items.map((u) => u.name)).toEqual(['Fiona Clark']);
  });

  it('新建用户：校验错误、重复邮箱与成功', async () => {
    const app = await start();
    const c = await app.login('admin');
    const bad = await app.call('POST', '/api/users', { name: ' ', email: 'user@example', role: 'root' }, c);
    expect(bad.status).toBe(400);
    expect(Object.keys(bad.data.errors).sort()).toEqual(['email', 'name', 'role']);
    const dup = await app.call('POST', '/api/users', { name: 'X', email: 'ALICE.admin@demo.test', role: 'viewer' }, c);
    expect(dup.data.errors.email).toBe('邮箱已被使用');
    const ok = await app.call('POST', '/api/users', { name: 'New User', email: 'new.user@demo.test', role: 'viewer' }, c);
    expect(ok.status).toBe(201);
    expect((await app.call('GET', '/api/users?q=new.user', undefined, c)).data.total).toBe(1);
  });

  it('viewer 调用新建接口返回 403，数据不变', async () => {
    const app = await start();
    const c = await app.login('viewer');
    const r = await app.call('POST', '/api/users', { name: 'V', email: 'v.user@demo.test', role: 'viewer' }, c);
    expect(r.status).toBe(403);
    expect((await app.call('GET', '/api/users', undefined, c)).data.total).toBe(23);
  });

  it('状态流转：manager 可停用与启用，viewer 不可，不能改自己，不能重复切换', async () => {
    const app = await start();
    const m = await app.login('manager');
    expect((await app.call('POST', '/api/users/6/status', { status: 'disabled' }, m)).data.user.status).toBe('disabled');
    expect((await app.call('POST', '/api/users/6/status', { status: 'disabled' }, m)).status).toBe(409);
    expect((await app.call('POST', '/api/users/6/status', { status: 'active' }, m)).status).toBe(200);
    expect((await app.call('POST', '/api/users/2/status', { status: 'disabled' }, m)).status).toBe(400);
    expect((await app.call('POST', '/api/users/6/status', { status: 'deleted' }, m)).status).toBe(400);
    expect((await app.call('POST', '/api/users/999/status', { status: 'active' }, m)).status).toBe(404);
    const v = await app.login('viewer');
    expect((await app.call('POST', '/api/users/6/status', { status: 'disabled' }, v)).status).toBe(403);
  });
});

describe('示例应用：重置与异常控制', () => {
  it('携带正确令牌重置后数据恢复、会话失效、锁定清除', async () => {
    const app = await start();
    const c = await app.login('admin');
    await app.call('POST', '/api/users', { name: 'Tmp', email: 'tmp.user@demo.test', role: 'viewer' }, c);
    await app.call('POST', '/api/users/6/status', { status: 'disabled' }, c);
    for (let i = 0; i < 3; i++) await app.call('POST', '/api/login', { username: 'viewer', password: 'x' });
    expect((await app.call('POST', '/__control/reset', undefined, undefined, { 'x-demo-control-token': TOKEN })).status).toBe(204);
    expect((await app.call('GET', '/api/users', undefined, c)).status).toBe(401);
    const c2 = await app.login('admin');
    const list = await app.call('GET', '/api/users?page=2', undefined, c2);
    expect(list.data.total).toBe(23);
    expect(list.data.items[0]?.status).toBe('active');
    expect((await app.call('POST', '/api/login', ACCOUNTS.viewer)).status).toBe(200);
  });

  it('令牌缺失或错误时重置返回 403 且数据不变', async () => {
    const app = await start();
    const c = await app.login('admin');
    await app.call('POST', '/api/users', { name: 'Keep', email: 'keep.user@demo.test', role: 'viewer' }, c);
    expect((await app.call('POST', '/__control/reset')).status).toBe(403);
    expect((await app.call('POST', '/__control/reset', undefined, undefined, { 'x-demo-control-token': 'wrong' })).status).toBe(403);
    expect((await app.call('GET', '/api/users', undefined, c)).data.total).toBe(24);
  });

  it('列表接口前 N 次返回 503，之后恢复；重置后重新计数', async () => {
    const app = await start([], { unavailableListRequests: 1 });
    const c = await app.login('admin');
    expect((await app.call('GET', '/api/users', undefined, c)).status).toBe(503);
    expect((await app.call('GET', '/api/users', undefined, c)).status).toBe(200);
    await app.call('POST', '/__control/reset', undefined, undefined, { 'x-demo-control-token': TOKEN });
    const c2 = await app.login('admin');
    expect((await app.call('GET', '/api/users', undefined, c2)).status).toBe(503);
  });

  it('接口延迟生效', async () => {
    const app = await start([], { latencyMs: 150 });
    const t = Date.now();
    await app.call('GET', '/api/me');
    expect(Date.now() - t).toBeGreaterThanOrEqual(140);
  });
});

describe('示例应用：输入安全', () => {
  it('超大请求体返回 413，之后继续服务', async () => {
    const app = await start();
    const r = await app.call('POST', '/api/login', 'x'.repeat(1024 * 1024));
    expect(r.status).toBe(413);
    expect((await app.call('POST', '/api/login', ACCOUNTS.admin)).status).toBe(200);
    expect(MAX_BODY_BYTES).toBe(64 * 1024);
  });

  it('非法 JSON 返回 400，非 JSON 类型返回 415，未知路径返回 404', async () => {
    const app = await start();
    expect((await app.call('POST', '/api/login', '{bad')).status).toBe(400);
    expect((await app.call('POST', '/api/login', '[1]')).status).toBe(400);
    expect((await app.call('POST', '/api/login', 'a=b', undefined, { 'content-type': 'text/plain' })).status).toBe(415);
    expect((await app.call('GET', '/api/nothing', undefined, await app.login('admin'))).status).toBe(404);
  });

  it('路径穿越与编码形式都返回 404', async () => {
    const app = await start();
    for (const p of ['/../package.json', '/%2e%2e/package.json', '/%2e%2e%2fserver%2fseed.mjs', '/..%5cpackage.json', '/server/seed.mjs', '/defects/catalog.json']) {
      const res = await fetch(app.base + p);
      expect(res.status, p).toBe(404);
      expect(await res.text()).not.toContain('Demo-Admin');
    }
  });

  it('请求体中的 __proto__ 不影响处理', async () => {
    const app = await start();
    const r = await app.call('POST', '/api/login', '{"username":"admin","password":"x","__proto__":{"polluted":true}}');
    expect(r.status).toBe(401);
    expect(/** @type {Record<string, unknown>} */ ({}).polluted).toBeUndefined();
  });

  it('页面带 CSP 与 nosniff，脚本类型正确', async () => {
    const app = await start();
    const html = await fetch(`${app.base}/`);
    expect(html.headers.get('content-security-policy')).toContain("script-src 'self'");
    expect(html.headers.get('x-content-type-options')).toBe('nosniff');
    expect((await fetch(`${app.base}/app.js`)).headers.get('content-type')).toContain('text/javascript');
  });
});

/**
 * 不经过 URL 规范化，按原样发送请求路径。
 * @param {string} base @param {string} path
 * @returns {Promise<{ status: number, body: string }>}
 */
function rawGet(base, path) {
  return new Promise((resolve, reject) => {
    const { port } = new URL(base);
    import('node:http').then(({ request }) => {
      const req = request({ host: '127.0.0.1', port, path, method: 'GET' }, (res) => {
        let body = '';
        res.on('data', (d) => (body += String(d)));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
      });
      req.on('error', reject);
      req.end();
    }, reject);
  });
}

describe('示例应用：原样路径', () => {
  it('不经规范化的 ../ 路径返回 404', async () => {
    const app = await start();
    for (const p of ['/../package.json', '/../../etc/passwd', '/public/../server/seed.mjs']) {
      const r = await rawGet(app.base, p);
      expect(r.status, p).toBe(404);
      expect(r.body).not.toContain('Demo-Admin');
    }
  });
});

const catalog = /** @type {{ defects: { id: string, title: string, category: string, severity: string, requirement: string, layer: string, condition: string, expected: string, actual: string, detectedBy: string[] }[] }} */ (
  parseJson(readFileSync(new URL('../defects/catalog.json', import.meta.url), 'utf8'))
);
const ALL_IDS = loadCatalogIds();

describe('预埋缺陷：开关与效果', () => {
  it('未知缺陷 ID 使创建失败', () => {
    expect(() => createDefectSet(['kd-99'])).toThrow(UnknownDefectError);
    expect(() => createDefectSet([]).has('kd-99')).toThrow(UnknownDefectError);
  });

  it('启动入口遇到未知缺陷 ID 以退出码 2 结束且不输出就绪信息', () => {
    const r = spawnSync(process.execPath, [MAIN, '--defects', 'kd-01,kd-99'], { encoding: 'utf8', timeout: 10000 });
    expect(r.status).toBe(2);
    expect(r.stdout).not.toContain('ready');
    expect(r.stderr).toContain('kd-99');
  });

  // Windows 的 child.kill('SIGTERM') 是强制终止而非可捕获的 POSIX 信号。
  // 父进程专用的 IPC 通道在各系统均应支持优雅关闭；Unix 另外保留真实信号测试。
  const shutdownModes = process.platform === 'win32' ? ['ipc'] : ['ipc', 'signal'];
  it.each(shutdownModes)('就绪后通过 %s 优雅退出并关闭真实监听端口', async (mode) => {
    const child = spawn(process.execPath, [MAIN, '--defects', 'kd-05'], { stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    try {
      const line = await new Promise(/** @param {(line: string) => void} resolve @param {(e: Error) => void} reject */ (resolve, reject) => {
        let out = '';
        child.stdout?.on('data', (d) => { out += String(d); if (out.includes('\n')) resolve(out.split('\n')[0] ?? ''); });
        child.once('error', reject);
        child.once('exit', () => reject(new Error('提前退出')));
      });
      const ready = /** @type {{ event: string, url: string, defects: number }} */ (parseJson(line));
      expect(ready).toMatchObject({ event: 'ready', defects: 1 });
      expect(line).not.toContain('kd-');
      const response = await fetch(ready.url);
      expect(response.status).toBe(200);
      await response.arrayBuffer();
      const exit = new Promise(/** @param {(code: number | null) => void} resolve */ (resolve) => { child.once('exit', resolve); });
      if (mode === 'ipc') child.disconnect(); else expect(child.kill('SIGTERM')).toBe(true);
      expect(await exit).toBe(0);
      // 使用全新 TCP 连接验证端口已释放，不依赖 fetch 连接池的旧套接字。
      await expect(new Promise((resolve, reject) => {
        const url = new URL(ready.url);
        const socket = createConnection({ host: url.hostname, port: Number(url.port) });
        socket.once('connect', () => { socket.destroy(); resolve(true); });
        socket.once('error', reject);
      })).rejects.toMatchObject({ code: 'ECONNREFUSED' });
    } finally {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    }
  });

  it('kd-01：密码大小写变体可以登录', async () => {
    const app = await start(['kd-01']);
    expect((await app.call('POST', '/api/login', { username: 'admin', password: ACCOUNTS.admin.password.toUpperCase() })).status).toBe(200);
  });

  it('kd-02：已停用账号可以登录', async () => {
    const app = await start(['kd-02']);
    expect((await app.call('POST', '/api/login', ACCOUNTS.disabled)).status).toBe(200);
  });

  it('kd-03：viewer 可以新建用户', async () => {
    const app = await start(['kd-03']);
    const c = await app.login('viewer');
    expect((await app.call('POST', '/api/users', { name: 'V', email: 'v.user@demo.test', role: 'viewer' }, c)).status).toBe(201);
  });

  it('kd-04：接口接受没有顶级域名的邮箱', async () => {
    const app = await start(['kd-04']);
    const c = await app.login('admin');
    expect((await app.call('POST', '/api/users', { name: 'E', email: 'user@example', role: 'viewer' }, c)).status).toBe(201);
  });

  it('kd-05：第 2 页与第 1 页重叠一条', async () => {
    const app = await start(['kd-05']);
    const c = await app.login('admin');
    expect((await app.call('GET', '/api/users?page=2', undefined, c)).data.items[0]?.id).toBe(5);
  });

  it('kd-06：查询区分大小写', async () => {
    const app = await start(['kd-06']);
    const c = await app.login('admin');
    expect((await app.call('GET', '/api/users?q=FIONA', undefined, c)).data.total).toBe(0);
  });

  it('kd-07、kd-08：浏览器资源与正常模式不同，其他缺陷不改变浏览器资源', () => {
    const normal = loadPublicAssets(createDefectSet([]));
    for (const id of ALL_IDS) {
      const variant = loadPublicAssets(createDefectSet([id]));
      const changed = [...variant.keys()].filter((k) => k !== '/' && !variant.get(k)?.body.equals(normal.get(k)?.body ?? Buffer.alloc(0)));
      const expected = { 'kd-07': ['/app.js'], 'kd-08': ['/styles.css'] }[id] ?? [];
      expect(changed, id).toEqual(expected);
    }
  });

  it('每个缺陷只改变自身的行为：正常模式下前 6 个缺陷的效果都不出现', async () => {
    const app = await start();
    const c = await app.login('admin');
    expect((await app.call('POST', '/api/login', { username: 'admin', password: ACCOUNTS.admin.password.toLowerCase() })).status).toBe(401);
    expect((await app.call('GET', '/api/users?page=2', undefined, c)).data.items[0]?.id).toBe(6);
    expect((await app.call('GET', '/api/users?q=FIONA', undefined, c)).data.total).toBe(1);
  });
});

describe('已知缺陷清单与实现一致', () => {
  const sources = [
    ...readdirSync(new URL('.', import.meta.url)).filter((f) => f.endsWith('.mjs') && !f.endsWith('.test.mjs')).map((f) => new URL(f, import.meta.url)),
    ...readdirSync(new URL('../public/', import.meta.url)).map((f) => new URL(`../public/${f}`, import.meta.url)),
  ];
  const referenced = [...new Set(sources.flatMap((u) => referencedDefectIds(readFileSync(u, 'utf8'))))].sort();

  it('清单中的每个缺陷都有实现，实现中的每个开关都已登记', () => {
    expect(referenced).toEqual([...ALL_IDS].sort());
  });

  it('每个缺陷字段完整且至少有一个检测用例，覆盖 7 个必需类别', () => {
    for (const d of catalog.defects) {
      for (const key of ['title', 'category', 'severity', 'requirement', 'layer', 'condition', 'expected', 'actual']) {
        expect(typeof (/** @type {Record<string, unknown>} */ (d))[key], `${d.id}.${key}`).toBe('string');
      }
      expect(d.detectedBy.length, d.id).toBeGreaterThan(0);
      for (const tc of d.detectedBy) expect(tc).toMatch(/^tc-[a-z0-9-]+$/);
    }
    const required = ['authentication', 'authorization', 'validation', 'pagination', 'state-transition', 'ui-state', 'responsive'];
    expect(required.filter((c) => !catalog.defects.some((d) => d.category === c))).toEqual([]);
  });

  it('分支标记格式错误时裁剪失败', () => {
    const set = createDefectSet([]);
    expect(() => renderVariant('/* @defect kd-01 */ a /* @end */', set)).toThrow();
    expect(() => renderVariant('/* @defect kd-01 */ /* @defect kd-02 */ a /* @else */ b /* @end */ c /* @else */ d /* @end */', set)).toThrow();
    expect(() => renderVariant('/* @defect kd-77 */ a /* @else */ b /* @end */', set)).toThrow(UnknownDefectError);
  });
});

describe('浏览器端看不到缺陷信息', () => {
  const variants = [[], ...ALL_IDS.map((id) => [id]), ALL_IDS];
  const leaks = [/kd-\d{2}/, /@defect|@else|@end/, ...catalog.defects.map((d) => d.title)];

  it.each(variants.map((v) => [v.join(',') || '正常模式', v]))('%s：页面、脚本、样式不含缺陷 ID、标记与标题', (_name, ids) => {
    const assets = loadPublicAssets(createDefectSet(/** @type {string[]} */ (ids)));
    for (const [path, asset] of assets) {
      const text = asset.body.toString('utf8');
      for (const leak of leaks) {
        if (typeof leak === 'string') expect(text.includes(leak), `${path} 含 ${leak}`).toBe(false);
        else expect(leak.test(text), `${path} 匹配 ${String(leak)}`).toBe(false);
      }
    }
  });

  it.each(variants.map((v) => [v.join(',') || '正常模式', v]))('%s：裁剪后的 app.js 语法正确', (_name, ids) => {
    const js = loadPublicAssets(createDefectSet(/** @type {string[]} */ (ids))).get('/app.js')?.body.toString('utf8') ?? '';
    expect(() => new Script(js)).not.toThrow();
  });

  it('全部缺陷开启时接口响应也不含缺陷 ID', async () => {
    const app = await start(ALL_IDS);
    const c = await app.login('admin');
    for (const p of ['/api/me', '/api/users', '/api/users?page=2&q=a']) {
      const r = await app.call('GET', p, undefined, c);
      expect(JSON.stringify(r.data)).not.toMatch(/kd-\d{2}/);
      expect([...r.headers.keys()].join(',')).not.toMatch(/defect/i);
    }
  });
});
