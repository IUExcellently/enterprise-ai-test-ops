import { contentDigest,createAssetId,type ExecutionRecord,type TestCase,type TestRun,type QualityGatePolicy } from '../src/core/assets/index.js';
import { runAssessment } from '../src/interfaces/cli/assessment.js';
import { readXlsx } from '../src/adapters/spreadsheet-xlsx/index.js';
import { mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,realpathSync } from 'node:fs';
import { join,dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { prepareTableCases,readCsv } from '../src/core/table-intake/index.js';
import { digestTableBytes,parseIntakeManifest,TABLE_ASSERTION,TABLE_CONFIG,TABLE_REVIEW } from '../src/core/table-intake/review.js';
import { expect,it } from 'vitest';

// 临时目录下的结构替身，不启动浏览器或复制任何历史运行。
it('同一合成运行的 HTML、CSV 和独立读回的 XLSX 区分执行、断言、证据及门禁',()=>{
  const at='2026-12-11T00:00:00Z', actor={type:'program' as const,id:'fixture'};
  const source=Buffer.from('编号,标题,步骤,预期\n@合成,目录,"打开\n选中\n发送","可见\n正确名称\n已发送"\n');
  const m=Buffer.from(JSON.stringify({version:1,sourceId:'contract',sheet:'CSV',headerRow:1,
    columns:{caseId:'编号',title:'标题',steps:'步骤',expected:'预期'},scope:{description:'审核样例',stopCondition:'确认名称',
      excludedActions:['发送'],rows:[{row:2,throughStep:2,expectedByStep:[{step:1,line:1},{step:2,line:2}]}]}}));
  const intake=prepareTableCases(source,m,[readCsv(source)],at);
  const intakeBytes=intake.entries.at(-1)!.bytes;
  const parsed=parseIntakeManifest(intakeBytes);
  const script={path:'selection.spec.mjs',digest:digestTableBytes(Buffer.from('fixture-script')),size:14};
  const config={path:'playwright.config.mjs',digest:digestTableBytes(Buffer.from('fixture-config')),size:14};
  const approve={status:'approved' as const,approval:{by:{type:'human' as const,id:'negative-contract-fixture'},at,scope:'single' as const}};
  const origin={method:'manual' as const,createdBy:actor,createdAt:at};
  const draft=JSON.parse(Buffer.from(intake.entries[0]!.bytes).toString('utf8')) as TestCase;
  const c:TestCase={...draft,automation:{status:'automated',entry:script.path},review:approve,links:[
    {system:TABLE_REVIEW,key:parsed.digest+'/'+script.digest.slice(7)},{system:TABLE_CONFIG,key:config.digest},
    ...['table-step-1-line-1','table-step-2-line-2'].map(key=>({system:TABLE_ASSERTION,key})),
  ]};
  const gate:QualityGatePolicy={schemaVersion:1,kind:'QualityGatePolicy',id:'gate-fixture',version:1,title:'内存契约',
    rules:[{id:'no-failure',type:'status-limit',level:'blocking',params:{status:'Failed',max:0}}],origin,review:approve};
  const ref=(d:TestCase|QualityGatePolicy)=>({id:d.id,version:d.version,digest:contentDigest({...d})});
  const run:TestRun={schemaVersion:1,kind:'TestRun',id:createAssetId('TestRun'),purpose:'formal',title:'内存契约',state:'completed',
    createdAt:at,startedAt:at,finishedAt:at,recordedBy:actor,trigger:{type:'manual',by:actor},
    environment:{id:'local'},configurations:[{id:'desktop',browser:{name:'chromium'},viewport:{width:1440,height:900}},{id:'mobile',browser:{name:'chromium'},viewport:{width:390,height:844}}],
    plan:[{testCase:ref(c),configurations:['desktop','mobile']}], baseline:{qualityGatePolicy:ref(gate)},
    execution:{engine:{name:'playwright',version:'1.65.2'},scripts:[script,config]}};
  const exe=(setup:string,covered:string[]):ExecutionRecord=>({schemaVersion:1,kind:'ExecutionRecord',id:createAssetId('ExecutionRecord'),
    run:{id:run.id},testCase:ref(c),configuration:setup,status:'Passed',executedBy:actor,recordedAt:at,startedAt:at,finishedAt:at,
    attempts:[{number:1,startedAt:at,finishedAt:at,status:'Passed',steps:[{title:'合成断言',id:'s1',status:'Passed',assertions:covered.map((description,i)=>({
      id:'a'+(i+1),description,expected:'合成预期',actual:'合成观测',passed:true}))}]}]});
  const all={[run.id+'.json']:run,'snapshot/case.json':c,'snapshot/gate.json':gate,
    'executions/desktop.json':exe('desktop',['table-step-1-line-1','table-step-2-line-2']),
    'executions/mobile.json':exe('mobile',['table-step-1-line-1'])};

  const root=mkdtempSync(join(realpathSync(tmpdir()),'testops-report-parity-'));
  try{
    const dir=join(root,'records'),manifest=join(root,'intake.json'),out=join(root,'results.xlsx');
    for(const [key,value] of Object.entries(all)){
      const path=join(dir,key);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,JSON.stringify(value));
    }
    writeFileSync(manifest,intakeBytes);
    const report=(format:string,args:string[])=>{
      let stdout='',stderr='';
      const code=runAssessment('report',[dir,'--format',format,...args],{
        stdout:s=>{stdout+=s;},stderr:s=>{stderr+=s;},
      });
      expect(code,stderr).toBe(0);
      return stdout;
    };
    const html=report('html',[]);
    const csv=readCsv(Buffer.from(report('csv',['--table-manifest',manifest])));
    report('xlsx',['--table-manifest',manifest,'--out',out]);
    // 读取器使用独立的 Python ZIP/XML 解析路径，不依赖写入器的行缓存。
    const xlsx=readXlsx(readFileSync(out))[0]!;
    expect(html).toContain('<h1>'+run.id+'</h1>');
    expect(html).toContain('质量门禁：blocked；人工验收：未评定');
    expect(html).toContain('run:table-evidence [blocking] fail');
    for(const sheet of [csv,xlsx]){
      const [header,...records]=sheet.rows;
      expect(records).toHaveLength(2);
      const lookup=(r:typeof records[number],key:string)=>{
        const col=header!.values.indexOf(key);expect(col,key).toBeGreaterThanOrEqual(0);return r.values[col];
      };
      for(const [id,viewport,conclusion,missing] of [
        ['desktop','1440×900','范围内通过','0'],['mobile','390×844','不可判定','1'],
      ] as const){
        const row=records.filter(r=>lookup(r,'配置')===id);
        expect(row).toHaveLength(1);
        const actual=(k:string)=>lookup(row[0]!,k);
        expect([actual('Run ID'),actual('视口'),actual('记录状态'),actual('末次范围断言结论'),
          actual('缺失'),actual('证据ID'),actual('全运行表格证据门禁'),actual('门禁')])
          .toEqual([run.id,viewport,'Passed',conclusion,missing,'','fail','blocked']);
        expect(html).toContain(' / '+id+'：'+c.title+' — Passed（尝试 1:Passed；证据 ）');
      }
    }
  }finally{rmSync(root,{recursive:true,force:true});}
});
