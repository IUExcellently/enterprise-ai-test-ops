import { describe, expect, it } from 'vitest';
import { engineAbortReason, parseReporterEvents } from './events.js';

describe('Reporter 终结一致性',()=>{
  function reason(status:unknown,code:number|null,options:{repeat?:boolean;trailing?:boolean;signal?:string;rejected?:boolean}={}){
    const begin={v:1,type:'begin',projects:[],tests:[]};
    const end={v:1,type:'end',status};
    const lines=[begin,end,...options.repeat?[end]:[],...options.trailing?[begin]:[]].map(e=>JSON.stringify(e));
    if(options.rejected)lines.push('{');
    const parsed=parseReporterEvents(lines.join('\n'));
    return engineAbortReason(parsed.events,parsed.rejected,code,options.signal??null,new Set());
  }
  it('正常结束成功',()=>expect(reason('passed',0)).toBeUndefined());
  it('未知或重复/非最后的 end、截断事件、信号和不匹配退出码均不能完成',()=>{
    for(const v of [reason('unknown',0),reason(null,0),reason('passed',1),reason('failed',1),reason('passed',0,{repeat:true}),reason('passed',0,{trailing:true}),reason('passed',0,{rejected:true}),reason('passed',null,{signal:'SIGTERM'})])expect(v).toBeTruthy();
  });
});
