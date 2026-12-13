import { createHash } from 'node:crypto';
import { parseAssetBytes } from '../assets/index.js';
const record = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const own = (v, k) => record(v) && Object.hasOwn(v, k) ? v[k] : undefined;
const id = (v) => typeof v === 'string' && /^[A-Za-z0-9:_./-]{1,160}$/.test(v);
// 无网络、无文件读写；跨集合别名逐跳使用显式模式，不回退默认模式。
export function resolveOfflineFigmaVariable(bytes, sha256, variableId, modes) {
    const fail = (reason) => ({ status: 'unresolved', reason });
    if (bytes.length > 1024 * 1024 || !id(variableId))
        return fail('invalid-input');
    if ('sha256:' + createHash('sha256').update(bytes).digest('hex') !== sha256)
        return fail('digest-mismatch');
    const parsed = parseAssetBytes(bytes, 'variables.json', 'json');
    if (!parsed.ok)
        return fail('invalid-json');
    const meta = own(parsed.value, 'meta'), vars = own(meta, 'variables'), collections = own(meta, 'variableCollections');
    const chain = [];
    let key = variableId, expected;
    for (let depth = 0; depth < 32; depth++) {
        if (chain.includes(key))
            return fail('alias-cycle');
        chain.push(key);
        const v = own(vars, key), cid = own(v, 'variableCollectionId'), type = own(v, 'resolvedType');
        if (own(v, 'id') !== key || !id(cid))
            return fail('missing-variable');
        if (typeof type !== 'string' || !['FLOAT', 'BOOLEAN', 'STRING', 'COLOR'].includes(type))
            return fail('unsupported-type');
        if (expected !== undefined && type !== expected)
            return fail('alias-type-mismatch');
        expected = type;
        const collection = own(collections, cid), available = own(collection, 'modes'), mode = own(modes, cid);
        if (own(collection, 'id') !== cid || !id(mode) || !Array.isArray(available) || available.filter(m => own(m, 'modeId') === mode).length !== 1)
            return fail('unresolved-mode');
        const x = own(own(v, 'valuesByMode'), mode);
        if (own(x, 'type') === 'VARIABLE_ALIAS') {
            const next = own(x, 'id');
            if (!id(next))
                return fail('invalid-alias');
            key = next;
            continue;
        }
        let value;
        if (type === 'FLOAT' && typeof x === 'number' && Number.isFinite(x))
            value = x;
        else if (type === 'BOOLEAN' && typeof x === 'boolean')
            value = x;
        else if (type === 'COLOR' && record(x) && ['r', 'g', 'b', 'a'].every(c => typeof x[c] === 'number' && Number.isFinite(x[c]) && x[c] >= 0 && x[c] <= 1))
            value = ['r', 'g', 'b', 'a'].map(c => x[c]);
        // 不返回任意自由文本（可能包含设计注释或敏感内容）。
        else if (type === 'STRING' && typeof x === 'string')
            return fail('text-not-disclosed');
        else
            return fail('missing-or-invalid-value');
        return { status: 'resolved', type, value, chain, sourceSha256: sha256 };
    }
    return fail('alias-depth-limit');
}
