/** V7 仅允许第一方合成工单的三个顺序转换；名称、动作、前置状态及可观测字段全部固定。 */
export const workorderTarget = 'synthetic-workorder-navigation';
export const workorderTransitions = [
    { kind: 'open-menu', role: 'button', label: '工单菜单', from: '起始页', to: '工单列表' },
    { kind: 'choose-tab', role: 'tab', label: '待办工单', from: '工单列表', to: '待办列表' },
    { kind: 'open-detail', role: 'button', label: '工单甲详情', from: '待办列表', to: '工单详情' }
];
const fail = () => { throw Error('workorder-v7-scope'); };
const obj = (x) => !!x && typeof x === 'object' && !Array.isArray(x) ? x : fail();
const exact = (x, keys) => Object.keys(x).length === keys.length && keys.every(k => Object.hasOwn(x, k));
export function parseWorkorderV7(input, ids) {
    const p = obj(input), ops = p.operations, aa = p.assertions;
    const fields = ['version', 'targetId', 'maxOperations', 'operations', 'assertions', 'packetId', 'caseId', 'caseVersion', 'mergeDigest', 'roleId', 'viewportId', 'maxDurationMs', 'evidence', 'stopConditions'];
    if (Object.keys(p).some(k => !fields.includes(k)) || p.version !== 7 || p.targetId !== workorderTarget || ids.length !== 3 || new Set(ids).size !== 3 ||
        !ids.every(k => /^[a-z][a-z0-9-]{0,63}$/u.test(k)) || !Array.isArray(ops) || ops.length !== 3 ||
        !Array.isArray(aa) || aa.length !== 3 || p.maxOperations !== 6)
        return fail();
    const seen = new Set();
    return workorderTransitions.map((t, i) => {
        const o = obj(ops[i]), a = obj(aa[i]), stepId = ids[i];
        if (!exact(o, ['stepId', 'kind', 'label', 'from', 'to']) || o.stepId !== stepId || o.kind !== t.kind || o.label !== t.label || o.from !== t.from || o.to !== t.to ||
            !exact(a, ['id', 'stepId', 'kind', 'label', 'expected']) || a.stepId !== stepId || a.kind !== 'visible' || a.label !== t.to || a.expected !== true ||
            typeof a.id !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/u.test(a.id) || seen.has(a.id))
            return fail();
        seen.add(a.id);
        return { stepId, kind: t.kind, label: t.label, from: t.from, to: t.to };
    });
}
