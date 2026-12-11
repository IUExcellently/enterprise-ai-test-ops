import { createHash } from 'node:crypto';
import { canonicalJson, indexAssets, parseAssetBytes } from '../assets/index.js';
import { prepareDraft } from '../drafting/index.js';
const kinds = ['requirement', 'excel', 'contract', 'design', 'standard', 'source', 'observation', 'inference', 'unknown'];
const levels = ['critical', 'high', 'medium', 'low'];
const modes = ['ui', 'api', 'e2e', 'manual'];
export const EXPLORER_DRAFT_BYTES = 128 * 1024;
function invalid() { throw new Error('invalid-explorer-draft'); }
function obj(v, names) {
    if (v === null || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).some(k => !names.includes(k)))
        return invalid();
    return v;
}
function list(v, n) { return Array.isArray(v) && v.length <= n ? v : invalid(); }
function prose(v, n) {
    return typeof v === 'string' && v === v.trim() && v.length > 0 && v.length <= n && !Array.from(v).some(c => c.charCodeAt(0) < 32) && !/[\u007f\u202a-\u202e\u2066-\u2069]/u.test(v) && !/(?:-----BEGIN .*PRIVATE KEY|Bearer\s+\S+|(?:password|secret|token|api[_-]?key)\s*[:=]\s*\S+)/i.test(v) ? v : invalid();
}
function key(v) { const s = prose(v, 36); return /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(s) && !/^(?:req|ac|tc|run|exe|ev|def|policy|con|prn|aux|nul|com[1-9]|lpt[1-9]|constructor|prototype)(?:-|$)/.test(s) ? s : invalid(); }
function pick(v, options) { return options.includes(v) ? v : invalid(); }
function unique(items) { return new Set(items).size === items.length ? items : invalid(); }
function dict(items) { unique(items.map(i => i.id)); return new Map(items.map(i => [i.id, i])); }
function requireId(m, id) { return m.get(id) ?? invalid(); }
function status(kind) {
    if (kind === 'unknown')
        return 'unknown';
    if (kind === 'observation' || kind === 'source')
        return 'characterization';
    if (kind === 'inference')
        return 'inferred';
    if (kind === 'requirement')
        return 'declared-requirement';
    return 'documented-expectation';
}
function optionalRefs(v) { return v === undefined ? [] : unique(list(v, 16).map(key)); }
function optionalText(v) { return v === undefined ? [] : unique(list(v, 8).map(t => prose(t, 240))); }
function locator(v) {
    const s = prose(v, 180);
    // 仅呈现逻辑锚点，不读取其内容；排除绝对路径、URI、父目录和凭据参数。
    return /^(?:[.~/\\]|[a-zA-Z]:|[a-zA-Z][a-zA-Z\d+.-]*:\/\/)/.test(s) || /[?@%\\]/.test(s) || s.split('/').includes('..') ? invalid() : s;
}
/** 离线验证宿主的业务地图与用例草案。来源类别是提交者的声明，不是人审或执行凭据。 */
export function prepareExplorerCases(bytes, createdAt) {
    if (bytes.length > EXPLORER_DRAFT_BYTES || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(createdAt) || !Number.isFinite(Date.parse(createdAt)))
        return invalid();
    const p = parseAssetBytes(bytes, 'explorer.json', 'json');
    if (!p.ok)
        return invalid();
    const root = obj(p.value, ['version', 'sourceId', 'sources', 'features', 'claims', 'cases']);
    if (root.version !== 1 || typeof root.sourceId !== 'string' || !/^DOC-[1-9][0-9]{0,11}$/.test(root.sourceId))
        return invalid();
    const sources = list(root.sources, 48).map(v => {
        const s = obj(v, ['id', 'kind', 'locator', 'digest']);
        const kind = pick(s.kind, kinds);
        if (typeof s.digest !== 'string' || !/^sha256:[0-9a-f]{64}$/.test(s.digest))
            return invalid();
        return { id: key(s.id), kind, locator: locator(s.locator), digest: s.digest, basis: status(kind) };
    });
    const bySource = dict(sources);
    const features = list(root.features, 48).map(v => {
        const f = obj(v, ['id', 'module', 'title', 'sourceIds']);
        const sourceIds = unique(list(f.sourceIds, 48).map(key));
        if (!sourceIds.length)
            return invalid();
        for (const ref of sourceIds)
            requireId(bySource, ref);
        return { id: key(f.id), module: prose(f.module, 100), title: prose(f.title, 160), sourceIds };
    });
    const byFeature = dict(features);
    const rawClaims = list(root.claims, 96).map(v => {
        const c = obj(v, ['id', 'featureId', 'subject', 'statement', 'sourceId']);
        const featureId = key(c.featureId);
        const sourceId = key(c.sourceId);
        const feature = requireId(byFeature, featureId);
        if (!feature.sourceIds.includes(sourceId))
            return invalid();
        return { id: key(c.id), featureId, subject: prose(c.subject, 110), statement: prose(c.statement, 850), sourceId, basis: requireId(bySource, sourceId).basis };
    });
    dict(rawClaims);
    const groups = new Map();
    for (const c of rawClaims) {
        const k = JSON.stringify([c.featureId, c.subject]);
        const g = groups.get(k) ?? [];
        g.push(c);
        groups.set(k, g);
    }
    const conflicts = [...groups.values()].filter(g => new Set(g.map(c => c.statement)).size > 1).map(g => ({ featureId: g[0].featureId, subject: g[0].subject, claimIds: g.map(c => c.id) }));
    const unresolved = new Set(conflicts.flatMap(c => c.claimIds));
    const claims = rawClaims.map(c => ({ ...c, conflict: unresolved.has(c.id), requiresConfirmation: unresolved.has(c.id) || ['characterization', 'unknown', 'inferred'].includes(c.basis) }));
    const byClaim = dict(claims);
    const cases = list(root.cases, 80).map(v => {
        const t = obj(v, ['id', 'featureId', 'title', 'testType', 'category', 'priority', 'steps', 'roleIds', 'preconditions', 'syntheticDataKeys', 'environmentIds', 'viewportIds', 'expectedEvidenceKinds', 'hasSideEffects', 'confirmationNotes']);
        const id = key(t.id);
        const featureId = key(t.featureId);
        requireId(byFeature, featureId);
        const steps = list(t.steps, 32).map(v => {
            const s = obj(v, ['id', 'action', 'claimId']);
            const c = requireId(byClaim, key(s.claimId));
            if (c.featureId !== featureId)
                return invalid();
            return { id: key(s.id), action: prose(s.action, 900), claimId: c.id, sourceId: c.sourceId, expected: c.statement, basis: c.basis, requiresConfirmation: c.requiresConfirmation };
        });
        if (!steps.length)
            return invalid();
        dict(steps);
        const expectedEvidenceKinds = t.expectedEvidenceKinds === undefined ? [] : unique(list(t.expectedEvidenceKinds, 12).map(e => pick(e, ['observation', 'failure-screenshot', 'success-screenshot', 'page-summary', 'dom-snapshot', 'accessibility-snapshot', 'trace', 'video', 'network', 'console', 'attachment'])));
        if (t.hasSideEffects !== undefined && typeof t.hasSideEffects !== 'boolean')
            return invalid();
        // 计划意向不是授权，不把未填写的副作用默认为「无」。
        return { id, roleIds: optionalRefs(t.roleIds), preconditions: optionalText(t.preconditions), syntheticDataKeys: optionalRefs(t.syntheticDataKeys), environmentIds: optionalRefs(t.environmentIds), viewportIds: optionalRefs(t.viewportIds), expectedEvidenceKinds, hasSideEffects: t.hasSideEffects ?? null, confirmationNotes: optionalText(t.confirmationNotes), assetId: 'tc-' + id, featureId, title: prose(t.title, 160), testType: pick(t.testType, modes), category: prose(t.category, 64), priority: pick(t.priority, levels), steps, status: 'draft' };
    });
    dict(cases);
    const outline = { outlineVersion: 1, sourceId: root.sourceId, requirements: features.map(f => ({ key: f.id, title: f.title })),
        criteria: claims.map(c => ({ key: c.id, title: c.subject, requirement: c.featureId, statement: c.requiresConfirmation ? '待人工确认（非已确认验收标准）：' + c.statement : c.statement, verification: c.requiresConfirmation ? 'manual' : 'either' })),
        cases: cases.map(t => ({ key: t.id, title: t.title, testType: t.testType, covers: [...new Set(t.steps.map(s => s.claimId))], steps: t.steps.map(s => ({ key: s.id, action: s.action, expected: s.requiresConfirmation ? '待人工确认：' + s.expected : s.expected })), automation: t.testType === 'manual' || t.steps.some(s => s.requiresConfirmation) ? 'none' : 'planned' })) };
    const baseEntries = features.length ? prepareDraft(Buffer.from(JSON.stringify(outline)), createdAt).entries : [];
    const priorities = new Map(cases.map(c => [c.assetId, c.priority]));
    const entries = baseEntries.map(e => { const doc = JSON.parse(Buffer.from(e.bytes).toString('utf8')); if (typeof doc.id === 'string' && priorities.has(doc.id)) {
        doc.priority = priorities.get(doc.id);
        return { ...e, bytes: Buffer.from(JSON.stringify(doc, null, 2) + '\n') };
    } return e; });
    if (entries.length && !indexAssets({ mode: 'collection', files: entries.length, entries, issues: [] }).report.ok)
        return invalid();
    const linked = new Set(cases.flatMap(c => c.steps.map(s => s.claimId)));
    const coverage = features.map(f => ({ featureId: f.id, module: f.module, claimIds: claims.filter(c => c.featureId === f.id).map(c => c.id), caseIds: cases.filter(c => c.featureId === f.id).map(c => c.id), unmappedClaimIds: claims.filter(c => c.featureId === f.id && !linked.has(c.id)).map(c => c.id) }));
    const summary = { features: features.length, claims: claims.length, cases: cases.length, mappedClaims: linked.size, unmappedClaims: claims.length - linked.size, possibleConflicts: conflicts.length, needsConfirmation: claims.filter(c => c.requiresConfirmation).length, approved: 0, executed: 0, verified: 0 };
    const packet = { version: 1, sourceId: root.sourceId, createdAt, state: 'draft', sources, features, claims, cases, conflicts, coverage, summary, notice: '来源为宿主声明，尚未独立核实；关联不是执行或通过，差异不自动裁决。' };
    const digest = 'sha256:' + createHash('sha256').update('testops-explorer-cases-v1\0').update(canonicalJson(packet)).digest('hex');
    return { packet, digest, outline, entries, summary };
}
