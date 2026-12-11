import { expect,it } from 'vitest';
import { isTableObservation,tableAttachmentRole } from './table-evidence.js';

const cfg={id:'mobile',width:390,height:844,touch:true};
const record={version:1,configuration:'mobile',denied:0,selectionMatched:true,apiReads:1,browser:'Google Chrome',
  browserVersion:'158.0.8127.37',os:'darwin',mode:'headless',ua:'Mozilla/5.0 synthetic',
  dimensions:{width:390,height:844,dpr:1,touch:true,scale:1}};
it('拒绝未批准附件、错视口、漏 API 和越界请求观测',()=>{
  expect(isTableObservation(Buffer.from(JSON.stringify(record)),cfg,true)).toBe(true);
  for(const patch of [{denied:1},{apiReads:0},{dimensions:{...record.dimensions,width:402}},{html:'未批准'}])
    expect(isTableObservation(Buffer.from(JSON.stringify({...record,...patch})),cfg,true)).toBe(false);
  expect(tableAttachmentRole({name:'table-failure-selection',contentType:'image/png',path:'mock.png'},'passed')).toBeUndefined();
  expect(tableAttachmentRole({name:'error-context',contentType:'image/png',path:'mock.png'},'failed')).toBeUndefined();
  expect(tableAttachmentRole({name:'table-failure-selection',contentType:'image/png',path:'mock.png'},'failed')).toBe('failure');
});
