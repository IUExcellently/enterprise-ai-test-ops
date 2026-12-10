import { syntheticTarget } from './target.js';
import { createHash } from 'node:crypto';
import { canonicalJson, parseAssetBytes } from '../assets/index.js';
export const PLAN_MAX_BYTES = 8192;
function invalid() { throw new Error('invalid-plan'); }
function object(v, names) {
    if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).length !== names.length || Object.keys(v).some(k => !names.includes(k)))
        return invalid();
    return v;
}
export function reviewPlan(bytes, target) {
    if (bytes.length > PLAN_MAX_BYTES)
        return invalid();
    const p = parseAssetBytes(bytes, 'plan.json', 'json');
    if (!p.ok)
        return invalid();
    const hasNames = !!p.value && typeof p.value === 'object' && 'names' in p.value;
    const r = object(p.value, hasNames ? ['planVersion', 'fixture', 'steps', 'names'] : ['planVersion', 'fixture', 'steps']);
    let names;
    if (hasNames) {
        const n = object(r.names, ['textbox', 'button']);
        if (typeof n.textbox !== 'string' || !/^[A-Za-z][A-Za-z0-9]*(?: [A-Za-z0-9]+){0,4}$/.test(n.textbox) || n.textbox.length > 40 || typeof n.button !== 'string' || !['Save', 'Apply', 'Validate', 'Check'].includes(n.button))
            return invalid();
        names = { textbox: n.textbox, button: n.button };
    }
    if (r.planVersion !== 1 || r.fixture !== 'profile-v1' || !Array.isArray(r.steps) || !r.steps.length || r.steps.length > 16)
        return invalid();
    const steps = r.steps.map((v) => {
        if (!v || typeof v !== 'object' || !('op' in v))
            return invalid();
        if (v.op === 'fill' || v.op === 'expect-value') {
            const s = object(v, ['op', 'role', 'length']);
            if (s.role !== 'textbox' || typeof s.length !== 'number' || !Number.isInteger(s.length) || s.length < 0 || s.length > 16)
                return invalid();
            return { op: v.op, role: 'textbox', length: s.length };
        }
        if (v.op === 'click') {
            if (object(v, ['op', 'role']).role !== 'button')
                return invalid();
            return { op: 'click', role: 'button' };
        }
        if (v.op === 'expect-text') {
            const s = object(v, ['op', 'role', 'text']);
            if (s.role !== 'status' || (s.text !== 'Ready' && s.text !== 'Saved' && s.text !== 'Required'))
                return invalid();
            return { op: 'expect-text', role: 'status', text: s.text };
        }
        return invalid();
    });
    if (!steps.some(s => s.op.startsWith('expect-')))
        return invalid();
    const plan = { planVersion: 1, fixture: 'profile-v1', steps, ...(names ? { names } : {}) };
    const normalized = target === undefined ? undefined : syntheticTarget(target);
    return { plan, ...(normalized ? { target: normalized } : {}), sha256: createHash('sha256').update(canonicalJson(normalized ? { contract: 'synthetic-form-v1', target: normalized, plan } : plan)).digest('hex') };
}
