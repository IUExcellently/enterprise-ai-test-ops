import { exploreMemoryBrowser } from '../../adapters/playwright/functional-browser.js';
const fixture = { targetId: 'public-reading-lab', entryUrl: 'https://reading-lab.test/', nativeDisclosure: true,
    labels: [],
    resources: [
        { path: '/', kind: 'document', body: '<!doctype html><meta charset="utf-8"><nav><a href="/catalog" data-testops-public-label="目录">目录</a></nav>' },
        { path: '/catalog', kind: 'document', body: '<!doctype html><meta charset="utf-8"><main><h1 data-testops-public-label="浏览示例">浏览示例</h1><details><summary data-testops-public-label="阅读示例">阅读示例</summary><ul><li><a href="/sample" data-testops-public-label="样例详情">样例详情</a></li></ul></details></main>' },
        { path: '/sample', kind: 'document', body: '<!doctype html><meta charset="utf-8"><main><form><label>主题<select><option>演示</option></select></label><button>演示提交</button></form></main>' },
    ] };
export const labToolNames = ['observe_structure', 'inspect_control', 'propose_navigation', 'propose_disclosure'];
function fail(code) { throw Error(code); }
function fields(value, names) {
    if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).sort().join(',') !== names)
        return fail('lab-invalid-arguments');
    return value;
}
export function createExplorerLabSession() {
    let active = false, working = false, view = null;
    let end = null;
    let wake = null, resolveDecision = null;
    const shutdown = new AbortController();
    const pulse = () => { const notify = wake; wake = null; notify?.(); };
    const wait = () => new Promise(resolve => { wake = resolve; });
    const close = () => { shutdown.abort(); end = 'closed'; view = null; resolveDecision?.(null); resolveDecision = null; pulse(); };
    const start = () => {
        if (active)
            return;
        active = true;
        void exploreMemoryBrowser(fixture, { maxActions: 4, maxRequests: 6, timeoutMs: 30000, width: 1280, height: 900 }, (_operation, id) => !shutdown.signal.aborted && id === fixture.targetId, observation => new Promise(resolve => {
            if (shutdown.signal.aborted) {
                resolve(null);
                return;
            }
            resolveDecision = resolve;
            view = observation;
            pulse();
        }), shutdown.signal).then(result => { end = result.stop; }, () => { end = 'unavailable'; }).finally(() => {
            view = null;
            resolveDecision = null;
            pulse();
        });
    };
    const current = () => view ? { ...view, mode: 'synthetic-lab', formal: false, executedTest: false } :
        { mode: 'synthetic-lab', stop: end ?? 'unavailable', formal: false, executedTest: false };
    async function call(name, value) {
        if (shutdown.signal.aborted)
            return fail('lab-closed');
        if (working)
            return fail('lab-busy');
        working = true;
        try {
            if (name === 'observe_structure') {
                fields(value, '');
                start();
                if (!view && !end)
                    await wait();
                return current();
            }
            if (name === 'inspect_control' || name === 'propose_navigation' || name === 'propose_disclosure') {
                const args = fields(value, name === 'propose_disclosure' ? 'action,controlId,observationId,sessionId,stateId,targetId' :
                    'controlId,observationId,sessionId,stateId,targetId');
                const currentView = view;
                if (!currentView)
                    return fail('lab-observe-required');
                const f = currentView.frame;
                if (args.sessionId !== f.sessionId || args.observationId !== f.observationId || args.stateId !== f.stateId || args.targetId !== f.targetId)
                    return fail('lab-stale-observation');
                const action = name === 'inspect_control' ? 'inspect' : name === 'propose_navigation' ? 'navigate' : args.action;
                if (name === 'propose_disclosure' && action !== 'expand-disclosure' && action !== 'collapse-disclosure')
                    return fail('lab-operation-not-permitted');
                if (!f.candidates.some(c => c.controlId === args.controlId && c.action === action))
                    return fail('lab-operation-not-permitted');
                if (action === 'inspect')
                    return { control: currentView.structure.controls.find(c => c.id === args.controlId),
                        mode: 'synthetic-lab', formal: false, executedTest: false };
                const advance = resolveDecision;
                if (!advance)
                    return fail('lab-closed');
                const next = wait();
                view = null;
                resolveDecision = null;
                advance({ ...args, action });
                await next;
                return current();
            }
            return fail('lab-tool-not-permitted');
        }
        finally {
            working = false;
        }
    }
    return { call, close };
}
