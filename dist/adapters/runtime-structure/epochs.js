import { analyzeRuntimeStructure } from './index.js';
function invalid() { throw Error('runtime-epochs-invalid'); }
function fields(value, names) {
    if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype ||
        Reflect.ownKeys(value).length !== names.length || names.some(k => !Object.hasOwn(value, k)))
        return invalid();
    return value;
}
function count(value) {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 1_000_000 ? value : invalid();
}
function state(c) {
    return JSON.stringify([c.tag, c.role, c.visible, c.enabled, c.direct, c.hints?.delegated, c.hints?.cssHover]);
}
// 同一目标、同一文档内以 backendNodeId 关联；新文档必须更换导航编号。
// 差量只比较相邻投影，不把缺席解释为删除，不把请求与交互解释为因果。
export function analyzeRuntimeEpochs(input) {
    const p = fields(input, ['version', 'epochs']);
    if (p.version !== 1 || !Array.isArray(p.epochs) || !p.epochs.length || p.epochs.length > 16)
        return invalid();
    let navigationId = '', epoch = 0;
    const visited = new Set();
    let previous = new Map();
    const epochs = Array.from(p.epochs, row => {
        const e = fields(row, ['navigationId', 'epoch', 'projection', 'census']);
        if (typeof e.navigationId !== 'string' || !/^nav-[1-9]\d{0,5}$/.test(e.navigationId))
            return invalid();
        const baseline = navigationId !== e.navigationId;
        if (baseline) {
            if (visited.has(e.navigationId))
                return invalid();
            visited.add(e.navigationId);
            navigationId = e.navigationId;
            epoch = 0;
            previous.clear();
        }
        if (e.epoch !== ++epoch || !e.projection || typeof e.projection !== 'object' ||
            !('version' in e.projection) || e.projection.version !== 2)
            return invalid();
        const projection = analyzeRuntimeStructure(e.projection);
        const c = fields(e.census, ['scripts', 'stylesheets', 'axNodes', 'requests', 'responses']);
        const census = { scripts: count(c.scripts), stylesheets: count(c.stylesheets), axNodes: count(c.axNodes),
            requests: count(c.requests), responses: count(c.responses) };
        const current = new Map(projection.controls.map(v => [v.node, v]));
        const added = [], changed = [], missing = [];
        if (!baseline) {
            for (const [node, control] of current) {
                const prev = previous.get(node);
                if (!prev)
                    added.push(node);
                else if (state(prev) !== state(control))
                    changed.push(node);
            }
            for (const node of previous.keys())
                if (!current.has(node))
                    missing.push(node);
        }
        previous = current;
        return { navigationId, epoch, census, projection, delta: { baseline, added, changed, missing } };
    });
    return { version: 1, epochs, metrics: { navigations: visited.size, snapshots: epochs.length },
        formalReady: false, unknowns: ['business-causality', 'unobserved-states'] };
}
