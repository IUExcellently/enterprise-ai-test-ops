// 只核对调用方交付的合成响应样本；不访问网络、不承担用户身份认证和正式执行。
const cases = [
    ['own-record', 200, 'own'],
    ['anonymous', 401, 'none'],
    ['expired', 401, 'none'],
    ['role-denied', 403, 'none'],
    ['other-tenant', 403, 'none'],
    ['internal-error', 500, 'none'],
];
const digestPattern = /^sha256:[0-9a-f]{64}$/;
const fail = () => { throw new Error('无效的离线合成响应样本'); };
function record(v) {
    if (!v || typeof v !== 'object' || Array.isArray(v))
        return fail();
    return v;
}
function exact(v, keys) {
    const r = record(v);
    if (Object.keys(r).length !== keys.length || keys.some(k => !Object.hasOwn(r, k)))
        return fail();
    return r;
}
function sentinelKinds(body) {
    const todo = [body];
    const found = { private: false, debug: false };
    let count = 0;
    while (todo.length) {
        if (++count > 1024)
            return fail();
        const item = todo.pop();
        if (typeof item === 'string') {
            found.private ||= item.includes('SYNTHETIC_PRIVATE_MARKER');
            found.debug ||= item.includes('SYNTHETIC_DEBUG_MARKER');
        }
        else if (item && typeof item === 'object') {
            const entries = Object.entries(item);
            if (entries.length * 2 + todo.length + count > 1024)
                return fail();
            for (const [key, value] of entries)
                todo.push(key, value);
        }
    }
    return found;
}
/** 输入原文仅在内存中检查；输出类别及受限样本编号，不带原值、字段名和自由文字。 */
export function reviewSyntheticPolicySamples(input) {
    if (typeof input !== 'string' || input.length > 32768 || Buffer.byteLength(input) > 32768)
        return fail();
    let raw;
    try {
        raw = JSON.parse(input);
    }
    catch {
        return fail();
    }
    const doc = exact(raw, ['version', 'fixture', 'sourceDigest', 'samples']);
    if (doc.version !== 1 || doc.fixture !== 'synthetic-directory-v1' || typeof doc.sourceDigest !== 'string'
        || doc.sourceDigest.length !== 71 || !digestPattern.test(doc.sourceDigest) || !Array.isArray(doc.samples) || doc.samples.length > cases.length)
        return fail();
    const samples = new Map();
    for (const value of doc.samples) {
        const sample = exact(value, ['scenario', 'status', 'body']);
        const rule = cases.find(([id]) => id === sample.scenario);
        if (!rule || samples.has(rule[0]) || typeof sample.status !== 'number' || !Number.isInteger(sample.status)
            || sample.status < 100 || sample.status > 599)
            return fail();
        samples.set(rule[0], { status: sample.status, body: record(sample.body) });
    }
    const checks = cases.map(([scenario, status, visibility]) => {
        const sample = samples.get(scenario);
        if (!sample)
            return { scenario, verdict: 'missing', findings: [] };
        const findings = [];
        if (sample.status !== status)
            findings.push('status-mismatch');
        // 只接受精确的公开形状；未知字段一律报告类别，不回显名称或值。
        const expected = visibility === 'own' ? { id: 'fixture-person-a', tenant: 'fixture-tenant-a' }
            : { code: status === 401 ? 'NO_SESSION' : status === 403 ? 'FORBIDDEN' : 'INTERNAL_ERROR' };
        if (Object.keys(sample.body).length !== Object.keys(expected).length ||
            !Object.entries(expected).every(([key, v]) => Object.hasOwn(sample.body, key) && sample.body[key] === v))
            findings.push('public-body-mismatch');
        const markers = sentinelKinds(sample.body);
        if (markers.private)
            findings.push('private-marker-exposed');
        if (markers.debug)
            findings.push('debug-marker-exposed');
        return { scenario, verdict: findings.length ? 'mismatch' : 'matches-sample', findings };
    });
    return { version: 1, sourceDigest: doc.sourceDigest, checks, scope: 'offline-synthetic-samples',
        conclusion: checks.some(c => c.verdict === 'mismatch') ? 'mismatch' : checks.some(c => c.verdict === 'missing') ? 'incomplete' : 'matches-samples',
        formalExecution: 'not-run', formalEvidence: false, grantsExecution: false };
}
