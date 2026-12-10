import type { makeWebScenarioReview } from '../../core/generation/web-scenario-review.js';
import { assertPageOverflow, type OverflowAssertion } from './web-ui-assertion.js';

type Review=ReturnType<typeof makeWebScenarioReview>;
type Page=Parameters<typeof assertPageOverflow>[0] & {url():string;viewportSize():{width:number;height:number}|null};
type Outcome={planDigest:string;reviewDigest:string;step:number;viewport:{width:number;height:number};
  observation:OverflowAssertion|{kind:'page-horizontal-overflow';status:'indeterminate';reason:'binding-mismatch'}};

/** 正式工作器后续可调用；此函数只观察当前页面，不授权、不发请求、不写证据。 */
export async function observeScenarioLayout(
  review:Review, step:number, viewport:{width:number;height:number},page:Page,
):Promise<Outcome> {
  const base={planDigest:review.planDigest,reviewDigest:review.reviewDigest,step,viewport:{width:viewport.width,height:viewport.height}};
  const mismatch=():Outcome=>({...base,observation:{kind:'page-horizontal-overflow',status:'indeterminate',reason:'binding-mismatch'}});
  const op=review.operations[step-1];
  if(!Number.isSafeInteger(step) || op?.op!=='expect-no-horizontal-overflow' ||
    !review.viewports.some((v)=>v.width===viewport.width&&v.height===viewport.height))return mismatch();
  const expected=new URL(op.page,review.target).href;
  const match=()=>{const actual=page.viewportSize();return page.url()===expected&&actual?.width===viewport.width&&actual.height===viewport.height;};
  if(!match())return mismatch();
  const observation=await assertPageOverflow(page,op.toleranceCssPx);
  if(!match()||(observation.status!=='indeterminate'&&observation.viewportWidth!==viewport.width))return mismatch();
  return {...base,observation};
}
