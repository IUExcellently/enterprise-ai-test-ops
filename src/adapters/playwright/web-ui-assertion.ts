import { measureHorizontalOverflow } from './ui-layout.js';

type ApprovedPage = Parameters<typeof measureHorizontalOverflow>[0];
type Common = {readonly kind:'page-horizontal-overflow';readonly maxOverflowPx:number};
export type OverflowAssertion =
  | Common & {readonly status:'passed'|'failed';readonly viewportWidth:number;readonly scrollWidth:number;readonly overflowPx:number}
  | Common & {readonly status:'indeterminate';readonly reason:'unobservable'|'out-of-range'};

/** 已获准页面的顶层横向溢出断言。信任来源及授权由上层核验，此入口不导航、不记录页面内容。 */
export async function assertPageOverflow(page:ApprovedPage,maxOverflowPx:number):Promise<OverflowAssertion> {
  if(!Number.isInteger(maxOverflowPx)||maxOverflowPx<0||maxOverflowPx>8)
    throw new RangeError('横向溢出阈值须为 0 到 8 的整数 CSS 像素');
  const base={kind:'page-horizontal-overflow',maxOverflowPx} as const;
  const observed=await measureHorizontalOverflow(page,1000);
  if(observed.status==='inconclusive')return {...base,status:'indeterminate',reason:'unobservable'};
  const {viewportWidth,scrollWidth}=observed;
  // 不截断极宽页面后判通过。超出当前证据契约的数值只产生离散未知状态。
  if(!Number.isSafeInteger(viewportWidth)||!Number.isSafeInteger(scrollWidth)||viewportWidth<1||
    scrollWidth<viewportWidth||scrollWidth>65535)return {...base,status:'indeterminate',reason:'out-of-range'};
  const overflowPx=scrollWidth-viewportWidth;
  return {...base,status:overflowPx<=maxOverflowPx?'passed':'failed',viewportWidth,scrollWidth,overflowPx};
}
