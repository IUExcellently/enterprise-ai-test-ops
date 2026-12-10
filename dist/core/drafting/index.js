import { parseAssetBytes } from '../assets/index.js';
import { traceAssets } from '../traceability/index.js';
export const MAX_OUTLINE_BYTES = 128 * 1024;
function invalid() { throw new Error('invalid-outline'); }
function object(v, names) {
    if (typeof v !== 'object' || v === null || Array.isArray(v) || Object.keys(v).some(k => !names.includes(k)))
        return invalid();
    return v;
}
function list(v, max) { return Array.isArray(v) && v.length <= max ? v : invalid(); }
function key(v) {
    if (typeof v !== 'string' || v.length > 36 || !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(v) || /^(?:req|ac|tc|run|exe|ev|def|policy|con|prn|aux|nul|com[1-9]|lpt[1-9]|constructor|prototype)(?:-|$)/.test(v))
        return invalid();
    return v;
}
function prose(v, max) {
    if (typeof v !== 'string' || !v.trim() || v.length > max || Array.from(v).some(c => c.charCodeAt(0) < 32) || /(?:-----BEGIN .*PRIVATE KEY|Bearer\s+\S+|(?:password|secret|token|api[_-]?key)\s*[:=]\s*\S+)/i.test(v))
        return invalid();
    return v;
}
function choice(v, choices) { return typeof v === 'string' && choices.includes(v) ? v : invalid(); }
/** 离线提纲转换器。键及文件名不依赖输入顺序；上游不得提供审批、代码或任意来源元数据。 */
export function prepareDraft(bytes, createdAt) {
    if (bytes.length > MAX_OUTLINE_BYTES)
        return invalid();
    const parsed = parseAssetBytes(bytes, 'outline.json', 'json');
    if (!parsed.ok)
        return invalid();
    const root = object(parsed.value, ['outlineVersion', 'sourceId', 'requirements', 'criteria', 'cases']);
    if (root.outlineVersion !== 1 || typeof root.sourceId !== 'string' || !/^DOC-[1-9][0-9]{0,11}$/.test(root.sourceId))
        return invalid();
    const origin = { method: 'imported', createdBy: { type: 'program', id: 'testops-draft' }, createdAt, importedFrom: { system: 'local-outline', key: root.sourceId } };
    const entries = [];
    const ids = new Set();
    const add = (kind, dir, id, title, extra) => {
        if (ids.has(id))
            return invalid();
        ids.add(id);
        const doc = { schemaVersion: 1, kind, id, version: 1, title: prose(title, 180), ...extra, origin, review: { status: 'draft' } };
        entries.push({ path: dir + '/' + id + '.json', bytes: new TextEncoder().encode(JSON.stringify(doc, null, 2) + '\n') });
    };
    const reqs = list(root.requirements, 60);
    if (!reqs.length)
        return invalid();
    for (const v of reqs) {
        const r = object(v, ['key', 'title']);
        add('Requirement', 'requirements', 'req-' + key(r.key), r.title, { priority: 'medium' });
    }
    for (const v of list(root.criteria, 120)) {
        const c = object(v, ['key', 'title', 'requirement', 'statement', 'verification']);
        add('AcceptanceCriterion', 'acceptance-criteria', 'ac-' + key(c.key), c.title, { requirement: { id: 'req-' + key(c.requirement), version: 1 }, statement: prose(c.statement, 2000), verification: choice(c.verification, ['manual', 'automated', 'either']) });
    }
    for (const v of list(root.cases, 160)) {
        const t = object(v, ['key', 'title', 'testType', 'covers', 'steps', 'automation']);
        const covers = list(t.covers, 32).map(k => ({ id: 'ac-' + key(k), version: 1 }));
        if (new Set(covers.map(c => c.id)).size !== covers.length)
            return invalid();
        const steps = list(t.steps, 40).map(v => { const s = object(v, ['key', 'action', 'expected']); return { id: key(s.key), action: prose(s.action, 1000), expected: prose(s.expected, 1000) }; });
        const status = choice(t.automation, ['none', 'planned']);
        add('TestCase', 'test-cases', 'tc-' + key(t.key), t.title, { testType: choice(t.testType, ['ui', 'api', 'e2e', 'manual']), priority: 'medium', covers, steps, automation: { status } });
    }
    const trace = traceAssets({ mode: 'collection', entries, files: entries.length, issues: [] });
    return { entries, summary: { requirements: trace.requirements.length, criteria: trace.criteria.length, cases: trace.cases.length,
            missingCriterion: trace.requirements.filter(r => r.missingCriterion).length, missingCase: trace.criteria.filter(c => c.missingCase).length,
            manualCriteria: trace.criteria.filter(c => c.verification === 'manual').length, unmappedCases: trace.cases.filter(t => !t.criteria.length).length } };
}
