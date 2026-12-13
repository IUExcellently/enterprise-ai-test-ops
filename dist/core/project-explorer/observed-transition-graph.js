import { buildSemanticSnapshotDraft } from './semantic-snapshot-draft.js';
import { parseAssetBytes } from '../assets/parse.js';
/** 仅描述相邻观测。相同的界面类别和阶段不代表同一业务实体，也不证明操作导致状态变化。 */
export function buildObservedTransitionGraph(bytes) {
    const draft = buildSemanticSnapshotDraft(bytes);
    const parsed = parseAssetBytes(bytes, 'semantic-snapshot.json', 'json');
    if (!parsed.ok)
        throw Error('invalid-observation-graph');
    const { samples } = parsed.value;
    const nodes = new Map();
    const edges = new Map();
    let prev;
    for (const [index, sample] of samples.entries()) {
        const id = sample.surface + ':' + sample.phase;
        const node = nodes.get(id) ?? { id, visits: 0, firstAt: index, lastAt: index };
        node.visits++;
        node.lastAt = index;
        nodes.set(id, node);
        if (prev !== undefined) {
            const key = [prev, sample.trigger, id].join('/');
            const edge = edges.get(key) ?? { from: prev, to: id, trigger: sample.trigger, occurrences: 0 };
            edge.occurrences++;
            edges.set(key, edge);
        }
        prev = id;
    }
    return { version: 1, kind: 'observed-surface-transition-graph',
        sourceSha256: draft.sourceSha256, sourceTrust: draft.sourceTrust,
        nodes: [...nodes.values()], edges: [...edges.values()], unresolved: draft.manual,
        readyForFormalExecution: false, executed: 0, passed: 0 };
}
