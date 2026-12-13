import { createUnifiedTools, unifiedTools } from './unified-explorer-tools.js';
import { pathToFileURL } from 'node:url';
import { createExplorerLabSession, labToolNames } from './explorer-lab-session.js';
import { createOptionSession, optionTools } from './explorer-option-session.js';
import { createBoundedSession, boundedTools } from './explorer-bounded-session.js';
import { createPersonnelSession, personnelTools } from './explorer-personnel-session.js';
const protocols = ['2024-11-05', '2025-03-26', '2025-06-18'];
const maxLine = 16 * 1024;
const empty = { type: 'object', properties: {}, additionalProperties: false };
const args = { type: 'object', properties: Object.fromEntries(['controlId', 'observationId', 'sessionId', 'stateId', 'targetId']
        .map(key => [key, { type: 'string', maxLength: 96 }])), required: ['controlId', 'observationId', 'sessionId', 'stateId', 'targetId'], additionalProperties: false };
const disclosure = { ...args, properties: { ...args.properties, action: { type: 'string', enum: ['expand-disclosure', 'collapse-disclosure'] } },
    required: [...args.required, 'action'] };
const types = ['读取合成页面的有限结构；不是正式业务测试。', '按当前快照检查一个已观察控件；不执行。', '仅在合成页面跟随本轮可见且获准的普通链接；不访问真实站点。', '仅展开或收起当前获准的合成原生折叠项；不点击业务按钮或输入。'];
const record = (u) => !!u && typeof u === 'object' && !Array.isArray(u);
/** 单会话 stdio，不监听端口，不转发脚本、路径、URL、命令或模型配置。 */
export function runExplorerLabMcp(input, output, mode = 'reading') {
    const session = mode === 'unified' ? createUnifiedTools() : mode === 'personnel' ? createPersonnelSession() : mode === 'bounded' ? createBoundedSession() : mode === 'option' ? createOptionSession() : createExplorerLabSession();
    let remaining = '';
    let initialized = false, ready = false, closed = false;
    const send = (value) => { if (!closed)
        output.write(JSON.stringify(value) + '\n'); };
    const close = () => { closed = true; session.close(); };
    const handle = async (line) => {
        let req;
        try {
            req = JSON.parse(line);
        }
        catch {
            send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'lab-invalid-json' } });
            return;
        }
        if (!record(req) || req.jsonrpc !== '2.0' || typeof req.method !== 'string')
            return;
        if (req.method === 'notifications/initialized' && req.id === undefined) {
            if (initialized)
                ready = true;
            return;
        }
        if (req.method === 'notifications/cancelled' && req.id === undefined) {
            session.close();
            return;
        }
        const id = req.id;
        if (!(typeof id === 'string' && id.length <= 96) && !(typeof id === 'number' && Number.isSafeInteger(id)))
            return;
        const ok = (result) => send({ jsonrpc: '2.0', id, result });
        const error = (code, message) => send({ jsonrpc: '2.0', id, error: { code, message } });
        if (req.method === 'initialize' && !initialized && record(req.params) && typeof req.params.protocolVersion === 'string') {
            initialized = true;
            const protocolVersion = protocols.includes(req.params.protocolVersion) ? req.params.protocolVersion : '2025-06-18';
            ok({ protocolVersion, serverInfo: { name: 'testops-explorer-lab', version: '0.1.0' }, capabilities: { tools: { listChanged: false } } });
        }
        else if (req.method === 'ping')
            ok({});
        else if (!ready)
            error(-32002, 'lab-not-initialized');
        else if (req.method === 'tools/list')
            ok({ tools: mode === 'unified' ? unifiedTools : mode === 'personnel' ? personnelTools : mode === 'bounded' ? boundedTools : mode === 'option' ? optionTools : labToolNames.map((name, i) => ({ name, description: types[i], inputSchema: i === 0 ? empty : i === 3 ? disclosure : args })) });
        else if (req.method === 'tools/call' && record(req.params) && Object.keys(req.params).every(key => key === 'name' || key === 'arguments')) {
            try {
                const result = await session.call(req.params.name, req.params.arguments ?? {});
                ok({ content: [{ type: 'text', text: JSON.stringify(result) }], isError: false });
            }
            catch (e) {
                const message = e instanceof Error && /^lab-[a-z-]{1,56}$/u.test(e.message) ? e.message : 'lab-tool-unavailable';
                ok({ content: [{ type: 'text', text: message }], isError: true });
            }
        }
        else
            error(-32601, 'lab-method-not-permitted');
    };
    input.setEncoding('utf8');
    input.on('data', (chunk) => {
        for (const [i, part] of chunk.split('\n').entries()) {
            if (i > 0) {
                if (remaining.trim())
                    void handle(remaining);
                remaining = '';
            }
            remaining += part;
            if (Buffer.byteLength(remaining) > maxLine) {
                close();
                input.destroy();
                return;
            }
        }
    });
    input.once('end', close);
    input.once('error', close);
    output.once('error', close);
    return { close };
}
const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(entry).href && process.argv.length === 3 && ['--synthetic-unified-only', '--synthetic-only', '--synthetic-option-only', '--synthetic-session-only', '--synthetic-personnel-only'].includes(process.argv[2])) {
    const mcp = runExplorerLabMcp(process.stdin, process.stdout, process.argv[2] === '--synthetic-unified-only' ? 'unified' : process.argv[2] === '--synthetic-personnel-only' ? 'personnel' : process.argv[2] === '--synthetic-session-only' ? 'bounded' : process.argv[2] === '--synthetic-option-only' ? 'option' : 'reading');
    for (const signal of ['SIGINT', 'SIGTERM'])
        process.once(signal, () => { mcp.close(); process.stdin.destroy(); });
}
