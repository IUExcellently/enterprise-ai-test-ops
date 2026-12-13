// 工程夹具：按操作和有限输入登记响应，不接受远程目标，不产生正式运行或采证许可。
import { runBoundReadWorkflow } from './bound-read-workflow.js';
const reject = () => { throw new Error('只读合成夹具的登记行与操作契约不一致'); };
const key = (operation, argument) => JSON.stringify([operation, argument]);
const object = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
/** 同一组预期断言可以对不同独立数据集运行；只有登记的有限输入才能取到响应。 */
export function compileRegisteredFixtureResponses(catalog, rows) {
    if (!Array.isArray(catalog) || !catalog.length || catalog.length > 32 ||
        !Array.isArray(rows) || !rows.length || rows.length > 256)
        return reject();
    const operations = new Map(catalog.map(op => [op.id, op]));
    const responses = new Map();
    for (const row of rows) {
        if (!object(row) || Object.keys(row).length !== 4 ||
            !['operation', 'argument', 'status', 'values'].every(k => Object.hasOwn(row, k)))
            return reject();
        const op = operations.get(row.operation);
        if (!op || (op.input === null ? row.argument !== null : row.argument === null || !op.input.values.includes(row.argument)) ||
            !Number.isInteger(row.status) || row.status < 200 || row.status > 599 || !object(row.values))
            return reject();
        const id = key(row.operation, row.argument);
        const pointers = Object.keys(op.fields);
        if (responses.has(id) || pointers.length > 32 || Object.keys(row.values).length !== pointers.length)
            return reject();
        const body = Object.create(null);
        for (const p of pointers) {
            if (!/^(?:\/[A-Za-z][A-Za-z0-9_]{0,30}){1,4}$/.test(p) || !Object.hasOwn(row.values, p))
                return reject();
            const value = row.values[p];
            if (value === undefined || !op.fields[p].values.includes(value))
                return reject();
            const parts = p.slice(1).split('/');
            if (parts.some(part => ['constructor', 'prototype', '__proto__'].includes(part)))
                return reject();
            let node = body;
            for (const part of parts.slice(0, -1)) {
                if (!Object.hasOwn(node, part))
                    node[part] = Object.create(null);
                const child = node[part];
                if (!object(child))
                    return reject();
                node = child;
            }
            const last = parts.at(-1);
            if (Object.hasOwn(node, last))
                return reject();
            node[last] = value;
        }
        responses.set(id, { status: row.status, body });
    }
    // 缺行表示夹具不完整，不伪造成 404 或有效业务失败；预检先于任何调度。
    for (const op of operations.values()) {
        const args = op.input === null ? [null] : op.input.values;
        if (args.length > 32 || args.some(arg => !responses.has(key(op.id, arg))))
            return reject();
    }
    return (operation, argument) => structuredClone(responses.get(key(operation, argument)) ?? reject());
}
export async function runRegisteredFixtureRead(plan, catalog, rows) {
    const respond = compileRegisteredFixtureResponses(catalog, rows);
    return runBoundReadWorkflow(plan, catalog, (op, arg) => Promise.resolve(respond(op, arg)));
}
