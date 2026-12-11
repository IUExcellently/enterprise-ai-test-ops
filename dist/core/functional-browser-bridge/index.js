import { randomUUID } from 'node:crypto';
const reject = (code) => { throw Error('functional-bridge-' + code); };
const id = (v) => typeof v === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}$/u.test(v);
const state = (v) => id(v) || (typeof v === 'string' && /^sha256:[0-9a-f]{64}$/u.test(v));
const integer = (v, min, max) => typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max;
function shape(v, required, optional = []) {
    if (v === null || typeof v !== 'object' || Array.isArray(v))
        return false;
    return required.every(k => Object.hasOwn(v, k)) && Object.keys(v).every(k => required.includes(k) || optional.includes(k));
}
/** 仅供受信宿主构造。策略凭据、时钟、实时浏览器重核和资源清单由适配器负责；决策不承诺动作成功。 */
export function createFunctionalBridge(config) {
    if (!shape(config, ['sessionId', 'targetId', 'expiresAtMs', 'maxActions', 'maxObservations'], ['nativeDisclosure']) ||
        ('nativeDisclosure' in config && (!Object.hasOwn(config, 'nativeDisclosure') || config.nativeDisclosure !== true)) || !id(config.sessionId) || !id(config.targetId) || !integer(config.expiresAtMs, 1, Number.MAX_SAFE_INTEGER) ||
        !integer(config.maxActions, 0, 128) || !integer(config.maxObservations, 1, 129))
        return reject('scope-invalid');
    const { sessionId, targetId, expiresAtMs, maxActions, maxObservations, nativeDisclosure } = config;
    const epoch = randomUUID();
    let count = 0, attempts = 0, lastMs = 0, closed = false;
    let current = null;
    function time(nowMs) {
        if (closed)
            return 'session-closed';
        if (!integer(nowMs, lastMs, Number.MAX_SAFE_INTEGER)) {
            closed = true;
            current = null;
            return 'clock-invalid';
        }
        lastMs = nowMs;
        if (nowMs >= expiresAtMs) {
            closed = true;
            current = null;
            return 'scope-expired';
        }
        return null;
    }
    function openObservation(input, nowMs) {
        current = null;
        const t = time(nowMs);
        if (t)
            return reject(t);
        if (count >= maxObservations) {
            closed = true;
            return reject('observation-budget');
        }
        count++;
        if (!shape(input, ['routeId', 'stateId', 'controls']) || !id(input.routeId) || !state(input.stateId) ||
            !Array.isArray(input.controls) || input.controls.length > 128)
            return reject('observation-invalid');
        const byId = new Map();
        const candidates = [];
        for (const c of input.controls) {
            if (!shape(c, ['id', 'role', 'visible', 'enabled'], ['resourceId', 'disclosure']) || !id(c.id) || !id(c.role) || byId.has(c.id) ||
                ('disclosure' in c && (!Object.hasOwn(c, 'disclosure') || nativeDisclosure !== true || c.role !== 'summary' || (c.disclosure !== 'closed' && c.disclosure !== 'open'))) ||
                typeof c.visible !== 'boolean' || typeof c.enabled !== 'boolean' || ('resourceId' in c && (!id(c.resourceId) || c.role !== 'link')))
                return reject('control-invalid');
            const resourceId = c.visible && c.enabled && c.role === 'link' && id(c.resourceId) ? c.resourceId : null;
            const disclosureAction = c.visible && c.enabled && c.disclosure ? (c.disclosure === 'closed' ? 'expand-disclosure' : 'collapse-disclosure') : null;
            byId.set(c.id, { inspect: c.visible, resourceId, disclosureAction });
            if (disclosureAction)
                candidates.push(Object.freeze({ controlId: c.id, action: disclosureAction }));
            if (c.visible)
                candidates.push(Object.freeze({ controlId: c.id, action: 'inspect' }));
            if (resourceId)
                candidates.push(Object.freeze({ controlId: c.id, action: 'navigate' }));
        }
        const { stateId, routeId } = input;
        const observationId = epoch + '-' + count;
        current = { observationId, stateId, routeId, byId };
        return Object.freeze({ sessionId, targetId, stateId, routeId, observationId, candidates: Object.freeze(candidates) });
    }
    function decide(input, nowMs) {
        const bound = current;
        current = null;
        const audit = Object.freeze({ sessionId, targetId, observationId: bound?.observationId ?? null, stateId: bound?.stateId ?? null,
            routeId: bound?.routeId ?? null, attempt: Math.min(attempts + 1, maxActions), observations: count, executed: false });
        const denied = (reason) => ({ ok: false, reason, audit });
        const t = time(nowMs);
        if (t)
            return denied(t);
        if (attempts >= maxActions) {
            closed = true;
            return denied('action-budget');
        }
        attempts++;
        if (!bound)
            return denied('no-current-observation');
        if (!shape(input, ['sessionId', 'targetId', 'observationId', 'stateId', 'controlId', 'action']) ||
            !id(input.controlId) || (input.action !== 'inspect' && input.action !== 'navigate' && input.action !== 'expand-disclosure' && input.action !== 'collapse-disclosure'))
            return denied('invalid-proposal');
        if (input.sessionId !== sessionId || input.targetId !== targetId || input.stateId !== bound.stateId ||
            input.observationId !== bound.observationId)
            return denied('stale-binding');
        const item = bound.byId.get(input.controlId);
        if (!item?.inspect || (input.action === 'navigate' && !item.resourceId) ||
            ((input.action === 'expand-disclosure' || input.action === 'collapse-disclosure') && input.action !== item.disclosureAction))
            return denied('not-permitted');
        return Object.freeze({ ok: true, reason: 'proposal-accepted', action: input.action, controlId: input.controlId,
            resourceId: input.action === 'navigate' ? item.resourceId : null, audit });
    }
    return Object.freeze({ openObservation, decide, invalidate: () => { current = null; }, close: () => { closed = true; current = null; } });
}
