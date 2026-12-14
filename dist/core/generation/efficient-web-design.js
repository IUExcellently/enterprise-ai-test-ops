import { createHash } from 'node:crypto';
import { compileEfficientWeb } from './efficient-web.js';
const fail = (reason) => { throw Error('invalid-efficient-web-design:' + reason); };
const keyOf = (source, ref) => source + ':' + ref.normalize('NFC');
function fields(value, keys) {
    if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype)
        return false;
    const names = keys.split(' ');
    return Reflect.ownKeys(value).length === names.length && names.every(k => {
        const desc = Object.getOwnPropertyDescriptor(value, k);
        return desc?.enumerable && 'value' in desc;
    });
}
function list(value, max) {
    if (!Array.isArray(value) || !value.length || value.length > max || Object.keys(value).length !== value.length)
        return fail('size');
    return Array.from(value);
}
function readRow(raw, line, source, digest) {
    // 只解析“编号 | 描述 | JSON 标量”；描述不进入脚本，字面量允许含竖线。
    const parts = /^([^|]+)\|([^|]+)\|(.+)$/u.exec(raw);
    const ref = parts?.[1]?.trim();
    if (!ref || !parts?.[2]?.trim() || !parts[3] || raw.length > 4096 ||
        !/^[\p{L}\p{N}_][\p{L}\p{N}_.:-]{0,95}$/u.test(ref))
        return fail('row');
    const literal = parts[3].trim();
    if (!/^(?:"[^]*"|true|false|2\d\d)$/u.test(literal))
        return fail('literal');
    let expected;
    try {
        expected = JSON.parse(literal);
    }
    catch {
        return fail('literal');
    }
    if (typeof expected !== 'string' && typeof expected !== 'boolean' && typeof expected !== 'number')
        return fail('literal');
    return { source, digest, ref, line, expected };
}
/** 每个编号对应一条独立预期。宿主提供动作和断言位置，不得覆盖原始预期；不推断自然语言语义或授予执行权。 */
export function designEfficientWeb(input) {
    if (!fields(input, 'version caseId documents sourceFiles actions bindings') || input.version !== 1)
        return fail('shape');
    let total = 0;
    function checkedText(text, digest) {
        if (typeof text !== 'string' || !text.trim() || /\p{Cs}/u.test(text) || (total += Buffer.byteLength(text)) > 8 * 1024 * 1024 ||
            digest !== 'sha256:' + createHash('sha256').update(text).digest('hex'))
            return fail('material');
        return { text, digest };
    }
    const sourceFiles = list(input.sourceFiles, 1024).map(file => {
        if (!fields(file, 'path text digest'))
            return fail('source');
        const { digest } = checkedText(file.text, file.digest);
        return { path: file.path, digest };
    });
    const requirements = new Map();
    for (const doc of list(input.documents, 99)) {
        if (!fields(doc, 'source text digest') || (doc.source !== 'PRD' && doc.source !== 'UED'))
            return fail('document');
        const { text, digest } = checkedText(doc.text, doc.digest);
        const lines = text.split(/\r?\n/u, 1025);
        if (lines.length > 1024)
            return fail('size');
        for (const [i, raw] of lines.entries()) {
            if (!raw.trim())
                continue;
            const row = readRow(raw, i + 1, doc.source, digest);
            const key = keyOf(row.source, row.ref);
            if (requirements.has(key))
                return fail('ambiguous-ref');
            requirements.set(key, row);
            if (requirements.size > 99)
                return fail('size');
        }
    }
    const actions = list(input.actions, 99);
    const groups = actions.map(() => []);
    const locations = new Map();
    for (const binding of list(input.bindings, 99)) {
        if ((!fields(binding, 'after source ref op target') && !fields(binding, 'after source ref op path')) ||
            typeof binding.after !== 'number' || !Number.isSafeInteger(binding.after) || binding.after < 1 || binding.after > actions.length ||
            (binding.source !== 'PRD' && binding.source !== 'UED') || typeof binding.ref !== 'string' || binding.ref.length > 96)
            return fail('binding');
        const { after, ...assertion } = binding;
        const key = keyOf(binding.source, binding.ref);
        const row = requirements.get(key);
        const action = actions[after - 1];
        if (binding.op === 'expect-response' && (!action || typeof action !== 'object' || !('op' in action) ||
            action.op !== 'click' || groups[after - 1].length)) {
            throw new Error('接口响应断言必须是触发点击之后的首项断言；请调整绑定顺序');
        }
        if (!row || row.ref !== binding.ref || locations.has(key))
            return fail('unmatched-ref');
        locations.set(key, { after, line: row.line });
        groups[after - 1].push({ ...assertion, digest: row.digest, expected: row.expected });
    }
    if (locations.size !== requirements.size)
        return fail('uncovered-ref');
    const steps = actions.flatMap((action, i) => [action, ...groups[i]]);
    const compiled = compileEfficientWeb({ version: 1, caseId: input.caseId, sourceFiles, steps });
    // 阻止将附带自定义预期的断言混入动作数组。
    if (compiled.assertions.length !== requirements.size)
        return fail('inline-assertion');
    const coverage = compiled.assertions.map(a => ({ ...a, ...locations.get(keyOf(a.source, a.ref)) }));
    return { ...compiled, coverage };
}
