import { describe,it,expect } from 'vitest';
import { prepareExplorerCases } from './index.js';

const now='2026-12-11T00:00:00.000Z';
const hash='sha256:'+'b'.repeat(64);
const base=()=>({version:1,sourceId:'DOC-1',sources:[{id:'sheet',kind:'excel',locator:'inputs.xlsx#用例!B2',digest:hash},{id:'page',kind:'observation',locator:'market-list',digest:hash}],
 features:[{id:'market',module:'市场',title:'选择专家',sourceIds:['sheet','page']}],
 claims:[{id:'selection',featureId:'market',subject:'选中反馈',sourceId:'sheet',statement:'显示已选择'}],
 cases:[{id:'choose',featureId:'market',title:'选择指定专家',testType:'ui',category:'functional',priority:'high',steps:[{id:'select',action:'点选专家',claimId:'selection'}]}]});
function prepare(input:unknown){return prepareExplorerCases(Buffer.from(JSON.stringify(input)),now);}
describe('宿主业务地图及用例草案',()=>{
 it('生成稳定摘要、可读来源及原生待审资产，但不提升为验收',()=>{const result=prepare(base());expect(result.digest).toBe(prepare(base()).digest);expect(result.summary).toMatchObject({mappedClaims:1,approved:0,verified:0,executed:0});expect(result.packet.claims[0]?.basis).toBe('documented-expectation');expect(result.entries).toHaveLength(3);const tc:unknown=JSON.parse(Buffer.from(result.entries.find(e=>e.path==='test-cases/tc-choose.json')!.bytes).toString());expect(tc).toMatchObject({priority:'high',review:{status:'draft'},automation:{status:'planned'}});});
 it('保留相同主题的来源分歧，不以观测覆盖 Excel',()=>{const input=base();input.claims.push({...input.claims[0]!,id:'observed',statement:'显示未选择',sourceId:'page'});const result=prepare(input);expect(result.packet.conflicts[0]?.claimIds).toEqual(['selection','observed']);expect(result.packet.claims.map(c=>c.statement)).toEqual(['显示已选择','显示未选择']);expect(result.summary).toMatchObject({needsConfirmation:2,unmappedClaims:1});expect(result.outline.cases[0]?.automation).toBe('none');});
 it.each(['source','observation','inference','unknown'])('仅有 %s 的期望须人工确认',kind=>{const input=base();input.sources[0]!.kind=kind;expect(prepare(input).packet.claims[0]?.requiresConfirmation).toBe(true);});
 it('上下文标识与证据意向不构成授权，副作用缺省为未知',()=>{const input=base();const c=input.cases[0]!;const ctx={roleIds:['operator'],preconditions:['已选合成租户'],syntheticDataKeys:['mock-user'],environmentIds:['local'],viewportIds:['mobile'],expectedEvidenceKinds:['failure-screenshot'],hasSideEffects:true,confirmationNotes:['仅登记意向']};expect(prepare({...input,cases:[{...c,...ctx}]}).packet.cases[0]).toMatchObject(ctx);expect(prepare(input).packet.cases[0]?.hasSideEffects).toBeNull();expect(()=>prepare({...input,cases:[{...c,roleIds:['https://example.org']}]})).toThrow();});
 it('空地图不虚构资产及覆盖',()=>{const result=prepare({...base(),sources:[],features:[],claims:[],cases:[]});expect(result.entries).toEqual([]);expect(result.summary.verified).toBe(0);});
 it('拒绝假审批、错引、重复步骤、越界来源和非逻辑路径',()=>{expect(()=>prepare({...base(),approved:true})).toThrow();const i=base();i.cases[0]!.steps[0]!.claimId='ghost';expect(()=>prepare(i)).toThrow();const j=base();j.cases[0]!.steps.push(j.cases[0]!.steps[0]!);expect(()=>prepare(j)).toThrow();const k=base();k.features[0]!.sourceIds=['page'];expect(()=>prepare(k)).toThrow();const l=base();l.sources[0]!.locator='../secret';expect(()=>prepare(l)).toThrow();});
 it('拒绝重复键、额度超限和潜在凭证',()=>{expect(()=>prepareExplorerCases(Buffer.from('{"version":1,"version":1}'),now)).toThrow();expect(()=>prepareExplorerCases(Buffer.alloc(131073),now)).toThrow();const d=base();d.cases[0]!.steps[0]!.action='token=should-not-be-here';expect(()=>prepare(d)).toThrow();});
});
