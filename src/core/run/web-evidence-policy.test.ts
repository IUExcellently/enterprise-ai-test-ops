import {crc32,deflateSync} from 'node:zlib';
import {describe,expect,it} from 'vitest';
import {isWebFailurePng,isWebObservation,restrictWebResult,WEB_EVIDENCE_POLICY_DIGEST} from './web-evidence-policy.js';
import type {ReportedResult} from './events.js';
const view={id:'web-375x900',width:375,height:900};
const plan='4'.repeat(64);
const a=(name:string,contentType:string)=>({name,contentType,path:'/synthetic/attachment'});
const result:ReportedResult={status:'failed',retry:0,startTime:'2026-01-01T00:00:00Z',duration:1,errors:[],
  attachments:[],stdout:'',stderr:'',steps:[],annotations:[]};
describe('正式 Web 证据白名单',()=>{
  it('只接受约定来源的唯一观测和失败 PNG，不接纳成功截图或重复证据',()=>{
    const attachments=[a('declarative-web-observations','application/json'),a('approved-web-failure','image/png')];
    expect(restrictWebResult({...result,attachments})).toMatchObject({denied:0,result:{attachments}});
    expect(restrictWebResult({...result,status:'passed',attachments})).toMatchObject({denied:1,result:{attachments:attachments.slice(0,1)}});
    expect(restrictWebResult({...result,attachments:[...attachments,attachments[1]!]})).toMatchObject({denied:2,result:{attachments:attachments.slice(0,1)}});
    expect(WEB_EVIDENCE_POLICY_DIGEST).toMatch(/^sha256:[a-f0-9]{64}$/u);
  });
  it.each([['error-context','text/markdown'],['trace','application/zip'],['video','video/webm'],['network','application/json'],
    ['console','text/plain'],['snapshot','application/json'],['custom','image/png'],['approved-web-failure','text/plain']])('拒绝 %s/%s', (name,media)=>{
    expect(restrictWebResult({...result,attachments:[a(name,media)]})).toMatchObject({denied:1,result:{attachments:[]}});
  });
  it('派生文本输出也拒绝，且不丢失实际失败状态',()=>{
    expect(restrictWebResult({...result,stdout:'未知文本',stderr:'未知文本',deniedEvidence:1})).toMatchObject({
      denied:3,result:{status:'failed',stdout:'',stderr:''}});
  });
  it('观测必须匹配固定计划、视口、结构和结果；隐藏字段与重复字段并不合法',()=>{
    const v={version:1,planSHA256:plan,configuration:view.id,viewport:{width:375,height:900},outcome:'failed',evidenceCaptured:true,
      steps:[{index:1,op:'expect-text',status:'failed',observed:'Required'}]};
    const check=(bytes:Buffer)=>isWebObservation(bytes,view,plan,['expect-text'],true);
    expect(check(Buffer.from(JSON.stringify(v)))).toBe(true);
    for(const other of [{...v,summary:'禁止的正文'},{...v,planSHA256:'5'.repeat(64)}, {...v,configuration:'web-1280x900'},
      {...v,steps:[{...v.steps[0]!,observed:'禁止的内容'}]}])expect(check(Buffer.from(JSON.stringify(other)))).toBe(false);
    expect(check(Buffer.from(JSON.stringify(v).replace('"version":1','"version":"不应读取或保留","version":1')))).toBe(false);
  });
  it('验证 PNG 真实签名、分块、维度，拒绝伪装、尾随、文字元数据、坏 CRC',()=>{
    const chunk=(kind:string,payload:Buffer)=>{
      const a=Buffer.alloc(payload.length+12);a.writeUInt32BE(payload.length);a.write(kind,4,'ascii');payload.copy(a,8);
      a.writeUInt32BE(crc32(a.subarray(4,-4)),a.length-4);return a;
    };
    const sig=Buffer.from([137,80,78,71,13,10,26,10]), ihdr=Buffer.alloc(13);
    ihdr.writeUInt32BE(view.width,0);ihdr.writeUInt32BE(view.height,4);ihdr[8]=8;ihdr[9]=2;
    const first=chunk('IHDR',ihdr), data=chunk('IDAT',deflateSync(Buffer.alloc((view.width*3+1)*view.height))), end=chunk('IEND',Buffer.alloc(0));
    const allowed=Buffer.concat([sig,first,data,end]);
    expect(isWebFailurePng(allowed,view)).toBe(true);
    expect(isWebFailurePng(allowed,{...view,width:376})).toBe(false);
    for(const bad of [Buffer.from('# Markdown 伪装为 PNG'),Buffer.concat([allowed,Buffer.from('x')]),
      Buffer.concat([sig,first,chunk('tEXt',Buffer.from('description\0bad')),data,end]),Buffer.from(allowed).fill(0,40,41)])
      expect(isWebFailurePng(bad,view)).toBe(false);
  });
});
