import { parseArgs } from 'node:util';
import { lifecycle } from '../../adapters/local-lifecycle/runtime.js';
import { ExitCode } from '../../shared/exit-codes.js';
const usage = 'testops lifecycle <install|update|repair|status|uninstall|rollback> --prefix <dir> [--artifact <tgz> --sha256 <hex> --cache <dir>] [--apply] [--json]';
export function runLifecycle(argv, io) {
    const [op, ...args] = argv;
    if (op === '--help' || op === '-h') {
        io.stdout(usage + '\n');
        return ExitCode.Success;
    }
    if (op !== 'install' && op !== 'update' && op !== 'repair' && op !== 'status' && op !== 'uninstall' && op !== 'rollback') {
        io.stderr(usage + '\n');
        return ExitCode.Usage;
    }
    let opts, json;
    try {
        const { values: v, tokens } = parseArgs({ args, tokens: true, options: { prefix: { type: 'string' }, artifact: { type: 'string' }, sha256: { type: 'string' }, cache: { type: 'string' }, apply: { type: 'boolean' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } });
        if (v.help) {
            io.stdout(usage + '\n');
            return ExitCode.Success;
        }
        const keys = tokens.filter(t => t.kind === 'option').map(t => t.name);
        const release = op === 'install' || op === 'update' || op === 'repair';
        if (new Set(keys).size !== keys.length || !v.prefix?.trim() || (release ? (!v.artifact?.trim() || !v.cache?.trim() || !v.sha256 || !/^[0-9a-f]{64}$/.test(v.sha256)) : (v.artifact !== undefined || v.cache !== undefined || v.sha256 !== undefined)) || (op === 'status' && v.apply))
            throw Error();
        opts = { prefix: v.prefix, apply: !!v.apply, ...(v.artifact && v.sha256 && v.cache ? { artifact: v.artifact, sha256: v.sha256, cache: v.cache } : {}) };
        json = !!v.json;
    }
    catch {
        io.stderr(usage + '\n');
        return ExitCode.Usage;
    }
    try {
        const r = lifecycle(op, opts);
        io.stdout((json ? JSON.stringify(r) : [r.operation + ': ' + r.action, r.entry ?? '无活动版本', ...r.retained.map(id => '保留已变更版本：' + id)].join('\n')) + '\n');
        return r.ok ? ExitCode.Success : ExitCode.Failure;
    }
    catch (e) {
        const error = e instanceof Error ? e.message : '操作失败';
        io.stderr(error + '\n');
        if (json)
            io.stdout(JSON.stringify({ schemaVersion: 1, ok: false, error }) + '\n');
        return ExitCode.Failure;
    }
}
