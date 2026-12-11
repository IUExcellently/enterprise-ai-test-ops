import { createHash } from 'node:crypto';
import { canonicalJson } from '../assets/digest.js';
const invalid = () => { throw new Error('invalid-table-batch'); };
const array = (v) => Array.isArray(v);
const natural = (v) => Number.isSafeInteger(v) && v >= 0;
const digest = (p) => 'sha256:' + createHash('sha256').update('table-batch:v1\0' + canonicalJson(p)).digest('hex');
/** 顺序由审核顺序确定，依赖必须在前。每个预留立即消耗预算，不退款。 */
export function createTableBatch(p) {
    if (!/^sha256:[0-9a-f]{64}$/u.test(p.reviewDigest) || !array(p.cases) || !p.cases.length ||
        p.cases.length > 128 || !natural(p.maxCases) || !natural(p.maxUnits))
        return invalid();
    const seen = new Set();
    for (const row of p.cases) {
        if (!row || typeof row !== 'object' || typeof row.id !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/u.test(row.id) || seen.has(row.id) ||
            !natural(row.units) || row.units < 1 || !array(row.dependsOn) || new Set(row.dependsOn).size !== row.dependsOn.length ||
            !row.dependsOn.every((d) => seen.has(d)))
            return invalid();
        seen.add(row.id);
    }
    return { planDigest: digest(p), entries: [] };
}
function candidate(p, entries) {
    const state = new Map(entries.map(e => [e.id, e.outcome]));
    if (entries.some(e => e.outcome === 'safety-stop' || e.outcome === 'indeterminate' || e.outcome === 'running'))
        return undefined;
    return p.cases.find(c => !state.has(c.id) && c.dependsOn.every(d => state.get(d) === 'passed'));
}
function capacity(p, entries, units) {
    const used = new Set(entries.map(e => e.id));
    let remaining = p.maxUnits;
    for (const c of p.cases)
        if (used.has(c.id))
            remaining -= c.units;
    return entries.length < p.maxCases && remaining >= units;
}
function verify(p, s) {
    if (createTableBatch(p).planDigest !== s.planDigest || !array(s.entries) || s.entries.length > p.cases.length)
        return invalid();
    const prev = [];
    for (const e of s.entries) {
        const c = candidate(p, prev);
        if (!e || typeof e !== 'object' || !c || e.id !== c.id || !capacity(p, prev, c.units) || !['running', 'passed', 'failed', 'safety-stop', 'indeterminate'].includes(e.outcome))
            return invalid();
        prev.push(e);
    }
}
/** 调用方须持有唯一写锁并原子持久化新检查点后，才能交给已批准的执行器。 */
export function reserveTableCase(p, s) {
    verify(p, s);
    const c = candidate(p, s.entries);
    if (!c || !capacity(p, s.entries, c.units))
        return { id: null, checkpoint: s };
    return { id: c.id, checkpoint: { ...s, entries: [...s.entries, { id: c.id, outcome: 'running' }] } };
}
/** 仅接收可信执行器已经裁决的结果；未观测不等于通过。 */
export function finishTableCase(p, s, id, outcome) {
    verify(p, s);
    const last = s.entries.at(-1);
    if (!last || last.id !== id || last.outcome !== 'running' || !['passed', 'failed', 'safety-stop', 'indeterminate'].includes(outcome))
        return invalid();
    return { ...s, entries: [...s.entries.slice(0, -1), { id, outcome }] };
}
export function recoverTableBatch(p, s) {
    verify(p, s);
    const last = s.entries.at(-1);
    return last?.outcome === 'running' ? finishTableCase(p, s, last.id, 'indeterminate') : s;
}
export function inspectTableBatch(p, s) {
    verify(p, s);
    const states = new Map(s.entries.map(e => [e.id, e.outcome]));
    const stopped = s.entries.some(e => e.outcome === 'indeterminate' || e.outcome === 'safety-stop');
    const c = candidate(p, s.entries);
    const exhausted = c !== undefined && !capacity(p, s.entries, c.units);
    return p.cases.map(row => {
        const state = states.get(row.id) ?? (row.dependsOn.some(d => ['failed', 'dependency-blocked'].includes(states.get(d) ?? '')) ? 'dependency-blocked' :
            stopped ? 'stopped' : exhausted ? 'budget-blocked' : 'pending');
        states.set(row.id, state);
        return { id: row.id, state };
    });
}
