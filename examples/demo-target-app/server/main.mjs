#!/usr/bin/env node
// @ts-check
// 示例应用启动入口。用法见 ../README.md 或运行 --help。
// 就绪后在标准输出写一行 JSON，供基准自检等编排程序读取；其中只给出开启的缺陷数量，不给出 ID（design D4）。
import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';
import { createApp } from './app.mjs';
import { createDefectSet, UnknownDefectError } from './defects.mjs';

const HELP = `用法：node examples/demo-target-app/server/main.mjs [选项]

  --port <n>                      监听端口，默认 0（由系统分配）；只监听 127.0.0.1
  --defects <id,id>               开启指定的预埋缺陷，默认全部关闭
  --control-token <token>         重置接口的控制令牌（至少 16 位字母、数字、- 或 _），默认随机生成
  --latency <ms>                  每个接口响应前的固定延迟（0 到 10000）
  --unavailable-list-requests <n> 用户列表接口前 n 次返回 503（0 到 1000）
  -h, --help                      输出本帮助

退出码：0 正常退出；1 运行错误（例如端口被占用）；2 参数错误或未知缺陷 ID。
`;

/**
 * @param {string} message
 * @returns {never}
 */
function usageError(message) {
  process.stderr.write(`错误：${message}\n运行 --help 查看用法。\n`);
  process.exit(2);
}

/** @param {string | undefined} text @param {string} name @param {number} max */
function intOption(text, name, max) {
  if (text === undefined) return 0;
  if (!/^\d{1,6}$/.test(text) || Number(text) > max) usageError(`${name} 必须是 0 到 ${max} 之间的整数`);
  return Number(text);
}

function parse() {
  try {
    return parseArgs({
      args: process.argv.slice(2),
      strict: true,
      allowPositionals: false,
      options: {
        port: { type: 'string' },
        defects: { type: 'string' },
        'control-token': { type: 'string' },
        latency: { type: 'string' },
        'unavailable-list-requests': { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
    }).values;
  } catch (error) {
    return usageError(error instanceof Error ? error.message : String(error));
  }
}
const values = parse();
if (values.help === true) {
  process.stdout.write(HELP);
  process.exit(0);
}
const port = intOption(values.port, '--port', 65535);
const latencyMs = intOption(values.latency, '--latency', 10000);
const unavailableListRequests = intOption(values['unavailable-list-requests'], '--unavailable-list-requests', 1000);
const controlToken = values['control-token'] ?? randomBytes(24).toString('base64url');
if (!/^[A-Za-z0-9_-]{16,128}$/.test(controlToken)) usageError('--control-token 必须是 16 到 128 位的字母、数字、- 或 _');
const defectIds = (values.defects ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

/** @type {import('./defects.mjs').DefectSet} */
let defects;
try {
  defects = createDefectSet(defectIds);
} catch (error) {
  if (error instanceof UnknownDefectError) usageError(error.message);
  throw error;
}

/** @type {import('node:http').Server} */
let server;
try {
  ({ server } = createApp({ defects, controlToken, latencyMs, unavailableListRequests }));
} catch (error) {
  // 例如浏览器资源中的缺陷分支标记格式错误：给出可读的原因，不监听端口
  process.stderr.write(`错误：示例应用无法启动：${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}
server.on('error', (error) => {
  process.stderr.write(`错误：示例应用无法启动：${error.message}\n`);
  process.exit(1);
});
server.listen(port, '127.0.0.1', () => {
  const address = server.address();
  const actualPort = typeof address === 'object' && address !== null ? address.port : port;
  process.stdout.write(`${JSON.stringify({ event: 'ready', url: `http://127.0.0.1:${actualPort}`, controlToken, defects: defects.size })}\n`);
});

const shutdown = () => {
  server.close(() => process.exit(0));
  server.closeAllConnections();
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

// 仅父进程启动时显式提供 IPC 才启用；无新 HTTP 路由或网络权限。
if (process.connected) process.once('disconnect', shutdown);
