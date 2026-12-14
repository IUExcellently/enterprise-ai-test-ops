import { createHash } from 'node:crypto';
import { canonicalJson } from '../assets/digest.js';
const scope = ['projectDigest', 'policyDigest', 'runtimeDigest', 'reviewerDigest'];
const progress = ['sourceDigest', 'oracleDigest', 'planDigest', 'scriptDigest', 'reviewDigest', 'admissionDigest', 'hostDigest', 'reportDigest'];
const statuses = ['not-submitted', 'submitted', 'unknown', 'recorded'];
function invalid() { throw new Error('工作流材料不一致或进度回退，请保留原记录并人工对账，禁止重放'); }
function exact(value, keys) {
    if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype ||
        Reflect.ownKeys(value).length !== keys.length || !keys.every(key => {
        const desc = Object.getOwnPropertyDescriptor(value, key);
        return desc?.enumerable && Object.hasOwn(desc, 'value');
    }))
        return invalid();
    return value;
}
function read(value) {
    const data = exact(value, ['version', 'dispatch', ...scope, ...progress]);
    if (data.version !== 1 || !statuses.some(s => s === data.dispatch))
        return invalid();
    for (const key of [...scope, ...progress]) {
        const field = data[key];
        if (field === null && progress.some(k => k === key))
            continue;
        if (typeof field !== 'string' || !/^sha256:[0-9a-f]{64}$/u.test(field))
            return invalid();
    }
    const snapshot = { ...data };
    let gap = false;
    for (const key of progress) {
        if (snapshot[key] === null)
            gap = true;
        else if (gap)
            return invalid();
    }
    if ((snapshot.planDigest === null) !== (snapshot.scriptDigest === null) ||
        (snapshot.sourceDigest !== null && snapshot.sourceDigest === snapshot.oracleDigest) ||
        (snapshot.dispatch !== 'not-submitted' && !snapshot.hostDigest) ||
        (snapshot.reportDigest !== null && snapshot.dispatch !== 'recorded'))
        return invalid();
    return snapshot;
}
function route(s) {
    if (s.dispatch === 'unknown' || s.dispatch === 'submitted')
        return ['blocked', 'reconcile-submission'];
    if (s.dispatch === 'recorded')
        return s.reportDigest ?
            ['user-action', 'verify-native-report-and-gate'] : ['blocked', 'read-native-report'];
    if (!s.sourceDigest)
        return ['planning', 'index-source'];
    if (!s.oracleDigest)
        return ['user-action', 'bind-independent-oracle'];
    if (!s.planDigest)
        return ['planning', 'compile-web'];
    if (!s.reviewDigest)
        return ['planning', 'preflight-web-v2'];
    if (!s.admissionDigest)
        return ['user-action', 'request-independent-admission'];
    if (!s.hostDigest)
        return ['blocked', 'check-protected-host'];
    return ['blocked', 'verify-admission-and-host'];
}
function describe(snapshot) {
    const [state, nextAction] = route(snapshot);
    const snapshotDigest = 'sha256:' + createHash('sha256').update('workflow:v1\0' + canonicalJson(snapshot)).digest('hex');
    return { state, nextAction, snapshot, snapshotDigest, executionAuthorized: false,
        evidenceAuthorized: false, dispatchAllowed: false, replayAllowed: false };
}
/** 仅提示材料缺口。摘要不是审签、隔离或门禁证明；派发状态必须由宿主与原生账本另行核对。 */
export function prepareWorkflow(input, prior) {
    const current = read(input);
    if (prior !== undefined) {
        const saved = exact(prior, ['state', 'nextAction', 'snapshot', 'snapshotDigest', 'executionAuthorized',
            'evidenceAuthorized', 'dispatchAllowed', 'replayAllowed']);
        const old = read(saved.snapshot);
        for (const [key, value] of Object.entries(describe(old)))
            if (key !== 'snapshot' && saved[key] !== value)
                return invalid();
        for (const key of [...scope, ...progress])
            if (old[key] !== null && old[key] !== current[key])
                return invalid();
        if ((old.dispatch === 'unknown' && current.dispatch === 'submitted') ||
            (old.dispatch === 'recorded' && current.dispatch !== 'recorded') ||
            (old.dispatch !== 'not-submitted' && current.dispatch === 'not-submitted'))
            return invalid();
    }
    return describe(current);
}
