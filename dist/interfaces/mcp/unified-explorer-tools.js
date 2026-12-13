import { createNavigationSession } from './unified-semantic-navigation.js';
import { createNativeFormSession } from './unified-native-form.js';
import { createWorkorderSession } from './unified-explorer-workorder.js';
import { randomUUID } from 'node:crypto';
import { createPersonnelSession } from './explorer-personnel-session.js';
import { createBoundedSession } from './explorer-bounded-session.js';
const targets = ['personnel', 'delivery', 'course', 'workorder', 'workorder-form', 'booking-form', 'semantic-menu', 'semantic-tree', 'access-form'];
export const unifiedTools = [
    { name: 'read_checkpoint', description: '读取本次观察状态路径；不含操作凭据，不授予恢复执行权限。', inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
    { name: 'observe_candidates', description: '首次选择固定合成夹具，之后只读当前会话。', inputSchema: { type: 'object', properties: { target: { enum: targets } }, required: ['target'], additionalProperties: false } },
    { name: 'choose_candidate', description: '仅消费当前观察中的一次性候选，不接受原始值。', inputSchema: { type: 'object', properties: { candidateId: { type: 'string', maxLength: 36 } }, required: ['candidateId'], additionalProperties: false } },
];
export function createUnifiedTools() {
    let target, session, closed = false, busy = false;
    let workorder;
    let native;
    let nav;
    const grants = new Map();
    const history = [];
    const edges = [];
    const unexplored = [];
    let actions = new Map();
    function remember(frame, id) {
        const prev = history.at(-1);
        if (!prev || prev.observationId !== frame.observationId) {
            if (prev) {
                const chosen = typeof id === 'string' ? actions.get(id) : undefined;
                if (!chosen || prev.generation + 1 !== frame.generation)
                    throw Error('lab-transition-missing');
                const { action } = chosen;
                for (const [candidateId, known] of actions)
                    if (candidateId !== id)
                        unexplored.push(known);
                edges.push({ from: prev.observationId, to: frame.observationId, fromState: prev.stateId, toState: frame.stateId, action, ...(action === 'open-detail' ? { relation: 'into-detail' } : action === 'close-detail' || action === 'collapse-menu' ? { relation: 'back-to-parent' } : action === 'expand-menu' ? { relation: 'into-menu' } : action === 'switch-tab' ? { relation: 'sibling-tab' } : {}) });
            }
            history.push({ observationId: frame.observationId, stateId: frame.stateId, generation: frame.generation });
        }
        actions = new Map(frame.candidates.map(c => [c.candidateId, { observationId: frame.observationId, controlId: c.controlId, action: c.action, label: c.label }]));
        return { ...frame, transitions: edges.map(e => ({ ...e })) };
    }
    const close = () => { closed = true; grants.clear(); session?.close(); workorder?.close(); native?.close(); nav?.close(); };
    async function call(name, args) {
        if (closed || busy)
            throw Error('lab-session-unavailable');
        if (name === 'read_checkpoint') {
            if (!args || typeof args !== 'object' || Array.isArray(args) || Object.keys(args).length || !history.length)
                throw Error('lab-checkpoint-unavailable');
            return { version: 1, target, states: history.map(x => ({ ...x })), transitions: edges.map(x => ({ ...x })), unexplored: [...unexplored, ...actions.values()].map(x => ({ ...x })), uniqueStateCount: new Set(history.map(x => x.stateId)).size, authorization: 'not-inherited', formal: false };
        }
        if (!args || typeof args !== 'object' || Array.isArray(args) || Object.keys(args).length !== 1)
            throw Error('lab-invalid-arguments');
        busy = true;
        try {
            const requested = name === 'observe_candidates' && 'target' in args ? args.target : target;
            if (requested === 'semantic-menu' || requested === 'semantic-tree') {
                if (target && requested !== target)
                    throw Error('lab-target-mismatch');
                if (name === 'observe_candidates' && (!('target' in args) || args.target !== requested))
                    throw Error('lab-target-mismatch');
                target = requested;
                nav ??= createNavigationSession(requested);
                const f = await nav.call(name, name === 'observe_candidates' ? {} : args);
                return remember(f, 'candidateId' in args ? args.candidateId : undefined);
            }
            if (requested === 'access-form' || requested === 'booking-form' || requested === 'workorder-form') {
                if (name === 'observe_candidates' && (!('target' in args) || args.target !== requested))
                    throw Error('lab-target-mismatch');
                if (target && requested !== target)
                    throw Error('lab-target-mismatch');
                target = requested;
                native ??= createNativeFormSession(requested);
                const f = await native.call(name, name === 'observe_candidates' ? {} : args);
                return remember(f, 'candidateId' in args ? args.candidateId : undefined);
            }
            if (target === 'workorder' || (name === 'observe_candidates' && 'target' in args && args.target === 'workorder')) {
                if (target && target !== 'workorder')
                    throw Error('lab-target-mismatch');
                if (name === 'observe_candidates' && (!('target' in args) || args.target !== 'workorder'))
                    throw Error('lab-target-mismatch');
                target = 'workorder';
                workorder ??= createWorkorderSession();
                const f = await workorder.call(name, name === 'observe_candidates' ? {} : args);
                return remember({ target, observationId: f.observationId, stateId: f.stateId, generation: f.generation, remaining: f.remaining, observation: f.observed, transitions: f.transitions, formal: false, networkRequests: 0, candidates: f.candidates.map(c => ({ candidateId: c.ticket.candidateId, label: c.label, sessionId: f.sessionId, targetId: f.targetId, stateId: f.stateId, observationId: f.observationId, generation: f.generation, controlId: ['查看工单甲', '返回列表'].includes(c.label) ? 'workorder-detail' : 'expedite', action: ['查看工单甲', '返回列表'].includes(c.label) ? 'toggle-detail' : 'toggle-checkbox', authorization: 'fixed-synthetic-only', risk: 'bounded-local', remaining: f.remaining })) }, 'candidateId' in args ? args.candidateId : undefined);
            }
            let selected;
            if (name === 'observe_candidates' && 'target' in args && targets.includes(args.target)) {
                if (target && target !== args.target)
                    throw Error('lab-target-mismatch');
                target = args.target;
                session ??= target === 'personnel' ? createPersonnelSession() : createBoundedSession(target === 'delivery' ? 'delivery' : 'course');
            }
            else if (name === 'choose_candidate' && 'candidateId' in args && typeof args.candidateId === 'string') {
                selected = grants.get(args.candidateId);
                if (!selected)
                    throw Error('lab-stale-observation');
            }
            else
                throw Error('lab-invalid-arguments');
            grants.clear();
            if (!session)
                throw Error('lab-session-unavailable');
            const person = target === 'personnel';
            const frame = await session.call(selected ? (person ? 'choose_personnel_candidate' : 'choose_observed_option') : (person ? 'observe_personnel' : 'observe_option'), selected ?? {});
            const options = 'candidates' in frame ? frame.candidates : frame.ticket ? [{ label: frame.optionLabel, ticket: frame.ticket }] : [];
            const candidates = options.map(c => {
                const candidateId = randomUUID();
                grants.set(candidateId, c.ticket);
                return { candidateId, label: c.label, sessionId: c.ticket.sessionId, targetId: c.ticket.targetId, stateId: frame.stateId, observationId: frame.observationId, generation: frame.generation,
                    controlId: 'controlId' in c.ticket ? c.ticket.controlId : 'personnel-query', action: person ? (c.label === '清空查询' ? 'clear' : 'fill-approved') : 'select-option', authorization: 'fixed-synthetic-only', risk: 'bounded-local', remaining: frame.remaining };
            });
            return remember({ target, observationId: frame.observationId, stateId: frame.stateId, generation: frame.generation, remaining: frame.remaining, observation: 'results' in frame ? { query: frame.query, results: frame.results } : { selected: frame.selectedLabel, field: frame.fieldLabel, visible: frame.visible, required: frame.required, enabled: frame.enabled }, candidates, transitions: frame.transitions, formal: false, networkRequests: frame.networkRequests }, 'candidateId' in args ? args.candidateId : undefined);
        }
        finally {
            busy = false;
        }
    }
    return { call, close };
}
