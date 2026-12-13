import {expect,it} from 'vitest';
import {writeResultWorkbookSheets} from '../../core/table-results/xlsx.js';
import {readApiDataset} from './api-table-dataset.js';
it.skipIf(process.platform!=='darwin')('从真实 XLSX 和 CSV 原件独立解出同一组数据，来源摘要不同',()=>{
  const x=writeResultWorkbookSheets([{name:'Samples',rows:[['id','quantity'],['low','-1'],['min','0']]}]);
  const a=readApiDataset(x,'xlsx','Samples'), b=readApiDataset(Buffer.from('id,quantity\nlow,-1\nmin,0'),'csv');
  expect(a.rows).toEqual(b.rows);expect(a.sourceDigest).not.toBe(b.sourceDigest);
  expect(()=>readApiDataset(x,'xlsx','wrong')).toThrow();
});
