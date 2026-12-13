function fail(reason) { throw Error('declarative-operations-' + reason); }
function record(value) {
    if (value === null || typeof value !== 'object' || Array.isArray(value))
        return fail('shape');
    return value;
}
function name(value) {
    if (typeof value !== 'string' || value !== value.trim() || value.length < 1 || value.length > 80 || !(/^[\p{L}\p{N} ()_-]+$/u.test(value)))
        return fail('label');
    return value;
}
/** 原生草案原顺序是权威；一个步骤先核验选中项，再选择，再观察该步全部必要断言。 */
export function parseOrderedOperations(plan, stepIds) {
    const p = record(plan);
    if (p.version !== 3 || !Array.isArray(p.operations) || p.operations.length !== stepIds.length || !stepIds.length || stepIds.length > 64 ||
        stepIds.some(id => !(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/u.test(id))) || new Set(stepIds).size !== stepIds.length)
        return fail('steps');
    if (!Array.isArray(p.assertions) || p.assertions.length > 64 || typeof p.maxOperations !== 'number' || !Number.isSafeInteger(p.maxOperations) ||
        p.maxOperations < p.operations.length + p.assertions.length)
        return fail('budget');
    const covered = new Set(), seenIds = new Set();
    let last = -1;
    for (const raw of p.assertions) {
        const a = record(raw);
        const index = typeof a.stepId === 'string' ? stepIds.indexOf(a.stepId) : -1;
        if (index < 0 || index < last || typeof a.id !== 'string' || !(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/u.test(a.id)) || seenIds.has(a.id) ||
            !['visible', 'required'].includes(String(a.kind)) || typeof a.expected !== 'boolean')
            return fail('assertion');
        name(a.label);
        seenIds.add(a.id);
        covered.add(stepIds[index]);
        last = index;
    }
    if (covered.size !== stepIds.length)
        return fail('missing-assertion');
    return p.operations.map((value, i) => {
        const raw = record(value), keys = ['stepId', 'kind', 'label', 'fromOption', 'option'];
        if (Object.keys(raw).length !== keys.length || keys.some(k => !Object.hasOwn(raw, k)) || raw.kind !== 'select-option' || raw.stepId !== stepIds[i])
            return fail('operation');
        return { stepId: stepIds[i], kind: 'select-option', label: name(raw.label), fromOption: name(raw.fromOption), option: name(raw.option) };
    });
}
