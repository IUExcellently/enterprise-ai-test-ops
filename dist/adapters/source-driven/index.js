import { createHash } from 'node:crypto';
import typescript from 'typescript';
const symbol = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/;
const resource = /^\/(?!\/)[a-zA-Z0-9_:/-]{0,128}$/;
const events = new Set(['click', 'change', 'input', 'blur', 'hover', 'mouseenter', 'mouseleave', 'mouseover', 'focus', 'submit']);
// 只解析显式提供的文本，不加载目标的 tsconfig、插件或模块。事实仅表示实现线索。
export function analyzeSources(files) {
    const seen = new Set();
    let bytes = 0;
    if (!Array.isArray(files) || !files.length || files.length > 128)
        throw new Error('源码文件数量越界');
    for (const file of files) {
        if (!file || typeof file.path !== 'string' || file.path.length > 240 ||
            !/^(?:[\p{L}\p{N}_.-]+\/)*[\p{L}\p{N}_.-]+\.(?:[cm]?[jt]s|[jt]sx|vue)$/u.test(file.path) ||
            file.path.split('/').some(part => part.startsWith('.') || part === 'node_modules') ||
            seen.has(file.path) || typeof file.content !== 'string' || Buffer.byteLength(file.content) > 256 * 1024) {
            throw new Error('仅接受不重复的相对源码路径及有界文本');
        }
        seen.add(file.path);
        bytes += Buffer.byteLength(file.content);
        if (bytes > 2 * 1024 * 1024)
            throw new Error('源码总大小越界');
    }
    // 解析器从工具侧定位，不能依据被测项目路径解析依赖。
    const ts = typescript;
    return { files: files.map(file => indexFile(ts, file)) };
}
// 索引只留稳定键摘要，不保留属性原文；表达式、展开与重复键不建立关联。
export function stableDigest(key) {
    return typeof key === 'string' && /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(key)
        ? createHash('sha256').update(key).digest('hex') : undefined;
}
function indexFile(ts, { path, content }) {
    const facts = [];
    const dependencies = new Set();
    const unresolved = new Set();
    const offsets = [0];
    for (const match of content.matchAll(/\r\n?|\n|\u2028|\u2029/g))
        offsets.push(match.index + match[0].length);
    function emit(kind, name, owner, offset) {
        if (facts.length >= 2048)
            throw new Error('源码事实数量越界');
        if (name.length > 128 || owner.length > 128) {
            unresolved.add('long-symbol');
            return;
        }
        let start = 0;
        let end = offsets.length;
        while (start + 1 < end) {
            const mid = (start + end) >>> 1;
            if (offsets[mid] <= offset)
                start = mid;
            else
                end = mid;
        }
        facts.push({ kind, name, owner, line: start + 1 });
    }
    function dependency(value) {
        if (value && value.length <= 240 && /^(?:\.{1,2}\/|[@~][\w-]*\/|[a-zA-Z][\w-]*\/)[\p{L}\p{N}_./-]+$/u.test(value)) {
            if (dependencies.size >= 512)
                throw new Error('依赖数量越界');
            dependencies.add(value);
            return true;
        }
        else
            unresolved.add('external-or-dynamic-import');
        return false;
    }
    function script(text, base, jsx) {
        const tree = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, false, jsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
        if (tree.parseDiagnostics.length) {
            unresolved.add('syntax-error');
            return;
        }
        const literal = (n) => n && ts.isStringLiteralLike(n) ? n.text : undefined;
        const keyOf = (n) => n && ts.isIdentifier(n) ? n.text : literal(n);
        function fetchMethod(options) {
            if (!options)
                return 'GET';
            if (!ts.isObjectLiteralExpression(options))
                return;
            let method;
            for (const item of options.properties) {
                const key = keyOf(item.name);
                if (!key || key === '__proto__')
                    return;
                if (key !== 'method')
                    continue;
                if (method || !ts.isPropertyAssignment(item))
                    return;
                method = literal(item.initializer)?.toUpperCase();
                if (!method || !/^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)$/.test(method))
                    return;
            }
            return method ?? 'GET';
        }
        function visit(node, owner, depth, parent) {
            // 匿名回调可能延迟执行或根本不执行，不把内部请求归给注册回调的外层方法。
            if ((ts.isArrowFunction(node) || ts.isFunctionExpression(node)) &&
                !(parent && ts.isVariableDeclaration(parent) && parent.initializer === node)) {
                if (owner)
                    unresolved.add('indirect-callback');
                owner = '';
            }
            if (depth > 256)
                throw new Error('源码嵌套层次越界');
            const at = base + node.getStart(tree);
            if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) && node.moduleSpecifier) {
                const request = literal(node.moduleSpecifier);
                if (dependency(request) && request && ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly) {
                    const clause = node.importClause;
                    if (clause?.name)
                        emit('import', clause.name.text, request, at);
                    const bindings = clause?.namedBindings;
                    if (bindings && ts.isNamedImports(bindings)) {
                        for (const binding of bindings.elements)
                            if (!binding.isTypeOnly) {
                                emit('import', binding.name.text, request, at);
                                if (!binding.propertyName || ts.isIdentifier(binding.propertyName)) {
                                    emit('named-import', binding.name.text, binding.propertyName?.text ?? binding.name.text, at);
                                }
                                if (binding.propertyName && ts.isIdentifier(binding.propertyName)) {
                                    emit('import-alias', binding.name.text, binding.propertyName.text, at);
                                }
                            }
                    }
                    else if (bindings)
                        emit('import', bindings.name.text, request, at);
                }
            }
            if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
                const component = node.tagName.getText(tree);
                if (/^[A-Z]/.test(component) && symbol.test(component))
                    emit('component', component, owner, at);
                const ids = node.attributes.properties.filter(ts.isJsxAttribute)
                    .filter(a => a.name.getText(tree) === 'data-testid');
                const id = ids[0]?.initializer;
                const stable = ids.length === 1 && id && ts.isStringLiteral(id) && !node.attributes.properties.some(ts.isJsxSpreadAttribute)
                    ? stableDigest(id.text) : undefined;
                if (stable)
                    emit('stable-control', stable, component, at);
                for (const attr of node.attributes.properties) {
                    if (!ts.isJsxAttribute(attr)) {
                        unresolved.add('jsx-spread');
                        continue;
                    }
                    const key = attr.name.getText(tree);
                    if (['required', 'min', 'max', 'minLength', 'maxLength', 'pattern'].includes(key)) {
                        emit('rule', key, component, at);
                    }
                    const custom = /^[A-Z]/.test(component) && symbol.test(component);
                    if (custom && /^[a-zA-Z_$][\w$-]*$/.test(key) && key !== 'data-testid')
                        emit('prop', key, component, at);
                    if (!/^on[A-Z]/.test(key))
                        continue;
                    const event = key.slice(2).toLowerCase();
                    const handler = attr.initializer && ts.isJsxExpression(attr.initializer) ? attr.initializer.expression : undefined;
                    // 仅展开无参、单一直接调用的箭头；不保存实参，不猜测条件分支或参数遮蔽。
                    const target = handler && ts.isArrowFunction(handler) && handler.parameters.length === 0 &&
                        ts.isCallExpression(handler.body) && !handler.body.questionDotToken ? handler.body.expression : handler;
                    const ref = target && (ts.isIdentifier(target) || ts.isPropertyAccessExpression(target)) ? target.getText(tree) : '';
                    if (events.has(event) && symbol.test(ref)) {
                        emit('event', event, ref, at);
                        if (stable)
                            emit('stable-handler', stable + ':' + event, ref, at);
                    }
                    else if (custom && symbol.test(ref))
                        emit('callback', key, ref, at);
                    else
                        unresolved.add('dynamic-event');
                }
            }
            if (ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node) ||
                ts.isVariableDeclaration(node) && node.initializer && (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))) {
                owner = node.name && ts.isIdentifier(node.name) ? node.name.text : '';
                if (owner)
                    emit('method', owner, '', at);
            }
            if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer &&
                ts.isCallExpression(node.initializer) && ['defineAsyncComponent', 'lazy', 'React.lazy'].includes(node.initializer.expression.getText(tree))) {
                const loader = node.initializer.arguments[0];
                const request = loader && ts.isArrowFunction(loader) && ts.isCallExpression(loader.body) &&
                    loader.body.expression.kind === ts.SyntaxKind.ImportKeyword ? literal(loader.body.arguments[0]) : undefined;
                if (request && dependency(request))
                    emit('async-component', node.name.text, request, at);
                else
                    unresolved.add('dynamic-component');
            }
            if (ts.isCallExpression(node)) {
                const callee = node.expression.getText(tree);
                const arg = literal(node.arguments[0]);
                if (node.expression.kind === ts.SyntaxKind.ImportKeyword || callee === 'require')
                    dependency(arg);
                else if (symbol.test(callee)) {
                    emit('call', callee, owner, at);
                    if (callee === 'defineProps' || callee === 'defineEmits') {
                        const input = node.arguments[0] ?? node.typeArguments?.[0];
                        const keys = input && ts.isArrayLiteralExpression(input) ? input.elements.map(literal)
                            : input && ts.isObjectLiteralExpression(input) ? input.properties.map(p => keyOf(p.name))
                                : input && ts.isTypeLiteralNode(input) ? input.members.map(p => keyOf(p.name)) : [];
                        if (!keys.length)
                            unresolved.add('dynamic-component-contract');
                        for (const key of keys) {
                            if (key && /^[a-zA-Z_$][\w$:-]*$/.test(key))
                                emit(callee === 'defineProps' ? 'prop' : 'emit', key, '', at);
                            else
                                unresolved.add('dynamic-component-contract');
                        }
                    }
                    if (/^(fetch|(?:axios|api|http)\.(?:get|put|patch|delete|post|head))$/.test(callee)) {
                        if (arg && resource.test(arg)) {
                            emit('api', arg, owner, at);
                            const method = callee === 'fetch' ? fetchMethod(node.arguments[1]) : callee.split('.')[1].toUpperCase();
                            if (method)
                                emit('api-method', method + ' ' + arg, owner, at);
                            else
                                unresolved.add('dynamic-api-method');
                        }
                        else
                            unresolved.add('dynamic-api');
                    }
                    if (['defineStore', 'useState', 'useReducer', 'useSelector', 'useDispatch', 'reactive', 'ref'].includes(callee) || /^use\w+Store$/.test(callee))
                        emit('store', callee, owner, at);
                    if (callee.endsWith('.addEventListener')) {
                        const handler = node.arguments[1];
                        if (arg && events.has(arg) && handler && ts.isIdentifier(handler))
                            emit('event', arg, handler.text, at);
                        else
                            unresolved.add('dynamic-event');
                    }
                }
                else
                    unresolved.add('dynamic-call');
            }
            if (ts.isPropertyAssignment(node)) {
                const key = ts.isIdentifier(node.name) ? node.name.text : literal(node.name);
                if (key === 'path') {
                    const route = literal(node.initializer);
                    if (route && resource.test(route))
                        emit('route', route, owner, at);
                    else
                        unresolved.add('dynamic-route');
                }
                if (key === 'component' && ts.isIdentifier(node.initializer))
                    emit('component', node.initializer.text, owner, at);
                if (key && ['required', 'min', 'max', 'pattern', 'validator', 'rules'].includes(key))
                    emit('rule', key, owner, at);
            }
            ts.forEachChild(node, child => visit(child, owner, depth + 1, node));
        }
        for (const statement of tree.statements) {
            if (!ts.canHaveModifiers(statement) || !ts.getModifiers(statement)?.some(m => m.kind === ts.SyntaxKind.ExportKeyword) ||
                ts.getModifiers(statement)?.some(m => m.kind === ts.SyntaxKind.DefaultKeyword))
                continue;
            if (ts.isFunctionDeclaration(statement) && statement.name)
                emit('named-export', statement.name.text, '', base + statement.getStart(tree));
            if (ts.isVariableStatement(statement))
                for (const d of statement.declarationList.declarations) {
                    if (ts.isIdentifier(d.name))
                        emit('named-export', d.name.text, '', base + d.getStart(tree));
                }
        }
        visit(tree, '', 0);
    }
    if (!path.endsWith('.vue'))
        script(content, 0, path.endsWith('x'));
    else {
        // 模板只提供保守的候选线索，不把字符串匹配当成 Vue 编译、可达性或业务预期。
        unresolved.add('vue-template-heuristic');
        const clean = content.replace(/<!--[\s\S]*?(?:-->|$)/g, m => ' '.repeat(m.length));
        if ((clean.match(/<script\b/gi)?.length ?? 0) > 2)
            throw new Error("Vue 脚本块数量越界");
        const markup = clean.replace(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi, (whole, attrs, body, i) => {
            if (/\bsrc\s*=/.test(attrs))
                unresolved.add('external-script');
            else
                script(body, i + whole.indexOf('>') + 1, /\b[jt]sx\b/.test(attrs));
            return ' '.repeat(whole.length);
        });
        if (/<script\b/i.test(markup)) {
            unresolved.add('invalid-script');
        }
        // 不在样式、文档等自定义区块提取事件。嵌套模板只保留候选线索。
        const start = /<template\b[^>]*>/i.exec(markup);
        const end = markup.toLowerCase().lastIndexOf('</template>');
        const scope = start && end > start.index ? markup.slice(start.index, end) : '';
        if (!scope)
            unresolved.add('missing-template');
        for (const tag of scope.matchAll(/<([a-zA-Z][\w-]*)\b([^<>]*)>/g)) {
            const name = tag[1];
            const offset = (start?.index ?? 0) + tag.index;
            if (tag[0].length > 4096) {
                unresolved.add('long-tag');
                continue;
            }
            if (/^[A-Z]|-/.test(name))
                emit('component', name, '', offset);
            // 顺序消费完整属性，不能在另一个属性的字符串值中识别指令。
            const attributes = /\s+([^\s"'=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+)))?/gy;
            const raw = tag[2];
            let stable;
            let blocked = false;
            const handlers = [];
            let cursor = 0;
            while (cursor < raw.length) {
                const attr = attributes.exec(raw);
                if (!attr) {
                    if (!/^\s*\/?\s*$/.test(raw.slice(cursor))) {
                        blocked = true;
                        unresolved.add('unknown-template-attribute');
                    }
                    break;
                }
                cursor = attributes.lastIndex;
                const key = attr[1];
                if (key === 'data-testid') {
                    if (stable)
                        blocked = true;
                    stable = stableDigest(attr[2] ?? attr[3] ?? attr[4]);
                    if (!stable)
                        blocked = true;
                }
                if (/^(?:v-bind$|v-on$|(?:v-bind:|:)(?:data-testid|dataTestid|\[))/.test(key))
                    blocked = true;
                const rule = /^(?:v-bind:|:)?(required|min|max|minlength|maxlength|pattern|rules)$/.exec(key);
                if (rule)
                    emit('rule', rule[1], name, offset);
                const model = /^v-model(?::([\w-]+))?(?:\.[\w-]+)*$/.exec(key);
                if (model) {
                    const binding = (attr[2] ?? attr[3] ?? attr[4] ?? '').trim();
                    if (symbol.test(binding))
                        emit('model', model[1] ?? 'modelValue', binding, offset);
                    else
                        unresolved.add('dynamic-model');
                }
                else if (key.startsWith('v-model:'))
                    unresolved.add('dynamic-model');
                const prop = /^(?:v-bind:|:)([\w-]+)$/.exec(key);
                if (prop && /^[A-Z]|-/.test(name))
                    emit('prop', prop[1], name, offset);
                const event = /^(?:@|v-on:)([\w:-]+)(?:\.[\w-]+)*$/.exec(key);
                if (!event)
                    continue;
                const value = (attr[2] ?? attr[3] ?? attr[4] ?? '').trim();
                if ((!events.has(event[1]) && !/^[A-Z]|-/.test(name)) || !value || value.length > 512) {
                    unresolved.add('dynamic-event');
                    continue;
                }
                // 只解析一个静态引用或直接调用，不保留参数，不执行内联表达式。
                const tree = ts.createSourceFile('event.ts', value, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS);
                const statement = tree.statements[0];
                if (tree.parseDiagnostics.length ||
                    tree.statements.length !== 1 || !statement || !ts.isExpressionStatement(statement)) {
                    unresolved.add('dynamic-event');
                    continue;
                }
                const expr = statement.expression;
                const ref = ts.isCallExpression(expr) ? expr.expression : expr;
                const handler = ref.getText(tree);
                if (symbol.test(handler)) {
                    if (!events.has(event[1])) {
                        emit('callback', event[1], handler, offset);
                        continue;
                    }
                    emit('event', event[1], handler, offset);
                    handlers.push([event[1], handler]);
                }
                else
                    unresolved.add('dynamic-event');
            }
            if (stable && !blocked) {
                emit('stable-control', stable, name, offset);
                for (const [event, handler] of handlers)
                    emit('stable-handler', stable + ':' + event, handler, offset);
            }
        }
    }
    return { path, sha256: createHash('sha256').update(content).digest('hex'), dependencies: [...dependencies], facts, unresolved: [...unresolved] };
}
