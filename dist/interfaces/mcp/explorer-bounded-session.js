import { courseTarget, oldTarget } from '../../adapters/playwright/reviewed-dispatch-assets.js';
import { createUnifiedSession } from './unified-explorer-session.js';
import { runBoundedOptionSession } from '../../adapters/playwright/synthetic-bounded-option.js';
const fields = ['sessionId', 'targetId', 'stateId', 'observationId', 'controlId', 'optionId', 'generation'];
export const boundedTools = [
    { name: 'observe_option', description: '读取固定离线表单当前快照及可选项。', inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
    { name: 'choose_observed_option', description: '按最新票据选择原生选项；会话累计至多三步。', inputSchema: { type: 'object', required: fields, properties: { ...Object.fromEntries(fields.slice(0, -1).map(k => [k, { type: 'string', maxLength: 96 }])), generation: { type: 'integer', minimum: 0, maximum: 2 } }, additionalProperties: false } },
];
export function createBoundedSession(target = 'delivery') {
    return createUnifiedSession({ observe: 'observe_option', choose: 'choose_observed_option', fields, tickets: f => f.ticket ? [f.ticket] : [], run: (signal, step) => runBoundedOptionSession(signal, async (f, s) => { await step(f, s); }, target === 'course' ? courseTarget : oldTarget) });
}
