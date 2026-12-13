import {expect,it} from 'vitest';
import {readCsv} from '../table-intake/index.js';
import {prepareApiDataset} from './api-table-dataset.js';
it('原始合成表格的合法数字保留行号，重复行和公式不能成为测试输入',()=>{
  const read=(s:string)=>{const b=Buffer.from(s);return prepareApiDataset(b,readCsv(b),'csv');};
  expect(read('id,quantity\nzero,0\nedge,-1')).toMatchObject({executionAuthorized:false,rows:[{sourceRow:2,quantity:0},{sourceRow:3,quantity:-1}]});
  expect(()=>read('id,quantity\nx,1\nx,2')).toThrow();
  expect(()=>read('id,quantity\nx,=3')).toThrow();
});
