import { createHash } from 'node:crypto';
import { canonicalJson, parseAssetBytes } from '../assets/index.js';
import { prepareDraft } from '../drafting/index.js';
import { reviewPlan } from '../generation/plan.js';
import { syntheticTarget } from '../generation/target.js';
function invalid() { throw new Error('invalid-review-bundle'); }
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
export function readRequest(bytes) {
    if (bytes.length > 4096)
        return invalid();
    const p = parseAssetBytes(bytes, 'review.json', 'json');
    if (!p.ok || !p.value || typeof p.value !== 'object' || Array.isArray(p.value))
        return invalid();
    const r = p.value;
    const mode = r.mode === undefined ? 'plan' : r.mode;
    const allowedOps = ['fill', 'click', 'expect-value', 'expect-text', ...(mode === 'script-only' ? ['http-get', 'http-post', 'http-delete'] : [])];
    if ((mode !== 'plan' && mode !== 'script-only') || (mode === 'script-only' && r.includeScript !== true) ||
        Object.keys(r).some(k => !['mode', 'caseId', 'includeRequirements', 'includeScript', 'operations', 'reviewVersion', 'target'].includes(k)) ||
        ('includeRequirements' in r && typeof r.includeRequirements !== 'boolean') ||
        r.reviewVersion !== 1 || typeof r.target !== 'string' || typeof r.includeScript !== 'boolean' ||
        typeof r.caseId !== 'string' || !/^tc-[a-z0-9-]{1,36}$/.test(r.caseId) ||
        !Array.isArray(r.operations) || !r.operations.length || r.operations.length > allowedOps.length ||
        !r.operations.every((op) => typeof op === 'string' && allowedOps.includes(op)) ||
        new Set(r.operations).size !== r.operations.length)
        return invalid();
    return { mode, caseId: r.caseId, target: syntheticTarget(r.target), includeScript: r.includeScript, includeRequirements: r.includeRequirements === true, operations: [...r.operations].sort() };
}
/** 只生成复核材料；本摘要没有审批者身份，也不被执行器接受为批准。 */
export function makeBundle(manifest, outline, plan, script, requirements) {
    const r = readRequest(manifest);
    if (r.includeScript !== (script !== undefined) || (script && (!script.length || script.length > 64 * 1024)))
        return invalid();
    if (r.includeRequirements !== (requirements !== undefined) || (requirements && (!requirements.length || requirements.length > 128 * 1024)))
        return invalid();
    const draft = prepareDraft(outline, '2000-01-01T00:00:00Z');
    if (!draft.entries.some(e => e.path === 'test-cases/' + r.caseId + '.json') ||
        draft.summary.unmappedCases || draft.summary.missingCase || draft.summary.missingCriterion)
        return invalid();
    if ((r.mode === 'plan') !== (plan !== undefined))
        return invalid();
    const ops = plan ? [...new Set(reviewPlan(plan, r.target).plan.steps.map(step => step.op))].sort() : r.operations;
    if (JSON.stringify(ops) !== JSON.stringify(r.operations))
        return invalid();
    const file = (name, b) => ({ name, bytes: b.length, sha256: hash(b) });
    const binding = { contract: 'synthetic-review-bundle-v1', target: r.target, caseId: r.caseId,
        ...(r.mode === 'script-only' ? { mode: 'script-only', operationsBasis: 'unverified-human-review-required' } : {}),
        operations: ops, files: [file('review.json', manifest), file('outline.json', outline), ...(plan ? [file('plan.json', plan)] : []),
            ...(script ? [file('generated.spec.ts', script)] : []), ...(requirements ? [file('requirements.md', requirements)] : [])] };
    return { ...binding, sha256: hash(canonicalJson(binding)), approval: 'not-granted', execution: 'not-performed' };
}
