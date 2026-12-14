import { analyzeRuntimeStructure } from '../runtime-structure/index.js';
import { stableDigest } from './index.js';
function invalid() { throw Error('运行时关联输入无效'); }
/** 仅接受本地分析产生的索引。稳定键由宿主另行显式提供，不能从文案、DOM 顺序或角色猜测。 */
export function correlateRuntime(files, runtime, keys) {
    const projection = analyzeRuntimeStructure(runtime);
    if (runtime.version !== 2 || files.length > 4096 ||
        !Array.isArray(keys) || keys.length > projection.controls.length)
        return invalid();
    const nodes = new Set(projection.controls.map(c => c.node));
    const lookup = new Map();
    const counts = new Map();
    for (const item of keys) {
        if (!item || typeof item !== 'object' || Object.getPrototypeOf(item) !== Object.prototype ||
            Object.keys(item).length !== 2 || !('node' in item) || !('testid' in item))
            return invalid();
        const hash = stableDigest(item.testid);
        if (!hash || typeof item.node !== 'number' || !nodes.has(item.node) || lookup.has(item.node))
            return invalid();
        lookup.set(item.node, hash);
        counts.set(hash, (counts.get(hash) ?? 0) + 1);
    }
    const sources = new Map();
    let total = 0;
    for (const file of files) {
        total += file.facts.length;
        if (total > 262144 || file.facts.length > 2048)
            return invalid();
        for (const fact of file.facts) {
            if (fact.kind === 'stable-control' && counts.has(fact.name)) {
                sources.set(fact.name, sources.has(fact.name) ? null : { file, fact });
            }
        }
    }
    const controls = projection.controls.map(c => {
        const hash = lookup.get(c.node);
        if (!hash)
            return { node: c.node, status: 'unmapped' };
        const found = sources.get(hash);
        if (found === null || counts.get(hash) !== 1)
            return { node: c.node, status: 'ambiguous' };
        if (!found)
            return { node: c.node, status: 'unmatched' };
        const { file, fact } = found;
        if (/^[a-z]+$/.test(fact.owner) && fact.owner !== c.tag)
            return { node: c.node, status: 'tag-mismatch' };
        const methods = new Map();
        for (const f of file.facts) {
            if (f.kind === 'method')
                methods.set(f.name, methods.has(f.name) ? null : f.line);
        }
        const handlers = file.facts.filter(f => f.kind === 'stable-handler' && f.line === fact.line &&
            f.name.startsWith(hash + ':')).map(f => {
            const event = f.name.slice(hash.length + 1);
            const action = ['mouseenter', 'mouseover'].includes(event) ? 'hover' : event;
            const signal = c.direct.includes(action) ? 'direct-event' : c.hints?.delegated.includes(action)
                ? 'delegated-uncertain' : 'unobserved';
            return { event, handler: f.owner, localMethodLine: methods.get(f.owner) ?? null, signal };
        });
        return { node: c.node, status: 'candidate', source: file.path, line: fact.line, handlers,
            available: c.visible && c.enabled, appeared: c.hints?.appeared, cssHover: c.hints?.cssHover };
    });
    return { kind: 'runtime-correlation', controls, formalReady: false,
        unknowns: ['handler-identity', 'framework-delegation', 'business-oracle'], expectations: [] };
}
