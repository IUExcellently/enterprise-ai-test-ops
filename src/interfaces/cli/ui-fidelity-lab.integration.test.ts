import {generateKeyPairSync,sign,createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {expect,it} from 'vitest';
import {readXlsx} from '../../adapters/spreadsheet-xlsx/index.js';
import {renderFidelityLabReport} from '../../core/ui-reference/fidelity-report.js';

const enabled=process.platform==='darwin'&&process.env.TESTOPS_UI_FIDELITY_PROBE==='1';
const allowPixels=process.env.TESTOPS_UI_FIDELITY_PIXELS==='1';
const exec=promisify(execFile),bin=process.env.TESTOPS_UI_FIDELITY_BIN??fileURLToPath(new URL('../../../bin/testops.js',import.meta.url));
const sha=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex');
it.skipIf(!enabled)('安装入口使用独立签署参考，PC、平板和移动宽度真实通过/检出/恢复，保留故障文件',async()=>{
  const dir=mkdtempSync('/private/tmp/testops-ui-fidelity-'),keep=process.env.TESTOPS_UI_FIDELITY_KEEP==='1';
  let success=false;
  try{
    // 本地独立工程签署角色，不是生产审核者；不将私钥传给 CLI 或落盘。
    const reviewer='independent-synthetic-reference-review',k=generateKeyPairSync('ed25519'),pub=join(dir,'reviewer.pem');
    writeFileSync(pub,k.publicKey.export({type:'spki',format:'pem'}),{mode:0o600,flag:'wx'});
    const call=async(args:string[])=>exec(process.execPath,[bin,'ui-fidelity-lab',...args],{timeout:55000,maxBuffer:2**20});
    const pixels=allowPixels?['--pixels']:[];
    const receipts:Record<string,{file:string;digest:string;width:number;height:number;undefinedOrPixel:unknown;differences:number;candidates:number;status:string;diagnostics:unknown}>={};
    for(const v of ['desktop','tablet','mobile'] as const){
      const draft=await call(['prepare',v,'--reviewer',reviewer,...pixels]);
      const prepared=JSON.parse(draft.stdout) as {state:string;referenceDigest:string;signingBytesBase64:string};
      expect(prepared.state).toBe('draft');
      writeFileSync(join(dir,v+'-reference.json'),draft.stdout,{mode:0o600,flag:'wx'});
      const app=join(dir,v+'-approval.json');
      writeFileSync(app,JSON.stringify({version:1,referenceDigest:prepared.referenceDigest,reviewer,
        signature:sign(null,Buffer.from(prepared.signingBytesBase64,'base64'),k.privateKey).toString('base64')}),{mode:0o600,flag:'wx'});
      let badBefore:Buffer|undefined;
      for(const m of ['normal','fault','recovery'] as const){
        const file=join(dir,v+'-'+m+'.json');
        const opts=['compare',m,v,'--approval',app,'--public-key',pub,'--out',file,...pixels];
        if(m==='fault')await expect(call(opts)).rejects.toMatchObject({code:1});
        else await call(opts);
        const b=readFileSync(file),report=JSON.parse(b.toString('utf8')) as Parameters<typeof renderFidelityLabReport>[0];
        expect(report).toMatchObject({mode:m,viewport:v,formalGate:false,nativeRunStore:false,comparison:{
          referenceDigest:prepared.referenceDigest,referenceReview:'approved',status:m==='fault'?'failed':'passed'}});
        const view=report.context as {render:{width:number;height:number;dpr:number;browser:string}};
        expect(view.render).toMatchObject(v==='desktop'?{width:1440,height:900,dpr:1}:v==='tablet'?{width:768,height:1024,dpr:1}:{width:390,height:844,dpr:1});
        const different=report.comparison.findings.filter(x=>x.outcome==='different');
        if(m==='fault'){
          expect(different.map(x=>x.metric)).toContain('padding-left');
          expect(report.candidates.length).toBeGreaterThan(0);
          if(v==='mobile'){
            const diagnostic=different.map(x=>x.metric);
            expect(diagnostic).toEqual(expect.arrayContaining(['overflow','truncation','out-of-viewport']));
            expect(diagnostic).not.toContain('occlusion');
          }
          badBefore=b;
          const book=readXlsx(renderFidelityLabReport(report,'xlsx'),true);
          expect(book.map(s=>s.name)).toEqual(['工程概况','差异明细','候选缺陷']);
          expect(renderFidelityLabReport(report,'html').toString()).toContain('候选缺陷');
          expect(renderFidelityLabReport(report,'csv').toString()).toContain('严重度');
          for(const f of ['html','csv','xlsx'] as const)writeFileSync(join(dir,v+'-'+m+'.'+f),renderFidelityLabReport(report,f),{mode:0o600,flag:'wx'});
        }else expect(different).toHaveLength(0);
        if(allowPixels){
          const observed=report.comparison.findings.filter(x=>x.metric==='pixel-difference');
          expect(observed.length).toBeGreaterThan(0);
          if(m==='fault')expect(observed.some(p=>typeof p.actual==='number'&&p.actual>0)).toBe(true);
          else expect(observed.every(p=>p.actual===0)).toBe(true);
          expect(report.pixel).toBeDefined();
        }else expect(report.pixel).toBeUndefined();
        receipts[v+'-'+m]={file,digest:sha(b),width:view.render.width,height:view.render.height,undefinedOrPixel:report.pixel,
          differences:different.length,candidates:report.candidates.length,status:report.comparison.status,diagnostics:report.diagnostics};
      }
      expect(readFileSync(join(dir,v+'-fault.json'))).toEqual(badBefore);
    }
    expect(readdirSync(dir).some(x=>/\.(png|jpg|webp)$/u.test(x))).toBe(false);
    const source=Buffer.from(JSON.stringify({format:'static-ui-content/v1',components:[{id:'overview',role:'heading',text:'合成参考'},{id:'submit',role:'button',text:'确认'}]}));
    const local=join(dir,'safe-reference-source.json');
    writeFileSync(local,source,{mode:0o600,flag:'wx'});
    const draft=JSON.parse((await call(['static-draft',local,'tablet','--digest','sha256:'+sha(source)])).stdout) as unknown;
    expect(draft).toMatchObject({status:'draft',networkRequests:0,formalGate:false,reference:{targets:[{mapping:'unmapped'},{mapping:'unmapped'}]}});
    await expect(call(['static-draft',local,'tablet','--digest','sha256:'+'0'.repeat(64)])).rejects.toMatchObject({code:1});
    const wrong=join(dir,'wrong.json');
    await expect(call(['compare','normal','mobile','--approval',join(dir,'desktop-approval.json'),'--public-key',pub,'--out',wrong])).rejects.toMatchObject({code:1});
    expect(readdirSync(dir)).not.toContain('wrong.json');
    success=true;
    if(keep)process.stdout.write(JSON.stringify({dir,pixels:allowPixels,receipts})+'\n');
  }finally{if(!keep||!success)rmSync(dir,{recursive:true,force:true});}
},180000);

it('直接入口拒绝动态源、未批准截图参数混用及未知命令',async()=>{
  const call=async(args:string[])=>exec(process.execPath,[bin,'ui-fidelity-lab',...args],{timeout:10000});
  expect((await call(['--help'])).stdout).toContain('内置离线合成');
  await expect(call(['prepare','https://example.test'])).rejects.toMatchObject({code:2});
  await expect(call(['compare','normal','desktop','--url','https://example.test'])).rejects.toMatchObject({code:2});
});
