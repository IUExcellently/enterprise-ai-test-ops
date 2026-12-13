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
    id(sourceId);
    if (bytes.byteLength > 1024 * 1024)
        fail();
    if (!['json', 'yaml'].includes(format) || typeof importedAt !== 'string' || !Number.isFinite(Date.parse(importedAt)))
        fail();
    const input = parseAssetBytes(bytes, 'interface-document', format);
    if (!input.ok)
        fail();
    const root = obj(input.value);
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
            operations.push({ operationId, method: method.toUpperCase(), path, locator, statuses, parameters: parameterList, designDrafts: designFor(parameterList), testCase: tc, expectedSource: 'document', executionAuthorized: false });
        }
    }
    if (!operations.length)
        fail();
    return { kind: 'OpenApiDraftImport', sourceId, sourceDigest, sourceBytes: bytes.byteLength, openapi: root.openapi, apiVersion, importedAt, operations, executionAuthorized: false };
}
