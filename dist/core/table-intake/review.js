import { createHash } from 'node:crypto';
import { parseAssetBytes } from '../assets/index.js';
export const MAX_INTAKE_MANIFEST_BYTES = 1024 * 1024;
export const TABLE_REVIEW = 'table-intake-review';
export const TABLE_CONFIG = 'table-config-review';
export const TABLE_ASSERTION = 'table-required-assertion';
export const digestTableBytes = (b) => 'sha256:' + createHash('sha256').update(b).digest('hex');
const HEX = /^[0-9a-f]{64}$/u;
const KEY = /^table-step-[1-9][0-9]{0,2}-line-[1-9][0-9]{0,4}$/u;
const fail = () => { throw new Error('invalid-table-review'); };
const object = (v) => {
    if (!v || typeof v !== 'object' || Array.isArray(v))
        return fail();
    return v;
};
const line = (v, max) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 1 && v <= max ? v : fail();
const text = (v, max = 20000) => typeof v === 'string' && v.length <= max ? v : fail();
const list = (v, max) => Array.isArray(v) && v.length <= max ? v : fail();
const sourceLines = (s) => s.split(/\r\n|\r|\n/u);
export function parseIntakeManifest(bytes) {
    if (!bytes.length || bytes.length > MAX_INTAKE_MANIFEST_BYTES)
        return fail();
    const p = parseAssetBytes(bytes, 'import-manifest.json', 'json');
    if (!p.ok)
        return fail();
    const root = object(p.value), src = object(root.source), sc = object(root.scope), mapping = object(root.mapping);
    const sha256 = text(src.sha256, 64), sheet = text(src.sheet, 120), headerRow = line(src.headerRow, 1048576);
    if (root.version !== 1 || root.status !== 'draft' || mapping.version !== 1 || !HEX.test(text(mapping.sha256, 64)) || !HEX.test(sha256) || !sheet.trim())
        return fail();
    const include = list(sc.includedRows, 160).map(x => line(x, 1048576));
    const exclude = list(sc.excludedRows, 50000).map(x => line(x, 1048576));
    const scope = { description: text(sc.description, 300), stopCondition: text(sc.stopCondition, 300),
        excludedActions: list(sc.excludedActions, 40).map(x => text(x, 180)), includedRows: include, excludedRows: exclude };
    if (!scope.description.trim() || !scope.stopCondition.trim() || !include.length ||
        new Set([...include, ...exclude]).size !== include.length + exclude.length || [...include, ...exclude].some(x => x <= headerRow))
        return fail();
    const cases = list(root.cases, 160).map(raw => {
        const c = object(raw), o = object(c.original);
        const row = line(c.row, 1048576), caseId = text(c.caseId, 64);
        if (!/^tc-sheet-[0-9a-f]{32}$/u.test(caseId) || !include.includes(row))
            return fail();
        const original = { title: text(o.title, 180), steps: text(o.steps), expected: text(o.expected),
            ...(o.caseId === undefined ? {} : { caseId: text(o.caseId) }), ...(o.module === undefined ? {} : { module: text(o.module) }),
            ...(o.preconditions === undefined ? {} : { preconditions: text(o.preconditions) }) };
        const expected = sourceLines(original.expected);
        const actualSteps = sourceLines(original.steps).flatMap((s, i) => s.trim() ? [{ line: i + 1, action: s.trim() }] : []);
        let excluded = false;
        const steps = list(c.steps, 80).map((v, i) => {
            const s = object(v);
            if (s.scope !== 'in-scope' && s.scope !== 'out-of-scope')
                return fail();
            if (s.scope === 'out-of-scope')
                excluded = true;
            else if (excluded)
                return fail();
            const n = line(s.line, 20000), action = text(s.action);
            if (actualSteps[i]?.line !== n || actualSteps[i].action !== action)
                return fail();
            const expectedLines = list(s.expectedLines, 80).map(v => line(v, expected.length));
            if (new Set(expectedLines).size !== expectedLines.length || expectedLines.some(x => !expected[x - 1]?.trim()) ||
                s.scope === 'out-of-scope' && expectedLines.length)
                return fail();
            return { line: n, action, scope: s.scope, expectedLines };
        });
        if (steps.length !== actualSteps.length || steps[0]?.scope !== 'in-scope')
            return fail();
        return { caseId, row, original, steps };
    });
    if (cases.length !== include.length || new Set(cases.map(c => c.row)).size !== cases.length ||
        new Set(cases.map(c => c.caseId)).size !== cases.length)
        return fail();
    return { digest: digestTableBytes(bytes), source: { sha256, sheet, headerRow }, scope, cases };
}
export function requiredTableAssertions(row) {
    return row.steps.flatMap((s, i) => s.scope === 'in-scope' ? s.expectedLines.map(n => 'table-step-' + (i + 1) + '-line-' + n) : []);
}
export function validateTableCase(testCase, row) {
    const included = row.steps.filter(s => s.scope === 'in-scope'), originals = sourceLines(row.original.expected);
    if (testCase.id !== row.caseId || testCase.title !== row.original.title || included.length !== testCase.steps.length ||
        included.some((s, i) => testCase.steps[i]?.id !== 'step-' + (i + 1) || testCase.steps[i]?.action !== s.action ||
            testCase.steps[i]?.expected !== (s.expectedLines.length ? s.expectedLines.map(n => originals[n - 1]).join('\n') : undefined)))
        return fail();
    const keys = requiredTableAssertions(row);
    // 本切片仅允许每个纳入步骤都绑定预期，缺失则待人工复核，不静默认定通过。
    if (!keys.length || keys.length > 48 || included.some(s => !s.expectedLines.length) || new Set(keys).size !== keys.length)
        return fail();
    return keys;
}
export function getTableReviewLink(testCase) {
    const links = testCase.links ?? [];
    const manifest = links.filter(l => l.system === TABLE_REVIEW);
    const config = links.filter(l => l.system === TABLE_CONFIG);
    const assertions = links.filter(l => l.system === TABLE_ASSERTION);
    if (!manifest.length && !config.length && !assertions.length)
        return undefined;
    const m = /^(sha256:[0-9a-f]{64})\/([0-9a-f]{64})$/u.exec(manifest[0]?.key ?? '');
    const cfg = config[0]?.key;
    const requiredAssertions = assertions.map(l => l.key ?? '');
    if (testCase.origin.importedFrom?.system !== 'local-table' || manifest.length !== 1 || config.length !== 1 || !m?.[1] ||
        !cfg || !/^sha256:[0-9a-f]{64}$/u.test(cfg) || !requiredAssertions.length ||
        new Set(requiredAssertions).size !== requiredAssertions.length || requiredAssertions.some(k => !KEY.test(k)) ||
        [...manifest, ...config, ...assertions].some(l => l.uri || l.title))
        return fail();
    return { manifestDigest: m[1], scriptDigest: 'sha256:' + m[2], configDigest: cfg, requiredAssertions };
}
/** 从实际最后一次尝试计数；缺失、重复、同名前缀污染都不当作原预期通过。 */
export function tableCoverage(required, execution) {
    const assertions = execution?.attempts.at(-1)?.steps.flatMap(s => s.assertions ?? []) ?? [];
    const plan = new Set(required);
    const values = new Map();
    let foreign = 0;
    for (const a of assertions) {
        if (!a.description.startsWith('table-step-'))
            continue;
        if (!plan.has(a.description)) {
            foreign++;
            continue;
        }
        values.set(a.description, [...(values.get(a.description) ?? []), a.passed]);
    }
    return { required: required.length, passed: required.filter(id => values.get(id)?.length === 1 && values.get(id)?.[0] === true).length,
        failed: required.filter(id => values.get(id)?.length === 1 && values.get(id)?.[0] === false).length,
        missing: required.filter(id => !values.has(id)).length,
        duplicate: required.filter(id => (values.get(id)?.length ?? 0) > 1).length, foreign };
}
