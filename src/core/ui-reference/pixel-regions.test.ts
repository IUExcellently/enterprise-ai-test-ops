import {expect,it} from 'vitest';
import {compareApprovedRasterRegions,pixelRegionDesignDigest,type PixelRegionDesign} from './pixel-regions.js';

const whole={x:0,y:0,width:6,height:4};
const card={x:2,y:0,width:4,height:3};
const context={cssWidth:6,cssHeight:4,dpr:1,scale:1,scrollX:0,scrollY:0,state:'ready',browser:'test',fontRevision:'font-1',stabilizationDigest:'sha256:'+'a'.repeat(64)};
const design:PixelRegionDesign={version:1,context,size:{width:6,height:4},regions:[
  {id:'viewport',rect:whole,maxChannelDelta:0,maxDifferentRatio:0,exclusions:[{rect:{x:0,y:0,width:1,height:1},reason:'获准时间标记'}]},
  {id:'card',rect:card,maxChannelDelta:2,maxDifferentRatio:0,exclusions:[]},
]};
const blank=()=>new Uint8Array(6*4*4);
const compare=(a:Uint8Array,b:Uint8Array)=>compareApprovedRasterRegions(a,b,context,design,pixelRegionDesignDigest(design));

it('同一次视口的整体和组件分母独立，标注局部差异边界而不生成图像',()=>{
  const a=blank(),b=blank();b[0]=255;b[(6+3)*4]=3;b[(2*6+4)*4]=1;
  const diff=compare(a,b);
  expect(diff.status).toBe('different');
  expect(diff.regions).toMatchObject([
    {id:'viewport',total:24,excluded:1,comparable:23,different:2,differenceBounds:{x:3,y:1,width:2,height:2}},
    {id:'card',total:12,excluded:0,comparable:12,different:1,differenceBounds:{x:1,y:1,width:1,height:1}},
  ]);
  expect(compare(a,a).regions.every(r=>r.status==='matched'&&r.differenceBounds===null)).toBe(true);
});

it('阻断未钉扎排除、重叠或超限排除与尺寸不符，不把不同滚动状态判通过',()=>{
  const a=blank(),pin=pixelRegionDesignDigest(design);
  expect(compareApprovedRasterRegions(a,a,{...context,scrollY:1},design,pin)).toMatchObject({status:'indeterminate'});
  expect(()=>compareApprovedRasterRegions(a,a.subarray(0,4),context,design,pin)).toThrow();
  const invalid={...design,regions:[{...design.regions[0]!,exclusions:[{rect:whole,reason:'未通过范围限制'}]}]};
  expect(()=>compareApprovedRasterRegions(a,a,context,invalid,pin)).toThrow();
  expect(()=>compareApprovedRasterRegions(a,a,context,invalid,pixelRegionDesignDigest(invalid))).toThrow();
  const overlap={...design,regions:[{...design.regions[0]!,exclusions:[...design.regions[0]!.exclusions,...design.regions[0]!.exclusions]}]};
  expect(()=>compareApprovedRasterRegions(a,a,context,overlap,pixelRegionDesignDigest(overlap))).toThrow();
});
