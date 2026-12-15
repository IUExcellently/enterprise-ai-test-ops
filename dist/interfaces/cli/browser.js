import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { localBrowserEntry, localBrowserPythonVersion, localBrowserRequest } from '../../adapters/local-browser/process.js';
import { ExitCode } from '../../shared/exit-codes.js';
const version = '1.16.0';
const usage = [
    'testops browser doctor | start [--port N] [--allow-origin ORIGIN]… | status | stop | shutdown',
    'testops browser devices [--custom PATH] | device-apply PAGE_ID DEVICE_ID [--custom PATH]',
    'testops browser device-observe PAGE_ID | device-reset PAGE_ID',
    'testops browser batch PLAN.json | resolve ID confirmed|not_applied|cancelled',
    '通用选项：[--project NAME] [--json]。命名项目使用独立目录，启动时显式指定其本地端口。',
    '限 macOS 开发测试；手动登录。中断先 status 与对账，禁止重放未知结果。不是正式运行。',
].join('\n');
const arity = new Map([
    ['doctor', 0], ['start', 0], ['status', 0], ['stop', 0], ['shutdown', 0], ['batch', 1],
    ['resolve', 2], ['devices', 0], ['device-apply', 2], ['device-observe', 1], ['device-reset', 1],
]);
function check(ok) {
    if (!ok)
        throw new Error('参数无效');
}
function inputFile(input, max) {
    const file = resolve(input);
    const stat = lstatSync(file);
    check(stat.isFile() && stat.size > 0 && stat.size <= max);
    return file;
}
export function browserArguments(args) {
    check(args.length <= 50 && args.every(s => s.length > 0 && s.length <= 4096 && !/[\p{Cc}]/u.test(s)));
    const { values, positionals, tokens } = parseArgs({ args: [...args], allowPositionals: true, tokens: true,
        options: { json: { type: 'boolean' }, project: { type: 'string' }, port: { type: 'string' },
            'allow-origin': { type: 'string', multiple: true }, custom: { type: 'string' } } });
    for (const name of ['port', 'project', 'custom', 'json']) {
        check(tokens.filter(t => t.kind === 'option' && t.name === name).length <= 1);
    }
    const [command, ...rest] = positionals;
    check(command && arity.get(command) === rest.length);
    const project = values.project;
    const argv = [];
    if (project !== undefined) {
        check(/^[a-z0-9][a-z0-9_-]{0,47}$/.test(project));
        argv.push('--state', join(homedir(), '.testops-chrome-dev-' + project));
    }
    argv.push(command);
    if (command === 'start') {
        check(!project || values.port);
        const port = values.port ?? '9222';
        check(/^[1-9]\d{3,4}$/.test(port) && Number(port) >= 1024 && Number(port) <= 65535);
        argv.push('--node', process.execPath, '--port', port);
        for (const origin of values['allow-origin'] ?? []) {
            const parsed = new URL(origin);
            check(['https:', 'http:'].includes(parsed.protocol) && parsed.origin === origin && origin.length <= 300);
            argv.push('--allow-origin', origin);
        }
    }
    else
        check(!values.port && !values['allow-origin']);
    if (command === 'batch') {
        const file = inputFile(rest[0], 2_000_000);
        const plan = JSON.parse(readFileSync(file, 'utf8'));
        check(isObject(plan) && plan.version === 2 && isObject(plan.page) && Array.isArray(plan.steps)
            && Object.keys(plan).length === 3);
        argv.push(file, "--v2-only");
    }
    if (command === 'resolve') {
        check(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/.test(rest[0]) &&
            ['confirmed', 'not_applied', 'cancelled'].includes(rest[1]));
        argv.push(...rest);
    }
    if (command.startsWith('device-')) {
        check(/^[1-9]\d{0,8}$/.test(rest[0]));
        if (command === 'device-apply')
            check(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(rest[1]));
        argv.push(...rest);
    }
    if (values.custom !== undefined) {
        check(command === 'device-apply' || command === 'devices');
        argv.push('--custom', inputFile(values.custom, 65536));
    }
    return { command, argv, json: values.json === true };
}
function cachedMcp() {
    const folder = join(homedir(), '.npm', '_npx');
    if (!existsSync(folder))
        return false;
    return readdirSync(folder).some(dir => {
        const base = join(folder, dir, 'node_modules', 'chrome-devtools-mcp');
        try {
            const info = JSON.parse(readFileSync(join(base, 'package.json'), 'utf8'));
            return info.name === 'chrome-devtools-mcp' && info.version === version &&
                info.bin['chrome-devtools-mcp'] === './out/Default/gen/src/bin/chrome-devtools-mcp.js' &&
                existsSync(join(base, info.bin['chrome-devtools-mcp']));
        }
        catch {
            return false;
        }
    });
}
async function doctor() {
    const python = await localBrowserPythonVersion();
    const pyOk = /^Python 3\.(?:1\d|[2-9]\d)\./.test(python ?? '');
    const chrome = existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
    const mcp = cachedMcp();
    const files = ['chrome-devtools-session.py', 'chrome_devices.py', 'chrome_devtools_batch.py']
        .every(file => existsSync(resolve(localBrowserEntry, '..', file)));
    return { ready: process.platform === 'darwin' && chrome && mcp && pyOk && files,
        python, chrome, platform: process.platform, mcp, mcpVersion: version, files,
        guidance: '仅诊断，不安装。需 macOS、Chrome、Python 3.10+；获准联网安装后再运行 npx --yes chrome-devtools-mcp@1.16.0 --help。' };
}
function isObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}
export function browserResult(command, value) {
    // 旧版原始 MCP 数组不能当作 V2 结果，更不能输出其中未脱敏的快照。
    if (!isObject(value) || value.isError === true)
        throw new Error('会话响应无效');
    if (command === 'batch') {
        if (value.version !== 2 || value.mode !== 'local-engineering-observation'
            || !Array.isArray(value.steps) || !value.steps.length || value.writesAttempted !== 0) {
            throw new Error('批次响应无效');
        }
        if (value.status !== 'passed' || !value.steps.every(t => isObject(t) && t.status === 'passed')) {
            return ExitCode.Failure;
        }
    }
    if (command === 'device-apply' && value.matches !== true)
        return ExitCode.Failure;
    if (command === 'status' && value.mcpAlive !== true)
        return ExitCode.Failure;
    return ExitCode.Success;
}
export async function runBrowser(args, io, signal) {
    if (args.length === 1 && (args[0] === '--help' || args[0] === '-h')) {
        io.stdout(usage + '\n');
        return ExitCode.Success;
    }
    const error = (code, message) => {
        if (args.includes('--json'))
            io.stdout(JSON.stringify({ ok: false, error: message }) + '\n');
        else
            io.stderr(message + '\n');
        return code;
    };
    let parsed;
    try {
        parsed = browserArguments(args);
    }
    catch {
        return error(ExitCode.Usage, '浏览器命令参数或输入文件无效；查看 testops browser --help。');
    }
    try {
        const { command, argv, json } = parsed;
        if (command === 'doctor') {
            const data = await doctor();
            io.stdout(JSON.stringify(data, null, json ? 0 : 2) + '\n');
            return data.ready ? ExitCode.Success : ExitCode.Failure;
        }
        if (process.platform !== 'darwin')
            return error(ExitCode.Failure, '本机专用会话当前仅支持 macOS。');
        const value = await localBrowserRequest(argv, command === 'batch' ? 855_000 : 60_000, signal);
        const exit = browserResult(command, value);
        io.stdout(JSON.stringify(value, null, json ? 0 : 2) + '\n');
        return exit;
    }
    catch {
        return error(ExitCode.Failure, '专用会话请求失败；先用 browser doctor/status 检查依赖和待对账状态，不要重试未知写入。');
    }
}
