import {describe,it,expect} from 'vitest';
import {parseReviewedRuntimeFrame} from './reviewed-runtime.js';

const token='b'.repeat(64),base={version:1,op:'submit',id:'request_1',taskId:'approved-1',token};
const frame=(x:unknown)=>JSON.stringify(x)+'\n';
describe('受信合成任务的最小套接字协议',()=>{
  it('仅接受三种固定操作',()=>{
    expect(parseReviewedRuntimeFrame(frame(base))).toMatchObject({op:'submit'});
    expect(parseReviewedRuntimeFrame(frame({...base,op:'status'}))).toMatchObject({op:'status'});
    expect(parseReviewedRuntimeFrame(frame({version:1,op:'health',id:'health',token}))).toMatchObject({op:'health'});
  });
  it.each([
    {...base,op:['submit']},{...base,op:'start'},{...base,op:'health'},{...base,token:'x'},{...base,taskId:'../foo'},
    {...base,url:'https://invalid.test/'},{...base,script:'x'},{...base,trust:{}},{...base,path:'some-file'},{...base,version:2},
  ])('拒绝扩展、类型混淆及非固定操作',value=>{expect(()=>parseReviewedRuntimeFrame(frame(value))).toThrow();});
  it('拒绝重复键、尾随帧、超长和转义字段名',()=>{
    const f=frame(base);
    for(const bad of [f.replace('"op":','"op":"status","op":'),f+f,' '.repeat(2049)+f,f.replace('"op"','"\\u006fp"'),f.trimEnd()]){
      expect(()=>parseReviewedRuntimeFrame(bad)).toThrow();
    }
  });
});
