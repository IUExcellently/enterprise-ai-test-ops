import { createHash } from 'node:crypto';
import { parseAssetBytes } from '../assets/parse.js';
import { createSchemaValidator } from '../assets/schema.js';
const digest = (b) => createHash('sha256').update(b).digest('hex');
function fail() { throw new Error('OpenAPI 文档不符合受限离线导入契约'); }
function obj(v) {
    if (!v || typeof v !== 'object' || Array.isArray(v))
        fail();
    return v;
}
function id(v) {
    if (typeof v !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_.-]{0,63}$/.test(v))
        fail();
    return v;
}
const designFor = (parameters) => {
    const draft = (focus, parameter, documentedBound) => ({
        focus, parameter: parameter ? { name: parameter.name, location: parameter.location } : null, documentedBound,
        basis: 'document', businessExpectation: 'requires-independent-review',
        reviewStatus: 'draft', executionAuthorized: false,
    });
    return [draft('documented-response', null, null), ...parameters.flatMap(p => [
            ...(p.required ? [draft('missing-required', p, null)] : []),
            ...(p.type !== null ? [draft('wrong-type', p, null)] : []),
            ...(p.minimum !== null ? [draft('minimum', p, p.minimum)] : []),
            ...(p.maximum !== null ? [draft('maximum', p, p.maximum)] : []),
        ])];
};
const methods = ['get', 'head', 'post', 'put', 'patch', 'delete', 'options', 'trace'];
/** 仅读取调用者已经持有的字节；不访问 servers 或远程引用，不保留描述、示例或鉴权值。 */
export function importOpenApiDrafts(bytes, format, sourceId, importedAt) {
    return readOpenApiDrafts(bytes, format, sourceId, importedAt);
}
function readOpenApiDrafts(bytes, format, sourceId, importedAt, select) {
    id(sourceId);
    if (bytes.byteLength > 1024 * 1024)
        fail();
    if (!['json', 'yaml'].includes(format) || typeof importedAt !== 'string' || !Number.isFinite(Date.parse(importedAt)))
        fail();
    const input = parseAssetBytes(bytes, 'interface-document', format);
    if (!input.ok)
        fail();
    const root = obj(input.value);
    if (select && Object.hasOwn(root, 'jsonSchemaDialect'))
        fail();
    if (typeof root.openapi !== 'string' || !/^3\.[01]\.\d{1,3}$/.test(root.openapi))
        fail();
    const apiVersion = obj(root.info).version;
    if (typeof apiVersion !== 'string' || !/^[A-Za-z0-9._+-]{1,64}$/.test(apiVersion))
        fail();
    const sourceDigest = digest(bytes);
    function reference(key) {
        if (typeof key !== 'string' || !/^#(?:\/[a-zA-Z0-9_.~-]+){1,12}$/.test(key))
            fail();
        let value = root;
        for (const segment of key.slice(2).split('/')) {
            const k = segment.replace(/~1/g, '/').replace(/~0/g, '~');
            const v = obj(value);
            if (!Object.hasOwn(v, k))
                fail();
            value = v[k];
        }
        return value;
    }
    // 全文只做本地引用验证，永不取远端；递归结构拒绝而不展开。
    const done = new WeakSet(), active = new WeakSet();
    let visits = 0;
    function check(v, depth) {
        if (v === null || typeof v !== 'object')
            return;
        if (active.has(v) || depth > 64 || ++visits > 50_000)
            fail();
        if (done.has(v))
            return;
        active.add(v);
        if (Object.hasOwn(v, '$ref'))
            check(reference(obj(v).$ref), depth + 1);
        for (const child of Object.values(v))
            check(child, depth + 1);
        active.delete(v);
        done.add(v);
    }
    check(root, 0);
    function deref(v) {
        let row = obj(v);
        while (Object.hasOwn(row, '$ref')) {
            if (Object.keys(row).length !== 1)
                fail();
            row = obj(reference(row.$ref));
        }
        return row;
    }
    // 仅投影结构，示例、秘密和认证端点不输出。
    function media(container) {
        if (container === undefined)
            return [];
        const content = obj(container);
        if (Object.keys(content).length > 16)
            fail();
        return Object.entries(content).map(([type, value]) => {
            if (!/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(type) || type.length > 100)
                fail();
            const entry = obj(value), schema = entry.schema === undefined ? {} : deref(entry.schema);
            return { mediaType: type, schemaDigest: schema && digest(JSON.stringify(schema)), schemaType: ['object', 'array', 'boolean', 'string', 'integer', 'number', 'null'].includes(String(schema.type)) ? String(schema.type) : null,
                propertyNames: schema.properties === undefined ? [] : Object.keys(obj(schema.properties)).slice(0, 128).map(id),
                projectionOnly: true };
        });
    }
    function servers(raw) {
        if (!Array.isArray(raw) || raw.length > 16)
            fail();
        return raw.map(v => {
            const value = obj(v).url;
            if (typeof value !== 'string' || value.length > 512 || /[?#@\\]/.test(value) || value.startsWith('//'))
                fail();
            if (/[{}]/.test(value))
                return { sourceDigest: digest(value), kind: 'template-needs-review', executionAuthorized: false };
            const relative = value.startsWith('/');
            if (!relative && !/^https?:\/\//.test(value))
                fail();
            const url = new URL(value, 'https://synthetic.invalid');
            if (!/^\/(?:[A-Za-z0-9_./~-]*)$/.test(url.pathname) || url.username || url.password)
                fail();
            return { kind: relative ? 'relative' : 'absolute', origin: relative ? null : url.origin, basePath: url.pathname, executionAuthorized: false };
        });
    }
    const definitions = obj(obj(root.components ?? {}).securitySchemes ?? {});
    const schemes = Object.entries(definitions).map(([key, raw]) => {
        const row = deref(raw), name = id(key), type = id(row.type);
        return { name, type, scheme: type === 'http' ? id(row.scheme) : null,
            location: type === 'apiKey' ? id(row.in) : null, parameter: type === 'apiKey' ? id(row.name) : null,
            flows: type === 'oauth2' ? Object.keys(obj(row.flows)).map(id) : [], secretIncluded: false };
    });
    function security(raw) {
        if (!Array.isArray(raw) || raw.length > 32)
            fail();
        return raw.map(group => Object.entries(obj(group)).map(([key, scopes]) => {
            if (!Object.hasOwn(definitions, key) || !Array.isArray(scopes) || scopes.length > 64 ||
                scopes.some(v => typeof v !== 'string' || !/^[-A-Za-z0-9_.:]{1,80}$/.test(v)))
                fail();
            return { scheme: id(key), scopes: scopes };
        }));
    }
    const validate = createSchemaValidator();
    const operations = [];
    const seen = new Set();
    for (const [path, pathValue] of Object.entries(obj(root.paths))) {
        if (path.startsWith('x-'))
            continue;
        if (!/^\/(?:[A-Za-z0-9_{}-]+(?:\/[A-Za-z0-9_{}-]+)*)?$/.test(path) || path.length > 160)
            fail();
        const item = deref(pathValue);
        for (const method of methods.filter(m => Object.hasOwn(item, m))) {
            if (operations.length >= 256)
                fail();
            const op = deref(item[method]);
            const operationId = op.operationId === undefined ? null : id(op.operationId);
            if (operationId && seen.has(operationId))
                fail();
            if (operationId)
                seen.add(operationId);
            const locator = '#/paths/' + path.replace(/\//g, '~1') + '/' + method;
            const statuses = Object.keys(obj(op.responses)).filter(k => !k.startsWith('x-')).sort();
            if (!statuses.length || statuses.some(k => !/^([1-5](?:[0-9]{2}|XX)|default)$/.test(k)))
                fail();
            const parameters = new Map();
            for (const list of [item.parameters, op.parameters]) {
                if (list === undefined)
                    continue;
                if (!Array.isArray(list) || list.length > 64)
                    fail();
                const scope = new Set();
                for (const p of list) {
                    const v = deref(p), name = id(v.name);
                    if (typeof v.in !== 'string' || !['query', 'path', 'header', 'cookie'].includes(v.in))
                        fail();
                    const k = v.in + ':' + name;
                    if (scope.has(k) || (v.required !== undefined && typeof v.required !== 'boolean') || (v.in === 'path' && v.required !== true))
                        fail();
                    scope.add(k);
                    const schema = v.schema === undefined ? {} : deref(v.schema);
                    const scalar = ['string', 'integer', 'number', 'boolean', 'object', 'array', 'null'];
                    parameters.set(k, { name, location: v.in, required: v.required === true, type: typeof schema.type === 'string' && scalar.includes(schema.type) ? schema.type : null,
                        minimum: typeof schema.minimum === 'number' && Number.isFinite(schema.minimum) ? schema.minimum : null,
                        maximum: typeof schema.maximum === 'number' && Number.isFinite(schema.maximum) ? schema.maximum : null });
                }
            }
            const tc = { schemaVersion: 1, kind: 'TestCase', id: 'tc-api-' + digest(sourceId + '\n' + locator).slice(0, 24), version: 1,
                title: '审核接口 ' + method.toUpperCase() + ' ' + path, testType: 'api', priority: 'medium', covers: [],
                steps: [{ id: 'review-response', action: '核对文档列出的响应，并为该业务场景独立确认预期。', expected: '文档列出的响应：' + statuses.join('、') + '。具体成功条件待审核。' }],
                automation: { status: 'planned' }, origin: { method: 'imported', createdBy: { type: 'program', id: 'openapi-import' }, createdAt: importedAt }, review: { status: 'draft' } };
            if (!validate(tc, 'imported-test-case').ok)
                fail();
            const parameterList = [...parameters.values()];
            if (parameterList.some(p => p.minimum !== null && p.maximum !== null && p.minimum > p.maximum))
                fail();
            const body = op.requestBody === undefined ? null : deref(op.requestBody);
            const requestMedia = media(body?.content);
            const responseMedia = statuses.map(status => ({ status, media: media(deref(obj(op.responses)[status]).content) }));
            if (select && select.key.method === method.toUpperCase() && select.key.path === path && statuses.includes(select.key.status)) {
                const response = deref(obj(op.responses)[select.key.status]);
                const json = obj(response.content ?? {})['application/json'];
                if (json !== undefined && obj(json).schema !== undefined)
                    select.receive(deref(obj(json).schema));
            }
            operations.push({ servers: servers(op.servers ?? item.servers ?? root.servers ?? []), requestMedia, responseMedia, securityRequirements: security(op.security ?? root.security ?? []), operationId, method: method.toUpperCase(), path, locator, statuses, parameters: parameterList, designDrafts: designFor(parameterList), testCase: tc, expectedSource: 'document', executionAuthorized: false });
        }
    }
    if (!operations.length)
        fail();
    return { kind: 'OpenApiDraftImport', sourceId, sourceDigest, sourceBytes: bytes.byteLength, securitySchemes: schemes, openapi: root.openapi, apiVersion, importedAt, operations, executionAuthorized: false };
}
/** 仅比较内存中的离线样本，不代表真实接口测试、执行授权或门禁证据。 */
export function checkOpenApiResponseSample(bytes, format, selection, sampleBytes) {
    const result = (status, reason) => ({
        kind: 'OfflineResponseSampleCheck', status, reason, executionAuthorized: false, formalEvidence: false,
    });
    if (sampleBytes.length > 65536 || bytes.length > 1024 * 1024)
        return result('indeterminate', 'size-limit');
    if (!/^[1-5][0-9]{2}$/.test(selection.status))
        return result('indeterminate', 'exact-status-required');
    let schema;
    try {
        readOpenApiDrafts(bytes, format, 'offline-sample', '2000-01-01T00:00:00Z', { key: selection, receive: s => { schema = s; } });
    }
    catch {
        return result('indeterminate', 'unsupported-document');
    }
    const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
    if (!schema || schema.type !== 'object' || schema.additionalProperties !== false || !isMap(schema.properties) ||
        Object.keys(schema).some(k => !['type', 'properties', 'additionalProperties', 'required', 'description', 'title'].includes(k)))
        return result('indeterminate', 'unsupported-schema');
    const props = schema.properties, required = schema.required ?? [];
    if ((Object.hasOwn(schema, 'required') && schema.required === null) || Object.keys(props).length > 64 || !Array.isArray(required) ||
        new Set(required).size !== required.length || required.some(k => typeof k !== 'string' || !Object.hasOwn(props, k)))
        return result('indeterminate', 'unsupported-schema');
    // 必须先检查所有声明，包括样本没有提供的可选字段，不能悄悄跳过未知关键字。
    const rules = new Map();
    for (const [k, v] of Object.entries(props)) {
        if (!isMap(v) || typeof v.type !== 'string' || !['integer', 'string', 'boolean'].includes(v.type) ||
            Object.keys(v).some(x => !['type', 'description', 'title'].includes(x) && !(v.type === 'integer' && ['minimum', 'maximum'].includes(x))) ||
            ['minimum', 'maximum'].some(x => Object.hasOwn(v, x) && !Number.isSafeInteger(v[x])) ||
            (typeof v.minimum === 'number' && typeof v.maximum === 'number' && v.minimum > v.maximum))
            return result('indeterminate', 'unsupported-schema');
        rules.set(k, v.type);
    }
    const parsed = parseAssetBytes(sampleBytes, 'offline-sample', 'json');
    if (!parsed.ok)
        return result('indeterminate', 'unreadable-sample');
    // 对非整数词法或超出精确范围的数字保守拒判，避免解析器舍入后误报匹配。
    const precise = (input) => {
        const tokens = Buffer.from(input).toString('utf8').match(/"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g) ?? [];
        return !tokens.some(t => t[0] !== '"' && (!/^-?\d+$/.test(t) || !Number.isSafeInteger(Number(t))));
    };
    if (!precise(sampleBytes) || (format === 'json' && !precise(bytes)))
        return result('indeterminate', 'numeric-precision');
    if (format === 'yaml' && Object.values(props).some(v => isMap(v) && ('minimum' in v || 'maximum' in v)))
        return result('indeterminate', 'yaml-bound-precision');
    const sample = parsed.value;
    if (!isMap(sample) || required.some((k) => typeof k !== 'string' || !Object.hasOwn(sample, k)) || Object.keys(sample).some(k => !rules.has(k)))
        return result('mismatch', 'object-shape');
    for (const [k, v] of Object.entries(sample)) {
        const rule = props[k];
        if (rules.get(k) === 'integer') {
            if (typeof v !== 'number' || !Number.isInteger(v))
                return result('mismatch', 'scalar-type');
            if (!Number.isSafeInteger(v))
                return result('indeterminate', 'numeric-precision');
            if ((typeof rule.minimum === 'number' && v < rule.minimum) || (typeof rule.maximum === 'number' && v > rule.maximum))
                return result('mismatch', 'integer-bound');
        }
        else if (typeof v !== rules.get(k))
            return result('mismatch', 'scalar-type');
    }
    return result('match', 'supported-contract');
}
