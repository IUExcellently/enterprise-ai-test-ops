import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {expect,it} from 'vitest';
import {encodeReviewedBatchReport,type ReviewedBatchReport} from '../../core/table-batch-results/reviewed-dispatch-report.js';
import {createAssetId} from '../../core/assets/index.js';
import {runReviewedBatchReport} from './reviewed-batch-report.js';
import {readXlsx} from '../../adapters/spreadsheet-xlsx/index.js';
const digest='sha256:'+'a'.repeat(64);
it('独立摘要、三格式和独占写入：未执行不是失败，不能采信伪造通过',()=>{
  const d=mkdtempSync(join(tmpdir(),'testops-reviewed-report-'));
  try{
    const runId=createAssetId('TestRun'),evidenceId=createAssetId('Evidence');
    const report:ReviewedBatchReport={version:1,kind:'reviewed-synthetic-batch-report',batchId:'engineering-batch',ledgerHead:digest,gate:'blocked',
      budget:{consumedCases:1,remainingCases:1,consumedUnits:6,remainingUnits:6},cases:[
        {caseId:'tc-first',caseVersion:1,planDigest:digest,status:'Failed',reason:'failed',reservedRunId:runId,runId,caseGate:'blocked',evidenceId,
          evidenceDigest:digest,candidateIds:['candidate:test'],browser:'chromium 1',viewport:'1280×720 CSS',assertions:[
            {stepId:'buy',step:'<script>x</script>',expectations:'=test',id:'field',kind:'enabled',expected:true,actual:false,passed:false,
              observedAt:'2026-12-13T00:00:00.000Z'}]},
        {caseId:'tc-dependent',caseVersion:1,planDigest:digest,status:'Blocked',reason:'dependency-blocked',runId:null,reservedRunId:null,caseGate:null,
          evidenceId:null,evidenceDigest:null,candidateIds:[],browser:null,viewport:null,assertions:[]},
      ]};
    const encoded=encodeReviewedBatchReport(report),file=join(d,'report.json');writeFileSync(file,encoded.bytes);
    const out=join(d,'report.xlsx');
    const call=(...args:string[])=>{const o:string[]=[],e:string[]=[];
      const code=runReviewedBatchReport([file,'--digest',encoded.digest,...args],{stdout:s=>o.push(s),stderr:s=>e.push(s)});
      return {code,stdout:o.join(''),stderr:e.join('')};};
    const html=call('--format','html'),csv=call('--format','csv');
    expect(html.stdout).toContain('&lt;script&gt;');expect(html.stdout).not.toContain('<script>x');
    expect(csv.stdout).toContain('依赖用例失败');expect(csv.stdout).toContain("'=test");
    expect(call('--format','xlsx','--out',out).code).toBe(0);
    const book=readFileSync(out);
    expect(book.subarray(0,4)).toEqual(Buffer.from([80,75,3,4]));
    if(process.platform==='darwin'&&process.env.TESTOPS_REVIEWED_BATCH_PROBE==='1')
      expect(readXlsx(book,true).find(sheet=>sheet.name==='用例与门禁')?.rows.flatMap(row=>row.values)).toContain('tc-dependent');
    expect(call('--format','xlsx','--out',out).code).toBe(1);
    expect(call('--digest',digest).code).toBe(1);
    const falsePass=encodeReviewedBatchReport({...report,gate:'passed'});writeFileSync(file,falsePass.bytes);
    expect(call('--digest',falsePass.digest).code).toBe(1);
  }finally{rmSync(d,{recursive:true,force:true});}
});
