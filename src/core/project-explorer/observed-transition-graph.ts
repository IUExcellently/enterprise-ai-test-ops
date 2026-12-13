import { buildSemanticSnapshotDraft } from './semantic-snapshot-draft.js';
import { parseAssetBytes } from '../assets/parse.js';

/** 仅描述相邻观测。相同的界面类别和阶段不代表同一业务实体，也不证明操作导致状态变化。 */
export function buildObservedTransitionGraph(bytes: Uint8Array) {
  const draft = buildSemanticSnapshotDraft(bytes);
  const parsed = parseAssetBytes(bytes, 'semantic-snapshot.json', 'json');
  if (!parsed.ok) throw Error('invalid-observation-graph');
  const { samples } = parsed.value as { samples: {surface:string; phase:string; trigger:string}[] };
  const nodes = new Map<string, {id:string; visits:number; firstAt:number; lastAt:number}>();
  const edges = new Map<string, {from:string; to:string; trigger:string; occurrences:number}>();
  let prev: string | undefined;
  for (const [index, sample] of samples.entries()) {
    const id = sample.surface + ':' + sample.phase;
    const node = nodes.get(id) ?? {id, visits:0, firstAt:index, lastAt:index};
    node.visits++;
    node.lastAt = index;
    nodes.set(id, node);
    if (prev !== undefined) {
      const key = [prev, sample.trigger, id].join('/');
      const edge = edges.get(key) ?? {from:prev, to:id, trigger:sample.trigger, occurrences:0};
      edge.occurrences++;
      edges.set(key, edge);
    }
    prev = id;
  }
  return { version:1 as const, kind:'observed-surface-transition-graph' as const,
    sourceSha256:draft.sourceSha256, sourceTrust:draft.sourceTrust,
    nodes:[...nodes.values()], edges:[...edges.values()], unresolved:draft.manual,
    readyForFormalExecution:false as const, executed:0 as const, passed:0 as const };
}
