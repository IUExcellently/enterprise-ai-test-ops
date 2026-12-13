import { closeSync, constants, fstatSync, fsyncSync, linkSync, lstatSync, mkdirSync, openSync, readSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { canonicalJson, parseAssetBytes } from '../../core/assets/index.js';
import { verifyProjectScopeReview } from '../../core/project-scope-review/index.js';
import { digestTableBytes } from '../../core/table-intake/review.js';
const digest = /^sha256:[a-f0-9]{64}$/u;
const types = ['index', 'packet', 'scope', 'scope-receipt', 'page-plan', 'api-plan', 'page-graph', 'state-graph', 'business-map', 'observation-drafts', 'interaction-drafts', 'business-expectation', 'assertion-draft-view', 'merged-assertion-draft'];
const limit = 8 * 1024 * 1024;
const fail = (code = 'project-explorer-storage-rejected') => { throw Error(code); };
const enoent = (e) => e instanceof Error && 'code' in e && e.code === 'ENOENT';
const matches = (a, b) => a.ino === b.ino && a.dev === b.dev;
function directory(parent, name, create, privateMode) {
    const path = join(parent, name);
    if (create)
        try {
            mkdirSync(path, { mode: 0o700 });
        }
        catch (e) {
            if (!(e instanceof Error && 'code' in e && e.code === 'EEXIST'))
                throw e;
        }
    const s = lstatSync(path), uid = process.getuid?.();
    if (!s.isDirectory() || realpathSync.native(path) !== path || uid !== undefined && s.uid !== uid ||
        (s.mode & (privateMode ? 0o077 : 0o022)) !== 0)
        return fail();
    return path;
}
function storage(project, create) {
    const root = realpathSync.native(project);
    const s = lstatSync(root), uid = process.getuid?.();
    if (!s.isDirectory() || uid !== undefined && s.uid !== uid || (s.mode & 0o022) !== 0)
        return fail();
    return directory(directory(root, '.testops', create, false), 'explorer', create, true);
}
function flush(root) {
    const fd = openSync(root, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    try {
        fsyncSync(fd);
    }
    finally {
        closeSync(fd);
    }
}
function load(root, name) {
    const dest = join(root, name), first = lstatSync(dest);
    if (!first.isFile() || first.nlink !== 1 || first.size > limit || (first.mode & 0o077) !== 0)
        return fail();
    const fd = openSync(dest, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
        const prev = fstatSync(fd);
        if (!matches(first, prev) || prev.size !== first.size)
            return fail();
        const bytes = Buffer.alloc(prev.size + 1);
        let n = 0;
        while (n < bytes.length) {
            const c = readSync(fd, bytes, n, bytes.length - n, null);
            if (!c)
                break;
            n += c;
        }
        const after = fstatSync(fd), current = lstatSync(dest);
        if (n !== prev.size || !matches(after, current) || after.ctimeMs !== prev.ctimeMs || after.size !== prev.size)
            return fail();
        return bytes.subarray(0, n);
    }
    finally {
        closeSync(fd);
    }
}
function publish(root, name, data, idempotent) {
    if (!data.length || data.length > limit)
        return fail();
    const baseline = lstatSync(root), dest = join(root, name);
    try {
        const existing = load(root, name);
        if (idempotent && existing.equals(data))
            return dest;
        return fail('project-explorer-output-exists');
    }
    catch (e) {
        if (!enoent(e))
            throw e;
    }
    const tmp = join(root, '.stage-' + randomUUID());
    let failure;
    try {
        const fd = openSync(tmp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
        try {
            writeFileSync(fd, data);
            fsyncSync(fd);
        }
        finally {
            closeSync(fd);
        }
        if (!matches(lstatSync(root), baseline))
            fail();
        linkSync(tmp, dest); // 同一文件系统上发布完整字节，目标已存在时不覆盖。
        flush(root);
    }
    catch (e) {
        failure = e;
    }
    try {
        unlinkSync(tmp);
        flush(root);
    }
    catch (e) {
        if (!enoent(e))
            failure ??= e;
    }
    if (failure !== undefined)
        throw failure instanceof Error ? failure : new Error('project-explorer-storage-rejected');
    return dest;
}
const filename = (id) => digest.test(id) ? id.slice(7) + '.json' : fail();
function save(project, kind, data) {
    if (!types.includes(kind))
        return fail();
    const bytes = Buffer.from(canonicalJson({ version: 1, kind, data }) + '\n');
    const id = digestTableBytes(bytes);
    publish(storage(project, true), filename(id), bytes, true);
    return id;
}
export function saveExplorerArtifact(project, kind, data) {
    if (String(kind) === 'scope-receipt')
        return fail('project-scope-receipt-needs-independent-signature');
    return save(project, kind, data);
}
export function readExplorerArtifact(project, id) {
    const bytes = load(storage(project, false), filename(id));
    if (digestTableBytes(bytes) !== id)
        return fail('project-explorer-digest-mismatch');
    const parsed = parseAssetBytes(bytes, 'explorer.json', 'json');
    if (!parsed.ok || !parsed.value || typeof parsed.value !== 'object' || Array.isArray(parsed.value))
        return fail();
    const v = parsed.value;
    if (v.version !== 1 || !Object.hasOwn(v, 'data') || Object.keys(v).length !== 3 || !types.some(k => k === v.kind))
        return fail();
    return { version: 1, kind: v.kind, data: v.data, id };
}
export function writeExplorerExport(project, name, bytes) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,72}\.(?:json|csv|xlsx|md)$/u.test(name))
        return fail();
    return publish(directory(storage(project, true), 'exports', true, true), name, bytes, false);
}
/** 只供独立信任根已配置的宿主调用；项目 JSON 不可指定受信密钥。
 * 已签 D 阶段范围及可重复核验的回执仍不代表脚本、采证或执行批准。
 */
export function saveVerifiedExplorerScope(project, scope, receipt, trust, now) {
    const checked = verifyProjectScopeReview(scope, receipt, trust, now);
    const prior = readExplorerArtifact(project, scope.packetDigest);
    const record = (v) => v && typeof v === 'object' && !Array.isArray(v) ? v : fail();
    const cases = record(record(prior.data).packet).cases;
    if (prior.kind !== 'packet' || !Array.isArray(cases) || canonicalJson(cases.map(c => record(c).id).sort()) !==
        canonicalJson(scope.knownCaseIds))
        return fail();
    return save(project, 'scope-receipt', { scope, checked, receiptBase64: Buffer.from(receipt).toString('base64') });
}
