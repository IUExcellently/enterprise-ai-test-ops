import { expect,it } from 'vitest';
import { readCsv } from './index.js';
const b = (s:string) => Buffer.from(s);
it('精确保留多行及引号，行号是记录开始的物理行',()=>{
  expect(readCsv(b('\ufeff编号,预期\r\nA,"甲\r\n乙""丙"\r\nB,丁\r\n')).rows).toEqual([
    {row:1,values:['编号','预期']},{row:2,values:['A','甲\r\n乙"丙']},{row:4,values:['B','丁']},
  ]);
});
it.each(['a,"未结束','a,未引用"末尾','a,"后多字符"x','a,\0x'])('拒绝畸形 CSV：%s',text=>{
  expect(()=>readCsv(b(text))).toThrow('invalid-csv');
});
it('公式样式的 CSV 字段只作为纯文字',()=>{
  expect(readCsv(b('编号,文本\n1,=1+1')).rows[1]?.values[1]).toBe('=1+1');
});
