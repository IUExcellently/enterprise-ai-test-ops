import { runPersonnelSession } from '../../adapters/playwright/synthetic-personnel-session.js';
const fields = ['sessionId', 'targetId', 'stateId', 'observationId', 'candidateId', 'generation'];
export const personnelTools = [
    { name: 'observe_personnel', description: '读取固定离线人员目录和当前候选动作。', inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
    { name: 'choose_personnel_candidate', description: '按最新票据应用当前候选查询；会话累计至多四步。', inputSchema: { type: 'object', required: fields, properties: { ...Object.fromEntries(fields.slice(0, -1).map(k => [k, { type: 'string', maxLength: 96 }])), generation: { type: 'integer', minimum: 0, maximum: 3 } }, additionalProperties: false } },
];
function deferred() { let resolve; const promise = new Promise(ok => { resolve = ok; }); return { promise, resolve }; }
export function createPersonnelSession() {
    const abort = new AbortController();
    let changed = deferred(), frame, release, started = false, failed = false;
    const close = () => { abort.abort(); changed.resolve(); };
    const call = async (name, args) => {
        if (abort.signal.aborted || failed)
            throw Error('lab-closed');
        if (!args || typeof args !== 'object' || Array.isArray(args))
            throw Error('lab-invalid-arguments');
        if (name === 'observe_personnel') {
            if (Object.keys(args).length)
                throw Error('lab-invalid-arguments');
            if (!started) {
                started = true;
                void runPersonnelSession(abort.signal, async (next, signal) => {
                    signal.throwIfAborted();
                    frame = next;
                    if (!next.remaining) {
                        changed.resolve();
                        return;
                    }
                    return await new Promise((ok, no) => {
                        const stop = () => { release = undefined; no(Error('lab-closed')); };
                        signal.addEventListener('abort', stop, { once: true });
                        release = id => { signal.removeEventListener('abort', stop); ok(id); };
                        changed.resolve();
                    });
                }).catch(() => { failed = true; frame = undefined; changed.resolve(); });
            }
        }
        else if (name === 'choose_personnel_candidate') {
            if (Object.keys(args).length !== fields.length || !fields.every(k => Object.hasOwn(args, k)))
                throw Error('lab-invalid-arguments');
            if (frame?.remaining === 0)
                throw Error('lab-budget-exhausted');
            const ticket = frame?.candidates.find(c => c.ticket.candidateId === args.candidateId)?.ticket;
            if (!release || !ticket || !fields.every(k => args[k] === ticket[k]))
                throw Error('lab-stale-observation');
            const apply = release;
            release = undefined;
            frame = undefined;
            changed = deferred();
            apply(ticket.candidateId);
        }
        else
            throw Error('lab-tool-not-permitted');
        await changed.promise;
        if (abort.signal.aborted || failed || !frame)
            throw Error('lab-session-unavailable');
        return frame;
    };
    return { call, close };
}
