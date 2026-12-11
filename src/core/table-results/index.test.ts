import { describe, it, expect } from 'vitest';
import { csvCell, renderTableResults } from './index.js';

describe('Excel 结果导出边界',()=>{
  it('逐字段转义引号、换行、逗号和公式前缀',()=>{
    expect(csvCell('a,"b"\nc')).toBe('"a,""b""\nc"');
    for(const s of ['=1+1','-1','@test',' +1','\t=1','\u200B=1','＝1']) expect(csvCell(s)).toBe('"\''+s+'"');
    expect(csvCell(42)).toBe('"42"');
  });
  it('不接受外部报告作为原始清单或执行记录',()=>{
    expect(()=>renderTableResults({mode:'collection',entries:[],files:0,issues:[]},new TextEncoder().encode('<html>通过</html>'))).toThrow();
  });
});

import { writeResultWorkbook } from './xlsx.js';
import { execFileSync } from 'node:child_process';
it('无 Office 独立解析 ZIP、关系和单元格；特殊文本不能变为公式或链接',()=>{
  const values=['=1+1','\t@测试','a\r\nb','<f>1</f>','https://example.invalid','中文😀',42];
  const data=writeResultWorkbook([values]);
  const check=`
from io import BytesIO
from zipfile import ZipFile
from xml.etree import ElementTree as E
import json, sys
with ZipFile(BytesIO(sys.stdin.buffer.read())) as z:
 assert z.testzip() is None
 assert sorted(z.namelist())==sorted(['[Content_Types].xml','_rels/.rels','xl/workbook.xml','xl/_rels/workbook.xml.rels','xl/worksheets/sheet1.xml'])
 roots={n:E.fromstring(z.read(n)) for n in z.namelist()}
 for path,target in [('_rels/.rels','xl/workbook.xml'),('xl/_rels/workbook.xml.rels','worksheets/sheet1.xml')]:
  r=list(roots[path]);assert len(r)==1 and r[0].get('Target')==target and 'TargetMode' not in r[0].attrib
 sheet=roots['xl/worksheets/sheet1.xml']; cells=sheet.findall('.//{*}c')
 assert not sheet.findall('.//{*}f') and not sheet.findall('.//{*}hyperlink')
 assert all(c.get('t')=='inlineStr' for c in cells)
 print(json.dumps([c.find('./{*}is/{*}t').text for c in cells]))
`;
  expect(JSON.parse(execFileSync('python3',['-I','-S','-B','-c',check],{input:data,encoding:'utf8'}))).toEqual(values.map(String));
  expect(writeResultWorkbook([values])).toEqual(data);
});
it('拒绝不能无损导出的数据与越界结果，不截断',()=>{
  for(const value of ['abc\0','\uD800','x'.repeat(32768),'_x0041_'])expect(()=>writeResultWorkbook([[value]])).toThrow();
  expect(()=>writeResultWorkbook([Array(201).fill('')])).toThrow();
});
