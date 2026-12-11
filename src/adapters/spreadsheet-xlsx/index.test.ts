import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readXlsx } from './index.js';

const interpreter = process.env.TESTOPS_XLSX_PYTHON ?? (process.platform === 'win32'
  ? resolve(process.env.SystemRoot ?? 'C:\\Windows','py.exe')
  : ['/opt/homebrew/bin/python3','/usr/local/bin/python3','/usr/bin/python3'].find(existsSync));
const pythonArgs = interpreter && /[\\/]py\.exe$/i.test(interpreter) ? ['-3'] : [];
const available = interpreter && existsSync(interpreter) && spawnSync(interpreter,[...pythonArgs,'-I','-S','-B','-c','import sys; sys.exit(sys.version_info < (3,8))']).status === 0;
const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rp = 'http://schemas.openxmlformats.org/package/2006/relationships';
const rd = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const mainType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml';
const book = {
  '[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/xl/workbook.xml" ContentType="'+mainType+'"/></Types>',
  '_rels/.rels':'<Relationships xmlns="'+rp+'"><Relationship Id="rId1" Type="'+rd+'/officeDocument" Target="xl/workbook.xml"/></Relationships>',
  'xl/workbook.xml':'<workbook xmlns="'+ns+'" xmlns:r="'+rd+'"><sheets><sheet name="功能" sheetId="1" r:id="r1"/><sheet name="补充" sheetId="2" r:id="r2"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels':'<Relationships xmlns="'+rp+'"><Relationship Id="r1" Type="'+rd+'/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="r2" Type="'+rd+'/worksheet" Target="/xl/worksheets/sheet2.xml"/><Relationship Id="r3" Type="'+rd+'/sharedStrings" Target="sharedStrings.xml"/></Relationships>',
  'xl/sharedStrings.xml':'<sst xmlns="'+ns+'"><si><r><t>多行</t></r><r><t xml:space="preserve">\n预期&amp;结果</t></r></si></sst>',
  'xl/worksheets/sheet1.xml':'<worksheet xmlns="'+ns+'"><sheetData><row r="3"><c r="A3" t="s"><v>0</v></c><c r="C3" t="inlineStr"><is><t xml:space="preserve"> 选中后停止 </t></is></c></row></sheetData><mergeCells><mergeCell ref="A3:A4"/></mergeCells></worksheet>',
  'xl/worksheets/sheet2.xml':'<worksheet xmlns="'+ns+'"><sheetData><row r="2"><c r="B2"><v>50</v></c></row></sheetData></worksheet>',
};
// 只以库内固定程序生成真实 ZIP；不启动 Office、不下载依赖。
function pack(parts:Record<string,string>):Buffer {
  if (!interpreter) throw new Error('缺少用于构造合成夹具的 Python');
  const code='import io,sys,json,zipfile\nb=io.BytesIO()\nwith zipfile.ZipFile(b,"w",zipfile.ZIP_DEFLATED) as z:\n for k,v in json.load(sys.stdin).items(): z.writestr(k,v.encode("utf8"))\nsys.stdout.buffer.write(b.getvalue())';
  const res=spawnSync(interpreter,[...pythonArgs,'-I','-S','-B','-c',code],{input:JSON.stringify(parts)});
  if(res.status!==0) throw new Error('无法生成合成夹具');
  return res.stdout;
}
afterEach(()=> { vi.unstubAllEnvs(); });
describe('XLSX 可选本机解析器',()=>{
  it('拒绝不在预算内的输入',()=>{
    expect(()=>readXlsx(new Uint8Array())).toThrow('xlsx-size-rejected');
    expect(()=>readXlsx(new Uint8Array(4194305))).toThrow('xlsx-size-rejected');
  });
  it('解释器路径不可用时明确失败，不回退安装',()=>{
    vi.stubEnv('TESTOPS_XLSX_PYTHON','not-an-absolute-path');
    expect(()=>readXlsx(Uint8Array.of(1))).toThrow('xlsx-python-unavailable');
  });
});
describe.skipIf(!available)('真实合成 XLSX 工作簿读取',()=>{
  it('保留双表、原始行列、富文本换行、空位与合并元数据，不修改输入',()=>{
    const data=pack(book); const copy=Buffer.from(data);
    expect(readXlsx(data)).toEqual([
      {name:'功能',rows:[{row:3,values:['多行\n预期&结果','',' 选中后停止 ']}],merges:['A3:A4']},
      {name:'补充',rows:[{row:2,values:['','50']}],merges:[]},
    ]);
    expect(data).toEqual(copy);
  });
  it.each([
    ['拒绝公式，即使已有缓存值',{'xl/worksheets/sheet2.xml':book['xl/worksheets/sheet2.xml'].replace('<v>50</v>','<f>1+1</f><v>2</v>')}],
    ['拒绝外部关系',{'xl/worksheets/_rels/sheet1.xml.rels':'<Relationships xmlns="'+rp+'"><Relationship Id="r1" Type="'+rd+'/hyperlink" TargetMode="External" Target="https://example.invalid/"/></Relationships>'}],
    ['拒绝宏工作簿部件',{'xl/vbaProject.bin':'未执行内容'}],
    ['拒绝宏主类型',{'[Content_Types].xml':book['[Content_Types].xml'].replace(mainType,'application/vnd.ms-excel.sheet.macroEnabled.main+xml')}],
    ['拒绝 DTD',{'xl/sharedStrings.xml':'<!DOCTYPE sst>'+book['xl/sharedStrings.xml']}],
    ['拒绝路径歧义部件',{'../other.xml':'无业务内容'}],
    ['拒绝超限列',{'xl/worksheets/sheet2.xml':book['xl/worksheets/sheet2.xml'].replace('B2','ZZ2')}],
    ['拒绝缺失共享字符串',{'xl/worksheets/sheet1.xml':book['xl/worksheets/sheet1.xml'].replace('<v>0</v>','<v>9</v>')}],
    ['拒绝超限单部件',{'xl/worksheets/sheet2.xml':' '.repeat(2097153)}],
  ] as const)('%s',(_label,delta)=>{
    expect(()=>readXlsx(pack({...book,...delta}))).toThrow('xlsx-read-rejected');
  });
});
