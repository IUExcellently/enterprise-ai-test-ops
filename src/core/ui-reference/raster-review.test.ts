import {expect,it} from 'vitest';
import {digestTableBytes} from '../table-intake/review.js';
import {compareRasterReview,rasterReviewDigest,type RasterReviewSlot,type RasterReviewFrame} from './raster-review.js';
function sample(id:string,width:number){
  const reference=Buffer.alloc(width*2*4,10),actual=Buffer.from(reference);
  const environment={theme:'light',language:'zh-CN',platform:'synthetic',page:'personnel'};
  const context={cssWidth:width,cssHeight:2,dpr:1,scale:1,scrollX:0,scrollY:0,browser:'synthetic',state:'ready',fontRevision:'v1',stabilizationDigest:'sha256:'+'a'.repeat(64)};
  const slot:RasterReviewSlot={id,environment,design:{version:1,context,size:{width,height:2},regions:[{id:'card',rect:{x:0,y:0,width,height:2},maxChannelDelta:1,maxDifferentRatio:0,exclusions:[{rect:{x:0,y:0,width:1,height:1},reason:'时钟占位符'}]}]},referenceDigest:digestTableBytes(reference)};
  const frame:RasterReviewFrame={id,environment,context,reference,actual};return {slot,frame};
}
it('多视口独立比较，生成可解码、无来源像素的内存差异图；未测视口不算通过',()=>{
  const a=sample('pc',6),b=sample('phone',4),c=sample('tablet',5);b.frame.actual[0]=200;b.frame.actual[5]=30;
  const slots=[a.slot,b.slot,c.slot],r=compareRasterReview(slots,rasterReviewDigest(slots),[b.frame,a.frame]);
  expect(r.compared).toBe(2);expect(r.required).toBe(3);expect(r.views.map(x=>x.status)).toEqual(['matched','different','not-run']);
  expect(r.views[1]?.mask).toEqual(Buffer.concat([Buffer.from('P5\n4 2\n255\n'),Buffer.from([0,255,0,0,0,0,0,0])]));
  expect(r.views[1]?.regions[0]?.different).toBe(1);expect(r.formalGate).toBe(false);
});
it('主题、滚动、来源字节、重复视口及审批摘要漂移不能通过',()=>{
  const {slot,frame}=sample('pc',5),s=[slot],pin=rasterReviewDigest(s);
  expect(compareRasterReview(s,pin,[{...frame,environment:{...frame.environment,theme:'dark'}}]).views[0]?.status).toBe('indeterminate');
  expect(compareRasterReview(s,pin,[{...frame,context:{...frame.context,scrollY:1}}]).views[0]?.mask).toBe(null);
  expect(()=>compareRasterReview(s,pin,[{...frame,reference:Buffer.alloc(40)}])).toThrow();
  expect(()=>compareRasterReview(s,pin,[frame,frame])).toThrow();expect(()=>compareRasterReview(s,'other',[frame])).toThrow();
});
