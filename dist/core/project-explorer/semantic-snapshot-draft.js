import { createHash } from 'node:crypto';
import { parseAssetBytes } from '../assets/parse.js';
function fields(input, names) {
    if (!input || typeof input !== 'object' || Array.isArray(input)
        || Object.keys(input).length !== names.length || !names.every(k => Object.hasOwn(input, k))) {
        throw Error('semantic-draft-invalid-fields');
    }
    return input;
}
function member(value, list) {
    if (!list.some(v => v === value))
        throw Error('semantic-draft-invalid-value');
    return value;
}
/** 从有界、已读取的合成观测序列构造复核问题。不导入页面内容、不验证业务预期、不产生操作指令。 */
export function buildSemanticSnapshotDraft(bytes) {
    if (bytes.length > 32768)
        throw Error('semantic-draft-size-limit');
    const parsed = parseAssetBytes(bytes, 'semantic-snapshot.json', 'json');
    if (!parsed.ok)
        throw Error('semantic-draft-invalid-json');
    const source = fields(parsed.value, ['version', 'kind', 'samples']);
    if (source.version !== 1 || source.kind !== 'synthetic-surface-sequence'
        || !Array.isArray(source.samples) || !source.samples.length || source.samples.length > 128)
        throw Error('semantic-draft-invalid-sequence');
    const samples = source.samples.map((item) => {
        const sample = fields(item, ['surface', 'phase', 'trigger']);
        return {
            surface: member(sample.surface, ['page', 'menu', 'tab', 'dialog', 'drawer', 'detail', 'table', 'form']),
            phase: member(sample.phase, ['loading', 'ready', 'empty', 'error', 'unknown']),
            trigger: member(sample.trigger, ['initial', 'observe', 'open', 'switch', 'close']),
        };
    });
    if (samples[0]?.trigger !== 'initial' || samples.slice(1).some(x => x.trigger === 'initial'))
        throw Error('semantic-draft-invalid-start');
    const cases = [];
    const manual = [];
    let start = 0;
    function finish(end) {
        const first = samples[start], last = samples[end];
        if (last.phase === 'loading' || last.phase === 'unknown')
            manual.push({ at: end, reason: 'unresolved-state' });
        else
            cases.push({ start, end, surface: first.surface, trigger: first.trigger, observed: last.phase, expected: 'unknown' });
    }
    for (let i = 1; i < samples.length; i++) {
        const current = samples[i];
        if (current.trigger !== 'observe') {
            finish(i - 1);
            start = i;
        }
        else if (current.surface !== samples[start].surface)
            throw Error('semantic-draft-unanchored-surface');
        else if (samples[i - 1].phase !== 'loading') {
            finish(i - 1);
            start = i;
        }
    }
    finish(samples.length - 1);
    return { version: 1, kind: 'semantic-snapshot-review-draft',
        sourceSha256: createHash('sha256').update(bytes).digest('hex'), sourceTrust: 'unattested-synthetic-input',
        cases, manual, readyForFormalExecution: false, executed: 0, passed: 0 };
}
