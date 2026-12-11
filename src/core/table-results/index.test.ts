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
