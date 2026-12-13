import { runSyntheticLoopbackObservation } from '../../adapters/playwright/synthetic-loopback-observation.js';
import { saveExplorerArtifact } from '../../adapters/project-explorer/storage.js';
import { buildBlackboxGraph } from '../../core/project-blackbox-graph/index.js';
/** 与公开工程入口共用真实观察、状态图和存储链路。 */
export async function observeAndSaveSyntheticLoopback(project, save, signal) {
    const sample = await runSyntheticLoopbackObservation(signal);
    const { innerWidth, innerHeight } = sample.viewport;
    const graph = buildBlackboxGraph({ version: 1, targetId: 'synthetic-loopback-dispatch', maxStates: 2, maxSteps: 1,
        observations: sample.observations.map(x => ({ routeId: 'dispatch', roleId: 'synthetic-guest',
            viewportId: 'desktop-' + innerWidth + 'x' + innerHeight, regions: ['form'],
            controls: x.isVisible ? ['dispatch-method', 'delivery-place'] : ['dispatch-method'],
            facets: [x.isVisible ? 'field-visible' : 'field-hidden', x.required ? 'field-required' : 'field-optional'] })),
        actions: ['choose-option-dispatch-method'] });
    const origin = { observationTrust: 'synthetic-engineering-only', formal: false, source: sample.source,
        browserVersion: sample.browserVersion, viewport: sample.viewport, documentDigest: sample.documentDigest,
        sessionId: sample.sessionId, observations: sample.observations, transitions: sample.transitions };
    const artifactId = save ? saveExplorerArtifact(project, 'state-graph', { ...graph, ...origin }) : undefined;
    return { sample, graph, artifactId };
}
