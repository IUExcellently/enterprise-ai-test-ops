import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, openSync, readSync, realpathSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { compileSemanticBatch } from '../../adapters/browser-worker/efficient-batch.js';
import { analyzeRuntimeStructure } from '../../adapters/runtime-structure/index.js';
import { analyzeSources } from '../../adapters/source-driven/index.js';
import { analyzeImpact, routeTestingMode } from '../../core/efficient-testing/index.js';
import { ExitCode } from '../../shared/exit-codes.js';
const HELP = [
    'testops efficient-test route <materials.json>',
    'testops efficient-test source --project <dir> [--prior <snapshot.json>] <relative-source>...',
    'testops efficient-test runtime <projection.json>',
    'testops efficient-test compile <synthetic-batch.json>',
    '仅产出待审规划数据；不访问浏览器，不执行，不采证。',
].join('\n');
const MAX_FILES = 24;
const MAX_FILE_BYTES = 256 * 1024;
const MAX_JSON_BYTES = 8 * 1024 * 1024;
const MAX_SOURCE_BYTES = 1024 * 1024;
const INDEX_VERSION = 'source-index-v1-ts6.0.3';
function sha256(input) {
    return createHash('sha256').update(input).digest('hex');
}
function readBounded(inputPath, cap) {
    const path = resolve(inputPath);
    // 不支持以链接、管道或设备文件提供内容。读取前后核对同一路径与文件版本。
    if (realpathSync.native(path) !== path)
        throw new Error('输入路径不能经过符号链接');
    const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    try {
        const before = fstatSync(fd, { bigint: true });
        if (!before.isFile() || before.nlink !== 1n || before.size > BigInt(cap)) {
            throw new Error('输入不是单链接普通文件或超出大小限制');
        }
        const data = Buffer.alloc(Number(before.size) + 1);
        let size = 0;
        while (size < data.length) {
            const count = readSync(fd, data, size, data.length - size, size);
            if (count === 0)
                break;
            size += count;
        }
        const after = fstatSync(fd, { bigint: true });
        const named = statSync(path, { bigint: true });
        if (realpathSync.native(path) !== path || size !== Number(before.size) ||
            before.size !== after.size || before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs ||
            named.dev !== after.dev || named.ino !== after.ino || named.nlink !== 1n) {
            throw new Error('输入在读取时发生变化');
        }
        return data.subarray(0, size);
    }
    finally {
        closeSync(fd);
    }
}
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const parseJson = (path, cap = MAX_JSON_BYTES) => JSON.parse(utf8.decode(readBounded(path, cap)));
function sourcePath(input) {
    return typeof input === 'string' && input.length <= 240 &&
        input.split('/').every(part => !part.startsWith('.') && /^[\p{L}\p{N}_-][\p{L}\p{N}_.-]*$/u.test(part) &&
            !part.endsWith('.') && !part.endsWith(' ') &&
            !/^(?:node_modules|dist|coverage)$/i.test(part) &&
            !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)) &&
        /\.(?:[cm]?[jt]s|[jt]sx|vue)$/.test(input);
}
function exactRecord(value, keys) {
    return typeof value === 'object' && value !== null && !Array.isArray(value) &&
        Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}
function isDigest(value) { return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value); }
function safeText(value) {
    return typeof value === 'string' && value.length <= 512 && [...value].every(char => char.charCodeAt(0) > 31 && char.charCodeAt(0) !== 127);
}
function safeStrings(value) {
    return Array.isArray(value) && value.length <= 1024 && value.every(safeText);
}
function isSourceRecord(value) {
    return exactRecord(value, ['path', 'sha256', 'dependencies', 'facts', 'unresolved']) &&
        sourcePath(value.path) && isDigest(value.sha256) && safeStrings(value.dependencies) &&
        safeStrings(value.unresolved) && Array.isArray(value.facts) && value.facts.length <= 4096 &&
        value.facts.every(fact => exactRecord(fact, ['kind', 'name', 'owner', 'line']) && safeText(fact.kind) &&
            safeText(fact.name) && safeText(fact.owner) && typeof fact.line === 'number' &&
            Number.isSafeInteger(fact.line) && fact.line > 0);
}
function readPrior(path, project) {
    const data = parseJson(path);
    if (!exactRecord(data, ['snapshot', 'snapshotSha256', 'kind', 'impact', 'cache', 'canExecute', 'trust']) ||
        data.kind !== 'source-hints' || data.trust !== 'untrusted-planning-hints' || data.canExecute !== false ||
        !exactRecord(data.snapshot, ['version', 'project', 'files']) || data.snapshot.version !== INDEX_VERSION ||
        data.snapshot.project !== project || !Array.isArray(data.snapshot.files) ||
        data.snapshot.files.length > MAX_FILES || !data.snapshot.files.every(isSourceRecord) ||
        new Set(data.snapshot.files.map(file => file.path)).size !== data.snapshot.files.length ||
        data.snapshotSha256 !== sha256(JSON.stringify(data.snapshot))) {
        throw new Error('来源快照损坏、不兼容或来自不同工作目录');
    }
    return data.snapshot.files;
}
function indexSources(projectArg, args, priorFile) {
    const inputRoot = resolve(projectArg);
    const root = realpathSync.native(inputRoot);
    if (inputRoot !== root || !statSync(root).isDirectory())
        throw new Error('项目目录必须为非符号链接的实际目录');
    if (args.length < 1 || args.length > MAX_FILES || !args.every(sourcePath) ||
        new Set(args.map(path => path.normalize('NFC').toLowerCase())).size !== args.length) {
        throw new Error('必须提供 1 至 24 个不同且明确的项目相对源码路径');
    }
    const project = sha256(root);
    const prior = priorFile === undefined ? [] : readPrior(priorFile, project);
    const priorMap = new Map(prior.map(file => [file.path, file]));
    let totalBytes = 0;
    let reused = 0;
    const files = [...args].sort().map(path => {
        const bytes = readBounded(join(root, path), MAX_FILE_BYTES);
        totalBytes += bytes.length;
        if (totalBytes > MAX_SOURCE_BYTES)
            throw new Error('项目源码总量超出本次分析限制');
        const digest = sha256(bytes);
        const cached = priorMap.get(path);
        if (cached?.sha256 === digest) {
            reused++;
            return cached;
        }
        const result = analyzeSources([{ path, content: utf8.decode(bytes) }]).files[0];
        if (!isSourceRecord(result) || result.sha256 !== digest || result.path !== path) {
            throw new Error('源码索引输出不符合当前快照契约');
        }
        return result;
    });
    const snapshot = { version: INDEX_VERSION, project, files };
    const impact = analyzeImpact(prior, files);
    return {
        kind: 'source-hints', trust: 'untrusted-planning-hints', snapshot, snapshotSha256: sha256(JSON.stringify(snapshot)),
        impact, cache: { reused, indexed: files.length - reused }, canExecute: false,
    };
}
export function runEfficientTesting(argv, io) {
    if (argv.length === 0 || (argv.length === 1 && argv[0] === '--help')) {
        io.stdout(HELP + '\n');
        return ExitCode.Success;
    }
    const [mode, ...args] = argv;
    const singleFileMode = mode === 'route' || mode === 'runtime' || mode === 'compile';
    let parsed;
    try {
        parsed = parseArgs({ args, allowPositionals: true, strict: true, options: {
                project: { type: 'string' }, prior: { type: 'string' },
            } });
        if ((singleFileMode && (parsed.positionals.length !== 1 || Object.keys(parsed.values).length !== 0)) ||
            (mode === 'source' && (!parsed.values.project || !parsed.positionals.length)) ||
            (mode !== 'source' && !singleFileMode))
            throw new Error('用法无效');
    }
    catch {
        io.stderr(HELP + '\n');
        return ExitCode.Usage;
    }
    try {
        const first = parsed.positionals[0];
        const result = mode === 'route' ? routeTestingMode(parseJson(first, 4096))
            : mode === 'runtime' ? analyzeRuntimeStructure(parseJson(first, 128 * 1024))
                : mode === 'compile' ? compileSemanticBatch(parseJson(first, 24 * 1024))
                    : indexSources(parsed.values.project, parsed.positionals, parsed.values.prior);
        const output = JSON.stringify(result);
        if (Buffer.byteLength(output) + 1 > MAX_JSON_BYTES)
            throw new Error('输出超出快照大小限制');
        io.stdout(output + '\n');
        return ExitCode.Success;
    }
    catch (error) {
        // 不输出源码、输入路径、JSON 解析上下文或系统错误中的本机信息。
        const message = error instanceof Error && /^[\p{Script=Han}]/u.test(error.message)
            ? error.message : '本地文件无法安全读取或输入格式无效';
        io.stderr(`测试规划失败：${message}\n`);
        return ExitCode.Failure;
    }
}
