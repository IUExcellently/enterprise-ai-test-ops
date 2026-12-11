import { contentDigest,createAssetId,type ExecutionRecord,type TestCase,type TestRun,type QualityGatePolicy } from '../src/core/assets/index.js';
import { runAssessment } from '../src/interfaces/cli/assessment.js';
import { readXlsx } from '../src/adapters/spreadsheet-xlsx/index.js';
import { mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,readdirSync,realpathSync,symlinkSync,unlinkSync } from 'node:fs';
import { join,dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { prepareTableCases,readCsv } from '../src/core/table-intake/index.js';
import { digestTableBytes,parseIntakeManifest,TABLE_ASSERTION,TABLE_CONFIG,TABLE_REVIEW } from '../src/core/table-intake/review.js';
import { expect,it } from 'vitest';

// 临时目录下的结构替身，不启动浏览器或复制任何历史运行。
it('CLI 仅创建新的派生 XLSX，独立读回每个视口的断言、证据和门禁',()=>{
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

  const root=mkdtempSync(join(realpathSync(tmpdir()),'testops-xlsx-contract-'));
  try{
    const dir=join(root,'records'),manifest=join(root,'intake.json'),out=join(root,'results.xlsx');
    for(const [key,value] of Object.entries(all)){
      const path=join(dir,key);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,JSON.stringify(value));
    }
    writeFileSync(manifest,intakeBytes);
    const invoke=(dest:string)=>runAssessment('report',[dir,'--table-manifest',manifest,'--format','xlsx','--out',dest],{stdout:()=>{},stderr:()=>{}});
    expect(invoke(out)).toBe(0);
    const data=readFileSync(out),book=readXlsx(data);
    expect(book.length).toBe(1);
    const [header,...rows]=book[0]!.rows;
    expect(rows.length).toBe(2);
    const cell=(r:(typeof rows)[number],key:string)=>r.values[header!.values.indexOf(key)];
    expect(rows.map(r=>cell(r,'记录状态'))).toEqual(['Passed','Passed']);
    expect(rows.map(r=>cell(r,'末次范围断言结论')).sort()).toEqual(['不可判定','范围内通过'].sort());
    expect(rows.every(r=>cell(r,'全运行表格证据门禁')==='fail'&&cell(r,'门禁')!=='passed')).toBe(true);
    expect(rows.every(r=>cell(r,'原用例编号')==='@合成'&&cell(r,'Run ID')===run.id)).toBe(true);
    expect(invoke(out)).not.toBe(0);expect(readFileSync(out)).toEqual(data);
    expect(invoke(join(dir,'new.xlsx'))).not.toBe(0);
    if(process.platform!=='win32'){
      const alias=join(root,'alias');symlinkSync(dir,alias);
      expect(invoke(join(alias,'via-link.xlsx'))).not.toBe(0);unlinkSync(alias);
    }
    writeFileSync(manifest,Buffer.concat([intakeBytes,Buffer.from(' ')]));
    expect(invoke(join(root,'tampered.xlsx'))).not.toBe(0);
    expect(readdirSync(root).sort()).toEqual(['intake.json','records','results.xlsx']);
    for(const [key,value] of Object.entries(all))expect(readFileSync(join(dir,key),'utf8')).toBe(JSON.stringify(value));
  }finally{rmSync(root,{recursive:true,force:true});}
});
