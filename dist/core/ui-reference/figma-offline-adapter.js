import { parseAssetBytes } from '../assets/index.js';
import { prepareOfflineFigmaNodes } from './figma-offline.js';
import { resolveOfflineFigmaVariable } from './figma-variables.js';
const rec = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const own = (v, k) => rec(v) && Object.hasOwn(v, k) ? v[k] : undefined;
// 两份离线导出必须分别固定原始摘要；候选值只用于人工核对，不能自动成为正式参考。
export function inspectOfflineFigmaBindings(nodes, pin, variables, variableDigest, modes) {
    const draft = prepareOfflineFigmaNodes(nodes, pin);
    const parsed = parseAssetBytes(nodes, 'nodes.json', 'json');
    if (!parsed.ok)
        throw Error('figma-nodes-rejected');
    const root = own(own(own(parsed.value, 'nodes'), pin.nodeId), 'document');
    const supported = new Set(draft.nodes.map(n => n.nodeId));
    const rows = [], cache = new Map();
    function walk(node) {
        const nodeId = own(node, 'id');
        if (typeof nodeId !== 'string' || !supported.has(nodeId))
            return;
        const bindings = own(node, 'boundVariables');
        if (rec(bindings))
            for (const field of Object.keys(bindings).sort()) {
                if (rows.length >= 512)
                    throw Error('figma-bindings-budget');
                const binding = own(bindings, field), alias = own(binding, 'id');
                let result = { status: 'unresolved', reason: 'unsupported-binding' };
                if (own(binding, 'type') === 'VARIABLE_ALIAS' && typeof alias === 'string') {
                    if (!cache.has(alias)) {
                        if (cache.size >= 32)
                            throw Error('figma-variable-budget');
                        cache.set(alias, resolveOfflineFigmaVariable(variables, variableDigest, alias, modes));
                    }
                    result = cache.get(alias);
                }
                rows.push({ nodeId, field, result });
            }
        const children = own(node, 'children');
        if (Array.isArray(children))
            children.forEach(walk);
    }
    walk(root);
    return { source: pin, variableDigest, rows, approved: false, formalGate: false, networkRequests: 0 };
}
