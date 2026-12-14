// 路由只建议规划路径，不能授予页面访问、采证或正式执行。
export function routeTestingMode(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input))
        throw new Error('路由输入必须为对象');
    const value = input;
    const fields = ['source', 'target', 'prd', 'ued', 'reviewedAsset', 'unchangedBinding'];
    if (Object.keys(value).some(key => !fields.some(field => field === key)) ||
        fields.some(key => Object.hasOwn(value, key) && typeof value[key] !== 'boolean')) {
        throw new Error('路由仅接受布尔型材料可用性');
    }
    const primary = value.reviewedAsset && value.unchangedBinding ? 'deterministic-regression'
        : value.source ? 'source-driven'
            : value.target ? 'runtime-structure' : 'ai-design';
    return {
        primary,
        optionalStages: [
            ...(primary === 'source-driven' && value.target ? ['runtime-structure'] : []),
            ...(primary === 'deterministic-regression' && value.source ? ['incremental-source'] : []),
            ...(!value.prd && !value.ued ? ['independent-expectation-required'] : []),
        ],
        independentExpectationSources: [
            ...(value.prd ? ['PRD'] : []), ...(value.ued ? ['UED'] : []),
        ],
        unknownStatePolicy: 'pause-for-optional-ai-review',
        canAccessTarget: false,
        canExecute: false,
        invokesModel: false,
    };
}
const suffixes = ['.ts', '.tsx', '.js', '.jsx', '.mts', '.cts', '.mjs', '.cjs', '.vue'];
function resolveLocal(from, request, paths) {
    const parts = from.split('/').slice(0, -1);
    for (const part of request.split('/')) {
        if (!part || part === '.')
            continue;
        if (part === '..') {
            if (!parts.length)
                return;
            parts.pop();
        }
        else
            parts.push(part);
    }
    const base = parts.join('/');
    const candidates = [base, ...suffixes.map(ext => base + ext), ...suffixes.map(ext => base + '/index' + ext)];
    if (/\.[cm]?jsx?$/.test(base))
        candidates.push(...suffixes.map(ext => base.replace(/\.[cm]?jsx?$/, ext)));
    const matched = [...new Set(candidates.filter(path => paths.has(path)))];
    return matched.length === 1 ? matched[0] : undefined;
}
export function analyzeImpact(previous, current) {
    const oldByPath = new Map(previous.map(file => [file.path, file]));
    const newByPath = new Map(current.map(file => [file.path, file]));
    const paths = new Set([...oldByPath.keys(), ...newByPath.keys()]);
    const changed = [...paths].filter(path => oldByPath.get(path)?.sha256 !== newByPath.get(path)?.sha256).sort();
    const affected = new Set(changed);
    const unresolved = new Set();
    const links = new Map();
    for (const snapshot of [oldByPath, newByPath]) {
        const local = new Set(snapshot.keys());
        for (const file of snapshot.values()) {
            const imports = links.get(file.path) ?? new Set();
            if (file.unresolved?.length)
                unresolved.add(file.path);
            for (const request of file.dependencies) {
                const isRelative = request.startsWith('./') || request.startsWith('../') || request === '.' || request === '..';
                const target = isRelative ? resolveLocal(file.path, request, local) : undefined;
                if (target)
                    imports.add(target);
                else
                    unresolved.add(file.path);
            }
            links.set(file.path, imports);
        }
    }
    // 非相对导入可能是任意项目别名，不能假定为与本次变更无关。
    if (changed.length)
        for (const path of unresolved)
            affected.add(path);
    let grew = true;
    while (grew) {
        grew = false;
        for (const [path, imports] of links) {
            if (!affected.has(path) && [...imports].some(target => affected.has(target))) {
                affected.add(path);
                grew = true;
            }
        }
    }
    return { changed, affected: [...affected].sort(), unresolved: [...unresolved].sort(), maySkipRegression: false };
}
