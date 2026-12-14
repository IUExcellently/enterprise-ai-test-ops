const extensions = ['.ts', '.tsx', '.js', '.jsx', '.vue', '.mjs', '.cjs', '.mts', '.cts'];
const deny = () => { throw Error('别名或源码图谱输入不满足约束'); };
function aliasMap(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value) ||
        Object.getPrototypeOf(value) !== Object.prototype || Object.keys(value).length > 32)
        return deny();
    const map = new Map();
    for (const [key, path] of Object.entries(value)) {
        if (!/^[@~a-zA-Z][\w-]{0,31}$/.test(key) || typeof path !== 'string' || path.length > 240 ||
            !path.split('/').every(part => /^[\p{L}\p{N}_-][\p{L}\p{N}_.-]*$/u.test(part) &&
                part !== 'node_modules' && !part.endsWith('.')))
            return deny();
        map.set(key, path);
    }
    return map;
}
// 仅在已提供索引内匹配相对路径和显式别名；绝不遍历目录或尝试加载配置、包与插件。
export function buildSourceGraph(files, aliases = {}) {
    const map = aliasMap(aliases);
    const paths = new Set(files.map(file => file.path));
    if (paths.size !== files.length || files.length > 4096)
        return deny();
    const edges = [];
    const unresolved = new Set();
    let seen = 0;
    const add = (edge) => {
        if (edges.length >= 65536)
            return deny();
        edges.push(edge);
    };
    function resolve(from, request) {
        const [head, ...rest] = request.split('/');
        const alias = map.get(head);
        if (!alias && head !== '.' && head !== '..')
            return;
        const parts = alias ? alias.split('/') : from.split('/').slice(0, -1);
        for (const segment of alias ? rest : [head, ...rest]) {
            if (segment === '.')
                continue;
            if (segment === '..') {
                if (!parts.length || alias)
                    return;
                parts.pop();
            }
            else if (segment && !segment.startsWith('.'))
                parts.push(segment);
            else
                return;
        }
        const base = parts.join('/');
        const candidates = new Set([base]);
        for (const ext of extensions) {
            candidates.add(base + ext);
            candidates.add(base + '/index' + ext);
            if (/\.[cm]?jsx?$/.test(base))
                candidates.add(base.replace(/\.[cm]?jsx?$/, ext));
        }
        const matches = [...candidates].filter(path => paths.has(path));
        return matches.length === 1 ? matches[0] : undefined;
    }
    for (const file of files) {
        seen += file.facts.length + file.dependencies.length;
        if (seen > 131072)
            return deny();
        if (file.unresolved.length)
            unresolved.add(file.path);
        const targets = new Map();
        for (const request of file.dependencies) {
            const to = resolve(file.path, request);
            if (!to) {
                unresolved.add(file.path);
                continue;
            }
            targets.set(request, to);
            add({ from: file.path, to, kind: 'dependency', symbol: '', line: 0 });
        }
        const refs = new Map();
        const methods = new Set();
        const ambiguous = new Set();
        for (const fact of file.facts) {
            if (fact.kind === 'method') {
                if (methods.has(fact.name))
                    ambiguous.add(fact.name);
                methods.add(fact.name);
            }
            if (fact.kind !== 'import')
                continue;
            if (refs.has(fact.name))
                ambiguous.add(fact.name);
            const target = targets.get(fact.owner);
            if (target)
                refs.set(fact.name, target);
        }
        // 事件和组件仅提供符号级来源线索。闭包遮蔽、动态导入及重导出仍需人工核对。
        for (const fact of file.facts) {
            if (!['event', 'component', 'call'].includes(fact.kind))
                continue;
            const symbol = fact.kind === 'event' ? fact.owner : fact.name;
            const id = symbol.split('.')[0];
            const target = refs.get(id);
            if (ambiguous.has(id) || (target && methods.has(id))) {
                unresolved.add(file.path);
                continue;
            }
            if (target || methods.has(id)) {
                add({ from: file.path, to: target ?? file.path, kind: fact.kind, symbol, line: fact.line });
            }
            else
                unresolved.add(file.path);
        }
    }
    return { edges, unresolved: [...unresolved].sort(), formalReady: false };
}
