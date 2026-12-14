import { createHash } from 'node:crypto';
import { canonicalJson } from '../assets/digest.js';
const deny = () => { throw Error('invalid-efficient-web-plan'); };
const digest = (input) => 'sha256:' + createHash('sha256').update(input).digest('hex');
const isDigest = (x) => typeof x === 'string' && /^sha256:[0-9a-f]{64}$/u.test(x);
const id = (x) => typeof x === 'string' && /^[\p{L}\p{N}_][\p{L}\p{N}_.:-]{0,95}$/u.test(x);
const text = (x) => typeof x === 'string' && x.length <= 256 && !/[\p{Cc}\p{Cs}\u2028\u2029]/u.test(x);
function exact(x, fields) {
    if (!x || typeof x !== 'object' || Array.isArray(x) || Object.getPrototypeOf(x) !== Object.prototype)
        return false;
    const keys = fields.split(' ');
    return Reflect.ownKeys(x).length === keys.length && keys.every(k => Object.getOwnPropertyDescriptor(x, k)?.enumerable === true &&
        Object.hasOwn(Object.getOwnPropertyDescriptor(x, k), 'value'));
}
function list(x, max) {
    if (!Array.isArray(x) || x.length < 1 || x.length > max || Object.keys(x).length !== x.length)
        return deny();
    return Array.from(x);
}
function target(x) {
    if (!exact(x, 'by name') || (x.by !== 'label' && x.by !== 'testid' && x.by !== 'text') ||
        !text(x.name) || !x.name || x.name.trim() !== x.name || x.name.length > 96)
        return deny();
    return { by: x.by, name: x.name };
}
function route(x) {
    if (typeof x !== 'string' || x.length > 256 || !/^\/(?:[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*)?$/u.test(x))
        return deny();
    return x;
}
function step(x) {
    if (exact(x, 'op path') && x.op === 'navigate')
        return { op: x.op, path: route(x.path) };
    if (exact(x, 'op target') && (x.op === 'click' || x.op === 'hover' || x.op === 'blur' || x.op === 'check' || x.op === 'uncheck'))
        return { op: x.op, target: target(x.target) };
    if (exact(x, 'op target key') && x.op === 'press' && x.key === 'Escape')
        return { op: x.op, target: target(x.target), key: x.key };
    if (exact(x, 'op target value') && (x.op === 'fill' || x.op === 'select') && text(x.value)) {
        if (x.op === 'select' && !x.value)
            return deny();
        return { op: x.op, target: target(x.target), value: x.value };
    }
    const response = Boolean(exact(x, 'op source ref digest path expected'));
    if (!exact(x, 'op source ref digest path expected') && !exact(x, 'op source ref digest target expected'))
        return deny();
    if ((x.source !== 'PRD' && x.source !== 'UED') || !id(x.ref) || !isDigest(x.digest))
        return deny();
    const citation = { source: x.source, ref: x.ref, digest: x.digest };
    if (response) {
        if (x.op !== 'expect-response' || typeof x.expected !== 'number' || !Number.isSafeInteger(x.expected) ||
            x.expected < 200 || x.expected > 299)
            return deny();
        return { ...citation, op: x.op, path: route(x.path), expected: x.expected };
    }
    const subject = target(x.target);
    if ((x.op === 'expect-visible' || x.op === 'expect-checked' || x.op === 'expect-enabled' || x.op === 'expect-expanded') && typeof x.expected === 'boolean')
        return { ...citation, op: x.op, target: subject, expected: x.expected };
    if ((x.op === 'expect-text' || x.op === 'expect-value') && text(x.expected))
        return { ...citation, op: x.op, target: subject, expected: x.expected };
    return deny();
}
/** 编译只保留可审材料。引用的内容和真实性仍须独立检查；摘要不是签名。 */
export function compileEfficientWeb(input) {
    if ((!exact(input, 'version caseId steps') && !exact(input, 'version caseId steps sourceFiles')) ||
        input.version !== 1 || !id(input.caseId))
        return deny();
    const plan = { version: 1, caseId: input.caseId, steps: list(input.steps, 100).map(step) };
    if (!plan.steps.at(-1)?.op.startsWith('expect-'))
        return deny();
    const seen = new Set();
    if (Object.hasOwn(input, 'sourceFiles')) {
        plan.sourceFiles = list(input.sourceFiles, 1024).map(file => {
            if (!exact(file, 'path digest') || typeof file.path !== 'string' || file.path.length > 240 ||
                !/^(?:[\p{L}\p{N}_-][\p{L}\p{N}_.-]*\/)*[\p{L}\p{N}_-][\p{L}\p{N}_.-]*\.(?:[cm]?[jt]s|[jt]sx|vue)$/u.test(file.path) ||
                !isDigest(file.digest))
                return deny();
            const folded = file.path.normalize('NFC').toLowerCase();
            if (seen.has(folded))
                return deny();
            seen.add(folded);
            return { path: file.path, digest: file.digest };
        });
    }
    const responses = new Set();
    const citations = new Map();
    const assertions = plan.steps.flatMap((s, i) => {
        if (!('source' in s))
            return [];
        if (s.op === 'expect-response') {
            if (plan.steps[i - 1]?.op !== 'click' || responses.has(s.path))
                return deny();
            responses.add(s.path);
        }
        const key = s.source + ':' + s.ref;
        if (citations.has(key) && citations.get(key) !== s.digest)
            return deny();
        if (plan.sourceFiles?.some(file => file.digest === s.digest))
            return deny();
        citations.set(key, s.digest);
        return [{ step: i + 1, source: s.source, ref: s.ref, digest: s.digest }];
    });
    const serialized = canonicalJson(plan);
    if (Buffer.byteLength(serialized) > 512 * 1024)
        return deny();
    const planDigest = digest('efficient-web:v1\0' + serialized);
    // 只生成受信宿主可调用的模块，不允许自由表达式、导航实现、网络客户端或文件写入。
    const script = 'export default function run({runEfficientWeb,page,pinnedDigest,signal,verifyBoundary,bridge}) {\n' +
        '  return runEfficientWeb(page, ' + serialized.replaceAll('<', '\\u003c') + ', pinnedDigest, signal, verifyBoundary, bridge);\n}';
    return { plan, planDigest, assertions, script, scriptDigest: digest(script),
        executionAuthorized: false, evidenceAuthorized: false, formalReady: false };
}
/** 只核对原始材料字节；不表示正文能推出预期，也不授予使用这些材料的权限。 */
export function verifyEfficientWebSources(input, documents) {
    const { planDigest, assertions } = compileEfficientWeb(input);
    if (!documents.length || documents.length > 100)
        return deny();
    const keys = new Set();
    let total = 0;
    for (const doc of documents) {
        if ((doc.source !== 'PRD' && doc.source !== 'UED') || !(doc.bytes instanceof Uint8Array) ||
            !doc.bytes.length || (total += doc.bytes.length) > 8 * 1024 * 1024)
            return deny();
        const key = doc.source + ':' + digest(doc.bytes);
        if (keys.has(key))
            return deny();
        keys.add(key);
    }
    const required = new Set(assertions.map(a => a.source + ':' + a.digest));
    if (required.size !== keys.size || [...required].some(key => !keys.has(key)))
        return deny();
    return { planDigest, matchedDocuments: keys.size, formalReady: false };
}
