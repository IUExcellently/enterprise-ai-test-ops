import {crc32,deflateSync} from 'node:zlib';
import {expect,it} from 'vitest';
import {digestTableBytes} from '../table-intake/review.js';
import {compareOfflinePngPair,decodePinnedReviewPng} from './png-review.js';
import {rasterReviewDigest} from './raster-review.js';
function image(filter:number,red:number){
  const chunk=(name:string,body:Buffer)=>{
    const tag=Buffer.from(name),count=Buffer.alloc(4),crc=Buffer.alloc(4);
    count.writeUInt32BE(body.length);crc.writeUInt32BE(crc32(Buffer.concat([tag,body])));return Buffer.concat([count,tag,body,crc]);};
  const hdr=Buffer.from([0,0,0,2,0,0,0,1,8,2,0,0,0]);
  const raw=Buffer.from([filter,1,2,3,red-(filter===1||filter===4?1:0),8-(filter===1||filter===4?2:filter===3?1:0),9-(filter===1||filter===4?3:filter===3?1:0)]);
  const bytes=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',hdr),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
  return {bytes,digest:digestTableBytes(bytes)};
}
it.each([0,1,2,3,4])('字节校验后恢复 PNG 行过滤器 %i 的非透明 RGB',filter=>{
  const a=image(filter,7);expect(decodePinnedReviewPng(a.bytes,a.digest,2,1)).toEqual(Buffer.from([1,2,3,255,7,8,9,255]));
});
it('真实 PNG 编码的合成缓冲区产生差异掩码；摘要、尺寸、CRC 不合法均拒绝',()=>{
  const reference=image(1,7),actual=image(4,19);
  const context={cssWidth:2,cssHeight:1,dpr:1,scale:1,scrollX:0,scrollY:0,browser:'synthetic',state:'ready',fontRevision:'v',stabilizationDigest:'sha256:'+'a'.repeat(64)};
  const environment={theme:'light',language:'zh',platform:'fixture',page:'sample'};
  const slot={id:'row',environment,design:{version:1 as const,context,size:{width:2,height:1},regions:[{id:'row',rect:{x:0,y:0,width:2,height:1},maxChannelDelta:0,maxDifferentRatio:0,exclusions:[]}]},
    referenceDigest:digestTableBytes(Buffer.from([1,2,3,255,7,8,9,255]))};
  const r=compareOfflinePngPair(slot,rasterReviewDigest([slot]),{context,environment},reference,actual);
  expect(r.views[0]?.status).toBe('different');expect(r.views[0]?.mask?.subarray(-2)).toEqual(Buffer.from([0,255]));expect(r.formalEvidenceCount).toBe(0);
  expect(()=>decodePinnedReviewPng(actual.bytes,reference.digest,2,1)).toThrow();
  expect(()=>decodePinnedReviewPng(actual.bytes,actual.digest,1,1)).toThrow();
  const corrupt=Buffer.from(actual.bytes);corrupt[corrupt.length-1]=0;expect(()=>decodePinnedReviewPng(corrupt,digestTableBytes(corrupt),2,1)).toThrow();
});
