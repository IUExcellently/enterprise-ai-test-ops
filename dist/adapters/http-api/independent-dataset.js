import { createHash } from 'node:crypto';
import { parseAssetBytes } from '../../core/assets/parse.js';
import { prepareIndependentWorkflow } from './independent-workflow.js';
const reject = () => { throw Error('只读数据集或映射不符合已审有限计划'); };
const exact = (v, ...ks) => !!v && typeof v === 'object' && !Array.isArray(v) &&
    Object.keys(v).length === ks.length && ks.every(k => Object.hasOwn(v, k));
const ident = (v) => typeof v === 'string' && v.length > 0 && v.length <= 40 && /^[a-z]/u.test(v) && !/[^a-z0-9-]/u.test(v);
const scalar = (v) => typeof v === 'boolean' || (typeof v === 'number' && Number.isSafeInteger(v)) ||
    (typeof v === 'string' && v.length > 0 && v.length <= 48 && !/[^A-Za-z0-9_-]/u.test(v) && !/^-/.test(v));
function original(input, limit) {
    if (!(input instanceof Uint8Array) || !input.length || input.length > limit)
        return reject();
    const bytes = Buffer.from(input), p = parseAssetBytes(bytes, '只读数据原件', 'json');
    if (!p.ok)
        return reject();
    return { value: p.value, digest: 'sha256:' + createHash('sha256').update(bytes).digest('hex') };
}
/** 只替换已审 literal 输入；预期、依赖、方法、路由和映射不由数据行决定。所有行通过才交给宿主分别审批。 */
export function prepareIndependentDataset(catalogBytes, planBytes, datasetBytes, mappingBytes) {
    const template = prepareIndependentWorkflow(catalogBytes, planBytes);
    const plan = original(planBytes, 32768).value;
    const data = original(datasetBytes, 16384), map = original(mappingBytes, 1024);
    const doc = data.value, mapping = map.value;
    if (!exact(doc, 'version', 'id', 'rows') || doc.version !== 1 || !ident(doc.id) || !Array.isArray(doc.rows) ||
        !doc.rows.length || doc.rows.length > 32 || doc.rows.length * template.maxRequests > 64 ||
        !exact(mapping, 'version', 'step') || mapping.version !== 1 || !ident(mapping.step))
        return reject();
    const target = plan.steps.find(s => s.id === mapping.step);
    if (!target || !target.argument || !('literal' in target.argument))
        return reject();
    const keys = new Set();
    const rows = doc.rows.map((r, i) => {
        if (!exact(r, 'key', 'value') || !ident(r.key) || keys.has(r.key) || !scalar(r.value))
            return reject();
        keys.add(r.key);
        const planBytes = Buffer.from(JSON.stringify({ ...plan, steps: plan.steps.map(s => s.id === target.id ? { ...s, argument: { literal: r.value } } : s) }) + '\n');
        const bound = prepareIndependentWorkflow(catalogBytes, planBytes);
        return { key: r.key, sourcePointer: '/rows/' + i, sourceRow: i + 1, planBytes, planDigest: bound.planDigest };
    });
    return { version: 1, id: doc.id, format: 'json', datasetDigest: data.digest, mappingDigest: map.digest,
        catalogDigest: template.catalogDigest, templateDigest: template.planDigest, mappedStep: target.id,
        maxRequests: rows.length * template.maxRequests, rows };
}
