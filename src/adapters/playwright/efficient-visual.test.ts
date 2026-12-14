import {crc32,deflateSync} from 'node:zlib';
import {expect,it} from 'vitest';
import {digestTableBytes} from '../../core/table-intake/review.js';
import {rasterReviewDigest,type RasterReviewSlot} from '../../core/ui-reference/raster-review.js';
import {compareEfficientVisual} from './efficient-visual.js';
import {withFixedDocument} from './synthetic-fixed-document.js';

const environment={theme:'light',language:'zh',platform:'mac',page:'panel'};
function design(width:number,height:number,dpr:number,browser:string){
  const reference=Buffer.alloc(width*height*4,255);
  const context={cssWidth:width/dpr,cssHeight:height/dpr,dpr,scale:1,scrollX:0,scrollY:0,state:'ready',browser,
    fontRevision:'no-text',stabilizationDigest:digestTableBytes(Buffer.from('static-panel'))};
  const region={maxChannelDelta:0,maxDifferentRatio:0};
  const slot:RasterReviewSlot={id:'panel',environment,referenceDigest:digestTableBytes(reference),
    design:{version:1,context,size:{width,height},regions:[
      {...region,id:'indicator',rect:{x:4,y:0,width:4,height:2},exclusions:[{rect:{x:4,y:0,width:1,height:2},reason:'动态时钟'}]},
      {...region,id:'toolbar',rect:{x:0,y:0,width:4,height:2},exclusions:[]}
    ]}};
  return {slot,context,reference,pin:rasterReviewDigest([slot])};
}

function png(){
  function chunk(name:string,bytes:Buffer){
    const content=Buffer.concat([Buffer.from(name),bytes]),length=Buffer.alloc(4),crc=Buffer.alloc(4);
    length.writeUInt32BE(bytes.length);crc.writeUInt32BE(crc32(content));
    return Buffer.concat([length,content,crc]);
  }
  const row=Buffer.alloc(25,255);row[0]=0;row[13]=0;row[19]=0;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',Buffer.from([0,0,0,8,0,0,0,2,8,2,0,0,0])),
    chunk('IDAT',deflateSync(Buffer.concat([row,row]))),chunk('IEND',Buffer.alloc(0))]);
}
it('按独立区域计算掩码、局部像素、视口 CSS 坐标；上下文或摘要不匹配不可判定',()=>{
  const {slot,pin,reference,context}=design(8,2,2,'chrome');
  const frame={context,environment,png:png()};
  const result=compareEfficientVisual(slot,pin,reference,frame);
  expect(result).toMatchObject({status:'different',regions:[{excluded:2,different:2,differenceBounds:{x:2,y:0},
    rasterBounds:{x:6,y:0},cssViewportBounds:{x:3,y:0,width:0.5,height:1}},{status:'matched'}]});
  expect(compareEfficientVisual(slot,pin,reference,{...frame,context:{...context,dpr:1}}).reason).toBe('viewport-mismatch');
  expect(compareEfficientVisual(slot,pin,reference,{...frame,environment:{...environment,theme:'dark'}}).reason).toBe('environment-mismatch');
  expect(compareEfficientVisual(slot,'',reference,frame).status).toBe('indeterminate');
  expect(compareEfficientVisual(slot,pin,Buffer.alloc(64),frame).status).toBe('indeterminate');
  expect(compareEfficientVisual(slot,pin,reference,{...frame,png:Buffer.alloc(0)}).status).toBe('indeterminate');
});

it.runIf(process.env.TESTOPS_EFFICIENT_VISUAL==='1')('离线 Chrome：独立白色设计、动态区及局部异常，截图不落盘',async()=>{
  const html=Buffer.from('<!doctype html><style>body{margin:0;background:white}div{position:absolute;left:4px;width:1px;height:2px;background:black}div.bad{box-shadow:2px 0 black}</style><div></div>');
  await withFixedDocument(html,AbortSignal.timeout(15000),async(page,browser,v,boundary)=>{
    const {slot,pin,reference,context}=design(1280,720,1,browser);
    const capture=async()=>{
      boundary();
      const bytes=await page.screenshot({type:'png',scale:'device'});
      boundary();
      return compareEfficientVisual(slot,pin,reference,{environment,context:{...context,cssWidth:v.width,cssHeight:v.height,dpr:v.dpr},png:bytes});
    };
    expect((await capture()).status).toBe('matched');
    await page.locator('div').evaluate(el=>(el as unknown as {setAttribute(name:string,value:string):void}).setAttribute('class','bad'));
    expect(await capture()).toMatchObject({status:'different',regions:[{different:2,rasterBounds:{x:6,y:0,width:1,height:2}},{status:'matched'}]});
  });
},20000);
