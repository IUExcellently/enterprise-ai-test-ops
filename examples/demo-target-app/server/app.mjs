// @ts-check
// 示例被测应用：只用 Node 内置模块，数据只在进程内存中（design D1）。
// 预埋缺陷通过 defects.has(...) 选择行为，默认全部关闭；请求内容一律视为不可信输入（design D5）。
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { renderVariant } from './defects.mjs';
import { seedUsers } from './seed.mjs';

/** @typedef {import('./seed.mjs').User} User */
/** @typedef {import('./defects.mjs').DefectSet} DefectSet */
/** @typedef {import('node:http').IncomingMessage} Req */
/** @typedef {import('node:http').ServerResponse} Res */

export const PAGE_SIZE = 5;
export const LOCK_THRESHOLD = 3;
export const MAX_BODY_BYTES = 64 * 1024;
/** 超过上限后最多再丢弃这么多字节，用来正常返回 413；更大的请求直接断开连接。 */
const MAX_DISCARD_BYTES = 8 * 1024 * 1024;
const ROLES = ['admin', 'manager', 'viewer'];
const STRICT_EMAIL = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)*\.[a-z]{2,}$/i;
const LOOSE_EMAIL = /^[^\s@]+@[^\s@]+$/;

const PUBLIC_DIR = new URL('../public/', import.meta.url);
const CONTENT_TYPES = /** @type {Record<string, string>} */ ({
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
});
const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
};
const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

/**
 * @typedef {object} AppOptions
 * @property {DefectSet} defects
 * @property {string} controlToken
 * @property {number} [latencyMs]               每个接口响应前的固定延迟
 * @property {number} [unavailableListRequests] 列表接口前 N 次返回 503（异常控制，不是缺陷）
 */

/**
 * 加载并裁剪浏览器资源。只服务这里列出的文件，其他路径一律 404，因此不存在路径穿越。
 * @param {DefectSet} defects
 * @returns {Map<string, { body: Buffer, type: string }>}
 */
export function loadPublicAssets(defects) {
  /** @type {Map<string, { body: Buffer, type: string }>} */
  const assets = new Map();
  for (const name of readdirSync(PUBLIC_DIR).sort()) {
    const ext = name.split('.').pop() ?? '';
    const type = CONTENT_TYPES[ext];
    if (!type) continue;
    const source = readFileSync(new URL(name, PUBLIC_DIR), 'utf8');
    assets.set(`/${name}`, { body: Buffer.from(renderVariant(source, defects), 'utf8'), type });
  }
  const index = assets.get('/index.html');
  if (!index) throw new Error('缺少 public/index.html');
  assets.set('/', index);
  return assets;
}

/** @param {User} u */
const publicUser = (u) => ({ id: u.id, username: u.username, name: u.name, email: u.email, role: u.role, status: u.status });

/** @param {AppOptions} options */
export function createApp(options) {
  const { defects, controlToken } = options;
  const latencyMs = options.latencyMs ?? 0;
  const unavailable = options.unavailableListRequests ?? 0;
  const assets = loadPublicAssets(defects);

  const initialState = () => ({
    users: seedUsers(),
    nextId: 24,
    /** @type {Map<string, number>} 会话 ID -> 用户 ID */
    sessions: new Map(),
    /** @type {Map<string, number>} 用户名 -> 连续失败次数 */
    failures: new Map(),
    listRequests: 0,
  });
  let state = initialState();

  /** @param {Req} req */
  function currentUser(req) {
    const sid = parseCookie(req.headers.cookie ?? '').get('sid');
    const userId = sid === undefined ? undefined : state.sessions.get(sid);
    return userId === undefined ? undefined : state.users.find((u) => u.id === userId);
  }

  /** @param {Req} req @param {Res} res */
  async function handle(req, res) {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const method = req.method ?? 'GET';
    const path = url.pathname;

    if (path === '/__control/reset' && method === 'POST') {
      if (!tokenMatches(req.headers['x-demo-control-token'], controlToken)) return sendJson(res, 403, { error: 'forbidden' });
      state = initialState();
      res.writeHead(204, SECURITY_HEADERS).end();
      return;
    }

    if (!path.startsWith('/api/')) {
      const asset = method === 'GET' ? assets.get(path) : undefined;
      if (!asset) return sendJson(res, 404, { error: 'not-found' });
      res.writeHead(200, { ...SECURITY_HEADERS, 'content-type': asset.type, 'content-security-policy': CSP });
      res.end(asset.body);
      return;
    }

    if (latencyMs > 0) await new Promise((r) => setTimeout(r, latencyMs));

    if (path === '/api/login' && method === 'POST') return login(req, res);
    if (path === '/api/logout' && method === 'POST') {
      const sid = parseCookie(req.headers.cookie ?? '').get('sid');
      if (sid !== undefined) state.sessions.delete(sid);
      res.writeHead(204, { ...SECURITY_HEADERS, 'set-cookie': 'sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' }).end();
      return;
    }

    const me = currentUser(req);
    if (!me) return sendJson(res, 401, { error: 'unauthenticated', message: '请先登录' });
    if (path === '/api/me' && method === 'GET') return sendJson(res, 200, { user: publicUser(me) });
    if (path === '/api/users' && method === 'GET') return listUsers(url, res);
    if (path === '/api/users' && method === 'POST') return createUser(req, res, me);
    const statusMatch = /^\/api\/users\/(\d{1,6})\/status$/.exec(path);
    if (statusMatch && method === 'POST') return changeStatus(req, res, me, Number(statusMatch[1]));
    return sendJson(res, 404, { error: 'not-found' });
  }

  /** @param {Req} req @param {Res} res */
  async function login(req, res) {
    const body = await readJson(req, res);
    if (body === undefined) return;
    const username = typeof body.username === 'string' ? body.username.slice(0, 100) : '';
    const password = typeof body.password === 'string' ? body.password.slice(0, 200) : '';
    const user = state.users.find((u) => u.username === username);
    const failures = state.failures.get(username) ?? 0;
    if (user && failures >= LOCK_THRESHOLD) return sendJson(res, 423, { error: 'locked', message: '账号已锁定，请联系管理员' });
    const expected = user?.password;
    const ok =
      expected !== undefined &&
      (defects.has('kd-01') ? expected.toLowerCase() === password.toLowerCase() : tokenMatches(password, expected));
    if (!ok || !user) {
      if (user) {
        state.failures.set(username, failures + 1);
        if (failures + 1 >= LOCK_THRESHOLD) return sendJson(res, 423, { error: 'locked', message: '账号已锁定，请联系管理员' });
      }
      return sendJson(res, 401, { error: 'invalid-credentials', message: '用户名或密码错误' });
    }
    if (user.status === 'disabled' && !defects.has('kd-02')) return sendJson(res, 403, { error: 'disabled', message: '账号已停用' });
    state.failures.delete(username);
    const sid = randomBytes(32).toString('hex');
    state.sessions.set(sid, user.id);
    res.setHeader('set-cookie', `sid=${sid}; HttpOnly; SameSite=Strict; Path=/`);
    return sendJson(res, 200, { user: publicUser(user) });
  }

  /** @param {URL} url @param {Res} res */
  function listUsers(url, res) {
    state.listRequests += 1;
    if (state.listRequests <= unavailable) return sendJson(res, 503, { error: 'unavailable', message: '服务暂时不可用' });
    const pageText = url.searchParams.get('page') ?? '1';
    const page = /^\d{1,6}$/.test(pageText) ? Number(pageText) : NaN;
    if (!(page >= 1)) return sendJson(res, 400, { error: 'invalid-page', message: '页码不合法' });
    const q = (url.searchParams.get('q') ?? '').slice(0, 100).trim();
    const caseSensitive = defects.has('kd-06');
    const norm = (/** @type {string} */ s) => (caseSensitive ? s : s.toLowerCase());
    const needle = norm(q);
    const matched = state.users.filter((u) => needle === '' || norm(u.name).includes(needle) || norm(u.email).includes(needle));
    const offset = (page - 1) * PAGE_SIZE - (defects.has('kd-05') && page > 1 ? 1 : 0);
    return sendJson(res, 200, { items: matched.slice(offset, offset + PAGE_SIZE).map(publicUser), total: matched.length, page, pageSize: PAGE_SIZE });
  }

  /** @param {Req} req @param {Res} res @param {User} me */
  async function createUser(req, res, me) {
    if (me.role !== 'admin' && !defects.has('kd-03')) return sendJson(res, 403, { error: 'forbidden', message: '没有权限' });
    const body = await readJson(req, res);
    if (body === undefined) return;
    /** @type {Record<string, string>} */
    const errors = {};
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim() : '';
    const role = typeof body.role === 'string' ? body.role : '';
    if (name.length === 0 || name.length > 50) errors.name = '请输入 1 到 50 个字符的姓名';
    const emailPattern = defects.has('kd-04') ? LOOSE_EMAIL : STRICT_EMAIL;
    if (!emailPattern.test(email) || email.length > 100) errors.email = '邮箱格式不正确';
    else if (state.users.some((u) => u.email.toLowerCase() === email.toLowerCase())) errors.email = '邮箱已被使用';
    if (!ROLES.includes(role)) errors.role = '请选择角色';
    if (Object.keys(errors).length > 0) return sendJson(res, 400, { error: 'validation', errors });
    /** @type {User} */
    const user = {
      id: state.nextId++,
      username: email.split('@')[0] ?? email,
      name,
      email,
      role: /** @type {User['role']} */ (role),
      status: 'active',
      password: undefined,
    };
    state.users.push(user);
    return sendJson(res, 201, { user: publicUser(user) });
  }

  /** @param {Req} req @param {Res} res @param {User} me @param {number} id */
  async function changeStatus(req, res, me, id) {
    if (me.role !== 'admin' && me.role !== 'manager') return sendJson(res, 403, { error: 'forbidden', message: '没有权限' });
    const body = await readJson(req, res);
    if (body === undefined) return;
    const target = state.users.find((u) => u.id === id);
    if (!target) return sendJson(res, 404, { error: 'not-found' });
    if (body.status !== 'active' && body.status !== 'disabled') return sendJson(res, 400, { error: 'invalid-status', message: '状态不合法' });
    if (target.id === me.id) return sendJson(res, 400, { error: 'self-change', message: '不能修改当前登录账号的状态' });
    if (target.status === body.status) return sendJson(res, 409, { error: 'invalid-transition', message: '状态没有变化' });
    target.status = body.status;
    return sendJson(res, 200, { user: publicUser(target) });
  }

  const server = createServer((req, res) => {
    handle(req, res).catch(() => {
      // 不把内部错误细节返回给客户端
      if (!res.headersSent) sendJson(res, 500, { error: 'internal' });
      else res.destroy();
    });
  });

  return { server, assets, reset: () => (state = initialState()) };
}

/**
 * 读取 JSON 请求体。失败时已经写好响应并返回 undefined。
 * @param {Req} req @param {Res} res
 * @returns {Promise<Record<string, unknown> | undefined>}
 */
async function readJson(req, res) {
  const type = (req.headers['content-type'] ?? '').split(';')[0]?.trim().toLowerCase();
  const declared = Number(req.headers['content-length'] ?? 0);
  /** @type {Buffer[]} */
  const chunks = [];
  let size = 0;
  let tooLarge = declared > MAX_BODY_BYTES;
  for await (const chunk of req) {
    /** @type {unknown} */
    const raw = chunk;
    // 未设置编码时 Node 的请求流产出 Buffer
    const buf = /** @type {Buffer} */ (raw);
    size += buf.length;
    if (size > MAX_BODY_BYTES) tooLarge = true;
    if (size > MAX_BODY_BYTES + MAX_DISCARD_BYTES) {
      req.destroy();
      return undefined;
    }
    if (!tooLarge) chunks.push(buf);
  }
  if (tooLarge) {
    sendJson(res, 413, { error: 'payload-too-large', message: '请求体过大' });
    return undefined;
  }
  if (type !== 'application/json') {
    sendJson(res, 415, { error: 'unsupported-media-type', message: '只接受 application/json' });
    return undefined;
  }
  try {
    /** @type {unknown} */
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('not an object');
    // 只取自有属性复制到无原型对象中，避免 __proto__ 等键影响后续处理
    /** @type {Record<string, unknown>} */
    const copy = Object.fromEntries(Object.entries(value));
    Object.setPrototypeOf(copy, null);
    return copy;
  } catch {
    sendJson(res, 400, { error: 'invalid-json', message: '请求体不是合法的 JSON 对象' });
    return undefined;
  }
}

/** @param {Res} res @param {number} status @param {unknown} body */
function sendJson(res, status, body) {
  res.writeHead(status, { ...SECURITY_HEADERS, 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

/** @param {string} header */
function parseCookie(header) {
  /** @type {Map<string, string>} */
  const map = new Map();
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0) map.set(part.slice(0, eq).trim(), part.slice(eq + 1).trim());
  }
  return map;
}

/**
 * 定长比较，避免通过响应时间猜测令牌或密码。
 * @param {unknown} given @param {string} expected
 */
function tokenMatches(given, expected) {
  if (typeof given !== 'string') return false;
  const a = Buffer.from(given, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}
