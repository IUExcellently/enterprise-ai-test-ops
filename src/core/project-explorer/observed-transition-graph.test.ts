import { describe, expect, it } from 'vitest';
import { buildObservedTransitionGraph } from './observed-transition-graph.js';

function graph(rows:string[][]) {
  return buildObservedTransitionGraph(Buffer.from(JSON.stringify({version:1, kind:'synthetic-surface-sequence',
    samples:rows.map(([surface, phase, trigger]) => ({surface, phase, trigger}))})));
}
describe('已观测合成状态图', () => {
  it('保留返回、重复边和自环，不补出未观测的边', () => {
    const rows = [['page','ready','initial'],['dialog','ready','open'],['page','ready','close'],
      ['dialog','ready','open'],['dialog','ready','observe']];
    const result = graph(rows);
    expect(result).toEqual(graph(rows));
    expect(result.nodes).toEqual([{id:'page:ready',visits:2,firstAt:0,lastAt:2},
      {id:'dialog:ready',visits:3,firstAt:1,lastAt:4}]);
    expect(result.edges).toEqual([{from:'page:ready',to:'dialog:ready',trigger:'open',occurrences:2},
      {from:'dialog:ready',to:'page:ready',trigger:'close',occurrences:1},
      {from:'dialog:ready',to:'dialog:ready',trigger:'observe',occurrences:1}]);
  });
  it('未决状态不转为通过或可执行计划', () => {
    expect(graph([['page','loading','initial']])).toMatchObject({edges:[],unresolved:[{at:0,reason:'unresolved-state'}],
      passed:0,executed:0,readyForFormalExecution:false});
  });
  it('拒绝未知输入及越界序列', () => {
    expect(() => graph([['url','ready','initial']])).toThrow();
    expect(() => graph(Array.from({length:129}, () => ['page','ready','initial']))).toThrow();
  });
});
