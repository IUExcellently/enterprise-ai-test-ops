import { createHash, createPublicKey } from 'node:crypto';
import { closeSync, constants, fstatSync, openSync, readSync, realpathSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { compileSemanticBatch } from '../../adapters/browser-worker/efficient-batch.js';
import { analyzeRuntimeEpochs } from '../../adapters/runtime-structure/epochs.js';
import { designEfficientWeb } from '../../core/generation/efficient-web-design.js';
import { analyzeRuntimeStructure } from '../../adapters/runtime-structure/index.js';
import { correlateRuntime } from '../../adapters/source-driven/runtime-correlation.js';
import { verifyEfficientWebAdmissionV2 } from '../../core/generation/efficient-web-admission.js';
import { prepareWorkflow } from '../../core/efficient-testing/workflow.js';
import { projectEfficientWebObservation } from '../../core/run/efficient-web-observation.js';
import { bindEfficientWebApi } from '../../core/generation/efficient-web-api-bind.js';
import { prepareAssetReuse } from '../../core/efficient-testing/reuse.js';
import { prepareEfficientWebReviewV2 } from '../../core/generation/efficient-web-review-v2.js';
import { buildSourceGraph } from '../../adapters/source-driven/graph.js';
import { prepareEfficientWebHandoff } from '../../core/generation/efficient-web-handoff.js';
import { compileEfficientWeb, verifyEfficientWebSources } from '../../core/generation/efficient-web.js';
import { parseAssetBytes } from '../../core/assets/parse.js';
import { analyzeSources } from '../../adapters/source-driven/index.js';
import { analyzeImpact, routeTestingMode } from '../../core/efficient-testing/index.js';
import { ExitCode } from '../../shared/exit-codes.js';
const HELP = [
    'testops efficient-test route <materials.json>',
    'testops efficient-test source --project <dir> [--prior <snapshot.json>] <relative-source>...',
    'testops efficient-test source-manifest <manifest.json> --project <dir> [--prior <snapshot.json>]',
    'testops efficient-test design-web <design-input.json>',
    'testops efficient-test runtime-epochs <batch-projection.json>',
    'testops efficient-test compile-web <plan.json> [--prd <doc>] [--ued <doc>]',
    'testops efficient-test handoff-web <plan.json> --scope <scope.json> --target <loopback> --viewport <WxH>',
    'testops efficient-test review-web-v2 <plan.json> --scope <scope.json> --prd <doc> [--ued <doc>]',
    'testops efficient-test verify-web-admission <plan.json> --scope <scope.json> --packet <signatures.json> --trust <public-pins.json> --prd <doc> [--ued <doc>]',
    'testops efficient-test workflow <state.json> [--prior <checkpoint.json>]',
    'testops efficient-test report-web-preview <observation-envelope.json>',
    'testops efficient-test bind-web-api <plan.json> --catalog <catalog.json> --catalog-digest <sha256:...> --prd <doc> [--ued <doc>]',
    'testops efficient-test reuse-web <bindings.json> [--prior <snapshot.json>]',
    'testops efficient-test correlate <source-runtime.json>',
    'testops efficient-test runtime <projection.json>',
    'testops efficient-test compile <synthetic-batch.json>',
    '仅产出待审规划数据；不访问浏览器，不执行，不采证。',
].join('\n');
const MAX_FILES = 24;
const MANIFEST_FILES = 256;
const MAX_FILE_BYTES = 256 * 1024;
const MAX_JSON_BYTES = 8 * 1024 * 1024;
const MAX_SOURCE_BYTES = 1024 * 1024;
const INDEX_VERSION = 'source-index-v4-ts6.0.3';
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
function readStrict(path, cap = 128 * 1024) {
    const parsed = parseAssetBytes(readBounded(path, cap), 'input.json', 'json');
    if (!parsed.ok)
        throw new Error('输入必须是无重复键且符合限制的 JSON');
    return parsed.value;
}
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
function readPrior(path, project, aliases) {
    const data = parseJson(path);
    if (!exactRecord(data, ['snapshot', 'snapshotSha256', 'kind', 'impact', 'cache', 'canExecute', 'trust', 'graph']) ||
        data.kind !== 'source-hints' || data.trust !== 'untrusted-planning-hints' || data.canExecute !== false ||
        !exactRecord(data.snapshot, ['version', 'project', 'files', 'aliases']) || data.snapshot.version !== INDEX_VERSION ||
        JSON.stringify(aliases) !== JSON.stringify(data.snapshot.aliases) || data.snapshot.project !== project || !Array.isArray(data.snapshot.files) ||
        data.snapshot.files.length > MANIFEST_FILES || !data.snapshot.files.every(isSourceRecord) ||
        new Set(data.snapshot.files.map(file => file.path)).size !== data.snapshot.files.length ||
        data.snapshotSha256 !== sha256(JSON.stringify(data.snapshot))) {
        throw new Error('来源快照损坏、不兼容或来自不同工作目录');
    }
    return data.snapshot.files;
}
function fromManifest(project, path, prior) {
    const data = readStrict(path);
    if ((!exactRecord(data, ['version', 'files']) && !exactRecord(data, ['version', 'files', 'aliases'])) ||
        data.version !== 1 || !Array.isArray(data.files) || !data.files.every(sourcePath)) {
        throw new Error('必须明确提供版本 1 的源码清单，禁止自动扫描');
    }
    return indexSources(project, data.files, prior, true, data.aliases);
}
function indexSources(projectArg, args, priorFile, manifest = false, aliases = {}) {
    const limit = manifest ? MANIFEST_FILES : MAX_FILES;
    const inputRoot = resolve(projectArg);
    const root = realpathSync.native(inputRoot);
    if (inputRoot !== root || !statSync(root).isDirectory())
        throw new Error('项目目录必须为非符号链接的实际目录');
    if (args.length < 1 || args.length > limit || !args.every(sourcePath) ||
        new Set(args.map(path => path.normalize('NFC').toLowerCase())).size !== args.length) {
        throw new Error(`必须提供 1 至 ${limit} 个不同且明确的项目相对源码路径`);
    }
    const project = sha256(root);
    const prior = priorFile === undefined ? [] : readPrior(priorFile, project, aliases);
    const priorMap = new Map(prior.map(file => [file.path, file]));
    let totalBytes = 0;
    let reused = 0;
    const sorted = [...args].sort();
    const files = [];
    let batches = 0;
    let snapshotBytes = 0;
    // 每次解析一个有界分片；热缓存只核对字节，完整影响图仍跨分片重建。
    let pending = [];
    let pendingBytes = 0;
    function append(file) {
        snapshotBytes += Buffer.byteLength(JSON.stringify(file));
        if (snapshotBytes > MAX_JSON_BYTES)
            throw new Error('源码事实过多，请缩小范围');
        files.push(file);
    }
    function flush() {
        if (!pending.length)
            return;
        const parsed = analyzeSources(pending).files;
        if (parsed.length !== pending.length)
            throw new Error('源码分片结果缺项');
        for (const [i, row] of parsed.entries()) {
            if (!isSourceRecord(row) || row.sha256 !== pending[i].digest || row.path !== pending[i].path) {
                throw new Error('源码索引输出不符合当前快照契约');
            }
            append(row);
        }
        batches++;
        pending = [];
        pendingBytes = 0;
    }
    for (const path of sorted) {
        const bytes = readBounded(join(root, path), MAX_FILE_BYTES);
        totalBytes += bytes.length;
        if (totalBytes > MAX_SOURCE_BYTES * (manifest ? 8 : 1))
            throw new Error('项目源码总量超出本次分析限制');
        const digest = sha256(bytes);
        const cached = priorMap.get(path);
        if (cached?.sha256 === digest) {
            reused++;
            append(cached);
            continue;
        }
        if (pending.length >= MAX_FILES || pendingBytes + bytes.length > MAX_SOURCE_BYTES)
            flush();
        pending.push({ path, content: utf8.decode(bytes), digest });
        pendingBytes += bytes.length;
    }
    flush();
    files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
    const graph = buildSourceGraph(files, aliases);
    const snapshot = { version: INDEX_VERSION, project, files, aliases };
    const impact = analyzeImpact(prior, files);
    return {
        kind: 'source-hints', trust: 'untrusted-planning-hints', snapshot, snapshotSha256: sha256(JSON.stringify(snapshot)),
        impact, graph, cache: { reused, indexed: files.length - reused, batches }, canExecute: false,
    };
}
export function runEfficientTesting(argv, io) {
    if (argv.length === 0 || (argv.length === 1 && argv[0] === '--help')) {
        io.stdout(HELP + '\n');
        return ExitCode.Success;
    }
    const [mode, ...args] = argv;
    const singleFileMode = ['route', 'runtime', 'compile', 'compile-web', 'handoff-web', 'review-web-v2', 'reuse-web', 'correlate', 'workflow', 'report-web-preview', 'bind-web-api', 'verify-web-admission', 'runtime-epochs', 'design-web'].includes(mode ?? '');
    const validOptions = mode === 'compile-web' ? ['prd', 'ued'] : mode === 'handoff-web' ? ['scope', 'target', 'viewport']
        : mode === 'review-web-v2' ? ['prd', 'ued', 'scope'] : mode === 'reuse-web' || mode === 'workflow' ? ['prior']
            : mode === 'bind-web-api' ? ['prd', 'ued', 'catalog', 'catalog-digest']
                : mode === 'verify-web-admission' ? ['prd', 'ued', 'scope', 'packet', 'trust']
                    : singleFileMode ? [] : ['project', 'prior'];
    let parsed;
    try {
        parsed = parseArgs({ args, allowPositionals: true, strict: true, options: {
                project: { type: 'string' }, prior: { type: 'string' },
                prd: { type: 'string' }, ued: { type: 'string' },
                packet: { type: 'string' }, trust: { type: 'string' },
                catalog: { type: 'string' }, 'catalog-digest': { type: 'string' },
                scope: { type: 'string' }, target: { type: 'string' }, viewport: { type: 'string' },
            } });
        if (Object.keys(parsed.values).some(key => !validOptions.includes(key)) ||
            (singleFileMode && parsed.positionals.length !== 1) ||
            (mode === 'review-web-v2' && (!parsed.values.scope || (!parsed.values.prd && !parsed.values.ued))) ||
            (mode === 'verify-web-admission' && (!parsed.values.scope || !parsed.values.packet || !parsed.values.trust ||
                (!parsed.values.prd && !parsed.values.ued))) ||
            (mode === 'bind-web-api' && (!parsed.values.catalog || !parsed.values['catalog-digest'] || (!parsed.values.prd && !parsed.values.ued))) ||
            (mode === 'handoff-web' && (!parsed.values.scope || !parsed.values.target || !parsed.values.viewport)) ||
            (mode === 'source' && (!parsed.values.project || !parsed.positionals.length)) ||
            (mode === 'source-manifest' && (!parsed.values.project || parsed.positionals.length !== 1)) ||
            (mode !== 'source' && mode !== 'source-manifest' && !singleFileMode))
            throw new Error('用法无效');
    }
    catch {
        io.stderr(HELP + '\n');
        return ExitCode.Usage;
    }
    try {
        const first = parsed.positionals[0];
        const readDocuments = () => [
            ...(parsed.values.prd ? [{ source: 'PRD', bytes: readBounded(parsed.values.prd, 4 * 1024 * 1024) }] : []),
            ...(parsed.values.ued ? [{ source: 'UED', bytes: readBounded(parsed.values.ued, 4 * 1024 * 1024) }] : []),
        ];
        const compileWeb = () => {
            const compiled = compileEfficientWeb(readStrict(first));
            const documents = readDocuments();
            return { ...compiled, sourceByteCheck: documents.length ? verifyEfficientWebSources(compiled.plan, documents) : null };
        };
        const correlate = () => {
            const input = readStrict(first, 1024 * 1024);
            if (!exactRecord(input, ['files', 'runtime', 'keys']) || !Array.isArray(input.files) ||
                input.files.length > MANIFEST_FILES || !input.files.every(isSourceRecord))
                throw new Error('关联材料不符合索引契约');
            return correlateRuntime(input.files, input.runtime, input.keys);
        };
        const observationPreview = () => {
            const input = readStrict(first, 512 * 1024);
            if (!exactRecord(input, ['plan', 'outcome', 'binding']))
                throw new Error('结果预览输入不符合契约');
            return projectEfficientWebObservation(input.plan, input.outcome, input.binding);
        };
        const verifyAdmission = () => {
            const packet = readStrict(parsed.values.packet, 8192);
            const trust = readStrict(parsed.values.trust, 8192);
            if (!exactRecord(packet, ['binding', 'reviewer', 'authorizer']) ||
                !exactRecord(trust, ['reviewer', 'authorizer']))
                throw new Error('验签材料不符合契约');
            const pin = (input) => {
                if (!exactRecord(input, ['author', 'publicSpki', 'keyDigest']) || typeof input.author !== 'string' ||
                    typeof input.publicSpki !== 'string' || !/^[A-Za-z0-9+/]{59}=$/.test(input.publicSpki)) {
                    throw new Error('必须明确提供 Ed25519 公钥原件及固定摘要');
                }
                const bytes = Buffer.from(input.publicSpki, 'base64');
                if (bytes.toString('base64') !== input.publicSpki || input.keyDigest !== 'sha256:' + sha256(bytes)) {
                    throw new Error('公钥摘要不匹配');
                }
                return { author: input.author, key: createPublicKey({ key: bytes, type: 'spki', format: 'der' }) };
            };
            const signature = (input) => {
                if (typeof input !== 'string' || !/^[A-Za-z0-9+/]{86}==$/.test(input))
                    throw new Error('签章格式不完整');
                const bytes = Buffer.from(input, 'base64');
                if (bytes.toString('base64') !== input)
                    throw new Error('签章必须按原字节的规范编码提交');
                return bytes;
            };
            const candidate = verifyEfficientWebAdmissionV2(readStrict(first), readBounded(parsed.values.scope, 128 * 1024), readDocuments(), packet.binding, { reviewer: pin(trust.reviewer), authorizer: pin(trust.authorizer) }, { reviewer: signature(packet.reviewer), authorizer: signature(packet.authorizer) }, Date.now());
            return { ...candidate, trustSource: 'caller-supplied-public-pins' };
        };
        const result = mode === 'source-manifest' ? fromManifest(parsed.values.project, first, parsed.values.prior)
            : mode === 'compile-web' ? compileWeb()
                : mode === 'design-web' ? designEfficientWeb(readStrict(first, 512 * 1024))
                    : mode === 'runtime-epochs' ? analyzeRuntimeEpochs(readStrict(first, 512 * 1024))
                        : mode === 'review-web-v2' ? prepareEfficientWebReviewV2(readStrict(first), readBounded(parsed.values.scope, 128 * 1024), readDocuments())
                            : mode === 'verify-web-admission' ? verifyAdmission()
                                : mode === 'workflow' ? prepareWorkflow(readStrict(first), parsed.values.prior ? readStrict(parsed.values.prior) : undefined)
                                    : mode === 'report-web-preview' ? observationPreview()
                                        : mode === 'bind-web-api' ? bindEfficientWebApi(readStrict(first), readDocuments(), readBounded(parsed.values.catalog, 128 * 1024), parsed.values['catalog-digest'])
                                            : mode === 'reuse-web' ? prepareAssetReuse(readStrict(first), parsed.values.prior ? readStrict(parsed.values.prior, 512 * 1024) : undefined)
                                                : mode === 'correlate' ? correlate()
                                                    : mode === 'handoff-web' ? prepareEfficientWebHandoff(readStrict(first), readBounded(parsed.values.scope, 24 * 1024), parsed.values.target, [parsed.values.viewport])
                                                        : mode === 'route' ? routeTestingMode(parseJson(first, 4096))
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
