import { realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { ExitCode } from '../../shared/exit-codes.js';
import { loadReviewFile } from './review-bundle.js';
import { assembleTableCoreRun } from './table-core-formal-run.js';
const help = '用法：testops table-core-preflight <input.json> [--json]\n仅复核本机合成表格材料；不授权、不写入、不启动浏览器、不联网。\n';
const keys = ['version', 'assets', 'runsDir', 'source', 'manifest', 'caseId', 'gateId', 'target', 'fixtureDigests', 'allowedAssets'];
const deny = () => { throw Error('table-core-preflight'); };
function exact(value, fields) {
    return typeof value === 'object' && value !== null && !Array.isArray(value) &&
        Object.keys(value).length === fields.length && fields.every(k => Object.hasOwn(value, k));
}
export function checkedTableConsumerPath(root, value) {
    if (typeof value !== 'string' || !value || value.length > 320)
        return deny();
    const parts = value.split('/');
    if (parts.some(p => !p || p === '.' || p === '..' || /[\\:<>"|?*\p{Cc}]|[. ]$/u.test(p)))
        return deny();
    let path = root;
    for (const part of parts) {
        path = join(path, part);
        if (realpathSync(path) !== path)
            return deny();
    }
    return path;
}
export function runTableCorePreflight(argv, io) {
    let args;
    try {
        args = parseArgs({ args: [...argv], allowPositionals: true, options: {
                json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
            } });
    }
    catch {
        io.stderr(help);
        return ExitCode.Usage;
    }
    if (args.values.help) {
        io.stdout(help);
        return ExitCode.Success;
    }
    const [file] = args.positionals;
    if (!file || args.positionals.length !== 1) {
        io.stderr(help);
        return ExitCode.Usage;
    }
    const emit = (outcome, details) => io.stdout(JSON.stringify({
        reportVersion: 1, outcome, executed: false, browserStarted: false, authorization: 'not-granted', ...details,
    }, null, args.values.json ? undefined : 2) + '\n');
    try {
        const { result } = loadTableCoreConsumerInput(file);
        emit('review-required', {
            executionDigest: result.executionDigest, scope: result.scope, reviewLinks: result.links, fixtureVerification: 'declared-only',
        });
        return ExitCode.Success;
    }
    catch {
        emit('table-core-preflight-rejected');
        return ExitCode.Failure;
    }
}
export function loadTableCoreConsumerInput(file) {
    const requested = resolve(file);
    const root = realpathSync(dirname(requested));
    // 兼容操作系统固定的目录别名；输入文件本身仍由安全读取器拒绝链接。
    const bytes = loadReviewFile(requested, 8192);
    const raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (!exact(raw, keys) || raw.version !== 1 || typeof raw.caseId !== 'string' ||
        typeof raw.gateId !== 'string' || typeof raw.target !== 'string' ||
        !Array.isArray(raw.fixtureDigests) || raw.fixtureDigests.length !== 3 ||
        !Array.isArray(raw.allowedAssets) || raw.allowedAssets.length > 12)
        return deny();
    const [first, second, third] = raw.fixtureDigests;
    if (typeof first !== 'string' || typeof second !== 'string' || typeof third !== 'string')
        return deny();
    const allowedAssets = raw.allowedAssets.map(pin => {
        if (!exact(pin, ['path', 'sha256']) || typeof pin.path !== 'string' || typeof pin.sha256 !== 'string' ||
            !/^\/(?:assets\/index-[A-Za-z0-9_-]+\.(?:js|css))?$/u.test(pin.path))
            return deny();
        return { path: pin.path, sha256: pin.sha256 };
    });
    const input = {
        assets: checkedTableConsumerPath(root, raw.assets), runsDir: checkedTableConsumerPath(root, raw.runsDir),
        source: checkedTableConsumerPath(root, raw.source), manifest: checkedTableConsumerPath(root, raw.manifest),
        caseId: raw.caseId, gateId: raw.gateId, target: raw.target,
        fixtureDigests: [first, second, third], allowedAssets,
    };
    const result = assembleTableCoreRun(input);
    return { root, input, result };
}
