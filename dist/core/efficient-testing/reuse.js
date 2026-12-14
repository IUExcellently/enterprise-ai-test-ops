import { createHash } from 'node:crypto';
import { canonicalJson } from '../assets/digest.js';
import { compileEfficientWeb } from '../generation/efficient-web.js';
const fields = ['projectDigest', 'graphDigest', 'runtimeDigest', 'adapterDigest', 'policyDigest'];
const bindings = [...fields, 'browser', 'browserVersion', 'viewport'];
const invalid = () => { throw new Error('复用材料不完整、冲突或超过预算'); };
const hash = (data) => 'sha256:' + createHash('sha256').update('asset-reuse:v1\0' + canonicalJson(data)).digest('hex');
function record(value, keys) {
    if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype ||
        Reflect.ownKeys(value).length !== keys.length || !keys.every(key => {
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        return descriptor?.enumerable && Object.hasOwn(descriptor, 'value');
    }))
        return invalid();
    return value;
}
function digest(value) {
    if (typeof value !== 'string' || !/^sha256:[a-f0-9]{64}$/u.test(value))
        return invalid();
    return value;
}
function list(value) {
    if (!Array.isArray(value) || !value.length || value.length > 128 || Object.keys(value).length !== value.length)
        return invalid();
    return Array.from(value);
}
function context(input) {
    const { browser, browserVersion, version } = input;
    const { width, height, dpr } = record(input.viewport, ['width', 'height', 'dpr']);
    if (version !== 1 || browser !== 'chromium' || typeof browserVersion !== 'string' ||
        !/^\d{1,6}(?:\.\d{1,6}){1,3}$/u.test(browserVersion) ||
        typeof width !== 'number' || typeof height !== 'number' || typeof dpr !== 'number' ||
        !Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 ||
        width > 16384 || height > 16384 || !Number.isFinite(dpr) || dpr <= 0 || dpr > 8)
        return invalid();
    return { version, browser, browserVersion, viewport: { width, height, dpr },
        projectDigest: digest(input.projectDigest), graphDigest: digest(input.graphDigest),
        runtimeDigest: digest(input.runtimeDigest), adapterDigest: digest(input.adapterDigest), policyDigest: digest(input.policyDigest) };
}
function unique(map, key, value) {
    if (map.has(key) && map.get(key) !== value)
        return invalid();
    map.set(key, value);
}
function current(input) {
    const data = record(input, ['version', ...bindings, 'plans']);
    const env = context(data);
    const sourceDigests = new Set();
    const files = new Map(), refs = new Map(), ids = new Set();
    let bytes = 0;
    const cases = list(data.plans).map(raw => {
        const { plan, scriptDigest, planDigest, assertions } = compileEfficientWeb(raw);
        bytes += Buffer.byteLength(canonicalJson(plan));
        if (bytes > 2 * 1024 * 1024 || !plan.sourceFiles?.length || ids.has(plan.caseId))
            return invalid();
        ids.add(plan.caseId);
        for (const file of plan.sourceFiles) {
            unique(files, file.path.normalize('NFC').toLowerCase(), file.path + ':' + file.digest);
            sourceDigests.add(file.digest);
        }
        for (const item of assertions)
            unique(refs, item.source + ':' + item.ref, item.digest);
        // 不持久化填充值、正文、脚本或页面快照；按步骤绑定引用，计划摘要另含完整断言。
        return { caseId: plan.caseId, sourceDigest: hash(plan.sourceFiles), oracleDigest: hash(assertions), planDigest, scriptDigest };
    });
    for (const oracle of refs.values())
        if (sourceDigests.has(oracle))
            return invalid();
    return { ...env, cases };
}
function previous(prior) {
    const output = record(prior, ['snapshot', 'snapshotDigest', 'impact', 'executionAuthorized', 'evidenceAuthorized', 'maySkipRegression']);
    if (output.executionAuthorized !== false || output.evidenceAuthorized !== false || output.maySkipRegression !== false)
        return invalid();
    const data = record(output.snapshot, ['version', ...bindings, 'cases']);
    const env = context(data);
    const ids = new Set();
    const cases = list(data.cases).map(raw => {
        const item = record(raw, ['caseId', 'sourceDigest', 'oracleDigest', 'planDigest', 'scriptDigest']);
        const { caseId } = item;
        if (typeof caseId !== 'string' || !/^[_\p{L}\p{N}][\p{L}\p{N}_.:-]{0,95}$/u.test(caseId) || ids.has(caseId))
            return invalid();
        ids.add(caseId);
        return { caseId, sourceDigest: digest(item.sourceDigest), oracleDigest: digest(item.oracleDigest),
            planDigest: digest(item.planDigest), scriptDigest: digest(item.scriptDigest) };
    });
    const snapshot = { ...env, cases };
    if (hash(snapshot) !== output.snapshotDigest)
        return invalid();
    return snapshot;
}
/** 调用者提供的上下文摘要不是授权或签名。候选仅供复用设计，不能据此裁剪回归。 */
export function prepareAssetReuse(input, prior) {
    const snapshot = current(input);
    const old = prior === undefined ? undefined : previous(prior);
    const changedBindings = bindings.filter(k => !old || canonicalJson(old[k]) !== canonicalJson(snapshot[k]));
    const byId = new Map(old?.cases.map(item => [item.caseId, item]));
    const redesign = [], reuseCandidates = [];
    for (const item of snapshot.cases) {
        const before = byId.get(item.caseId);
        if (changedBindings.length || !before || hash(before) !== hash(item))
            redesign.push(item.caseId);
        else
            reuseCandidates.push(item.caseId);
        byId.delete(item.caseId);
    }
    return { snapshot, snapshotDigest: hash(snapshot), impact: { changedBindings, removed: [...byId.keys()], redesign, reuseCandidates },
        executionAuthorized: false, evidenceAuthorized: false, maySkipRegression: false };
}
