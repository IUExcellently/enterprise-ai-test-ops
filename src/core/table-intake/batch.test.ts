import { expect, it } from 'vitest';
import { prepareTableBatch } from './batch.js';
import { prepareTableCases, readCsv } from './index.js';

const src = Buffer.from('编号,标题,操作,预期\nA,甲,打开,显示\nB,乙,选择,选中');
const j = (v: unknown) => Buffer.from(JSON.stringify(v));
const at = '2026-12-11T00:00:00Z';
const sheets = ['甲','乙','忽略'].map(name => ({...readCsv(src),name}));
const map = (sheet:string, rows=[2,3]) => ({version:1,sourceId:'demo', sheet,headerRow:1,
  columns:{caseId:'编号',title:'标题',steps:'操作',expected:'预期'},
  scope:{description:'限定部分用例',stopCondition:'选中后停止',excludedActions:['对话'],rows:rows.map(row=>({row}))}});
const batch = (...mappings:unknown[])=>j({version:1,mappings});
it('按原表行保留用例、跨表同原编号不冲突，未映射与未选择分别登记',()=>{
  const a=map('甲'), b=map('乙',[3]);
  const result=prepareTableBatch(src,batch(a,b),sheets,at);
  expect(result.summary).toMatchObject({selectedSheets:2,unselectedSheets:['忽略'],includedRows:3,excludedRows:1,notesWithoutStep:3,executable:false,approved:false});
  const assets=result.entries.filter(e=>e.path.startsWith('assets/')).map(e=>e.path);
  expect(new Set(assets).size).toBe(3);
  expect(assets[0]).toBe(prepareTableCases(src,j(a),sheets,at).entries[0]?.path);
  const part=result.entries.find(e=>e.path==='sheets/sheet-2/import-manifest.json')!;
  expect(JSON.parse(Buffer.from(part.bytes).toString())).toMatchObject({source:{sheet:'乙'},scope:{excludedRows:[2]},cases:[{row:3,original:{caseId:'B'}}]});
});
it('整个批次拒绝重复、缺表、混合来源及重复源行，不返回部分结果',()=>{
  const a=map('甲');
  expect(()=>prepareTableBatch(src,batch(a,a),sheets,at)).toThrow('duplicate-sheet-mapping');
  expect(()=>prepareTableBatch(src,batch(a,map('丙')),sheets,at)).toThrow('sheet-not-found');
  expect(()=>prepareTableBatch(src,batch(a,{...map('乙'),sourceId:'other'}),sheets,at)).toThrow('mixed-source-id');
  expect(()=>prepareTableBatch(src,batch(a),[sheets[0]!,sheets[0]!],at)).toThrow('ambiguous-sheet');
  expect(()=>prepareTableBatch(src,batch(a),[{...sheets[0]!,rows:[...sheets[0]!.rows,sheets[0]!.rows[1]!]}],at)).toThrow('ambiguous-row');
});
