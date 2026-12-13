import { buildBlackboxGraph } from '../../core/project-blackbox-graph/index.js';
import { createUnifiedSession } from './unified-explorer-session.js';
import { runPersonnelSession } from '../../adapters/playwright/synthetic-personnel-session.js';
const fields = ['sessionId', 'targetId', 'stateId', 'observationId', 'candidateId', 'generation'];
export const personnelTools = [
    { name: 'observe_personnel', description: '读取固定离线人员目录和当前候选动作。', inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
    { name: 'choose_personnel_candidate', description: '按最新票据应用当前候选查询；会话累计至多四步。', inputSchema: { type: 'object', required: fields, properties: { ...Object.fromEntries(fields.slice(0, -1).map(k => [k, { type: 'string', maxLength: 96 }])), generation: { type: 'integer', minimum: 0, maximum: 3 } }, additionalProperties: false } },
];
export function createPersonnelSession() {
    return createUnifiedSession({ observe: 'observe_personnel', choose: 'choose_personnel_candidate', fields, tickets: f => f.candidates.map(c => c.ticket), run: (signal, step) => runPersonnelSession(signal, async (f, s) => (await step(f, s))?.candidateId) });
}
// 从同一活会话依次取得三次业务转换；不推断业务预期，也不签发运行许可。
export async function observePersonnelJourney() {
    const session = createPersonnelSession();
    try {
        const initial = await session.call('observe_personnel', {});
        const frames = [initial];
        let current = initial;
        for (const label of ['合成甲', '无匹配', '清空查询']) {
            const candidates = current.candidates.filter(c => c.label === label);
            if (candidates.length !== 1)
                throw Error('lab-candidate-missing');
            current = await session.call('choose_personnel_candidate', candidates[0].ticket);
            frames.push(current);
        }
        return frames;
    }
    finally {
        session.close();
    }
}
// 仅把本次固定业务词表中的实际观察归一化，不把当前结果当作预期。
export async function observePersonnelGraph() {
    const frames = await observePersonnelJourney();
    const observations = frames.map(f => {
        const query = f.query === '' ? 'query-empty' : f.query === '合成甲' ? 'query-match' : f.query === '无匹配' ? 'query-no-match' : undefined;
        const count = ['count-zero', 'count-one', 'count-two', 'count-three'][f.results.length];
        if (!query || !count || f.viewport.width !== 1280 || f.viewport.height !== 720 || f.viewport.dpr !== 1)
            throw Error('lab-observation-boundary');
        return { routeId: 'personnel-directory', roleId: 'synthetic-guest', viewportId: 'desktop-1280x720', controls: ['personnel-query', 'personnel-results'], regions: ['directory'], facets: [query, count] };
    });
    const actions = frames.slice(1).map((f, i) => {
        const prior = frames[i], edge = f.transitions.at(-1);
        const choice = prior.candidates.find(c => c.ticket.candidateId === edge?.candidateId);
        if (!edge || edge.from !== prior.observationId || edge.to !== f.observationId || prior.sessionId !== f.sessionId || !choice || choice.label !== (f.query || '清空查询'))
            throw Error('lab-transition-missing');
        return f.query === '' ? 'clear-personnel-query' : 'fill-approved-personnel-query';
    });
    const graph = buildBlackboxGraph({ version: 1, targetId: frames[0].targetId, maxStates: 5, maxSteps: 4, observations, actions });
    return { frames, graph };
}
