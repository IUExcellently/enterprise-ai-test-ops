import {createHash,randomUUID} from 'node:crypto';
import type {Page} from 'playwright-core';
import {readWidgetInventory} from '../../adapters/playwright/explorer-widget-inventory.js';
import {withFixedDocument} from '../../adapters/playwright/synthetic-fixed-document.js';
import {createUnifiedSession} from './unified-explorer-session.js';
import {navigationFixtureBytes} from './navigation-fixture.js';
import {bindNavigationPolicy,type NavTarget} from './navigation-policy.js';
export type {NavTarget} from './navigation-policy.js';
async function inspect(page:Page,policy:ReturnType<typeof bindNavigationPolicy>){
  const rows:{label:string;controlId:string;role:'button'|'tab'|'treeitem'|'menuitem';active:boolean;action:string}[]=[];
  // 文案只作夹具许可范围；发现顺序和页面层级来自当前页面，未获许可的控件没有票据。
  for(const role of ['menuitem','treeitem','button','tab'] as const){
    const nodes=page.getByRole(role),count=await nodes.count();
    if(count>32)throw Error('lab-navigation-control-limit');
    for(let i=0;i<count;i++){
      const locator=nodes.nth(i);
      const label=(await locator.getAttribute('aria-label')??await locator.textContent()??'').trim();
      if(!policy.permits(role,label)||!await locator.isVisible()||!await locator.isEnabled())continue;
      if(await page.getByRole(role,{name:label,exact:true}).count()!==1)throw Error('lab-ambiguous-control');
      const tab=role==='tab',value=await locator.getAttribute(tab?'aria-selected':'aria-expanded');
      if(value!=='true'&&value!=='false')throw Error('lab-navigation-state-unknown');
      const linked=await locator.evaluate(el=>{
        type E={getAttribute:(s:string)=>string|null;ownerDocument:{getElementById:(id:string)=>{hidden:boolean;getAttribute:(s:string)=>string|null}|null}};
        const e=el as unknown as E,p=e.ownerDocument.getElementById(e.getAttribute('aria-controls')??'');
        return p?{visible:!p.hidden,role:p.getAttribute('role')}:null;
      });
      if(!linked||linked.visible!==(value==='true')||(tab&&linked.role!=='tabpanel')||(role==='button'&&linked.role!=='dialog'))throw Error('lab-navigation-relation-unknown');
      rows.push({label,controlId:role+':'+label,role,active:value==='true',action:tab?'switch-tab':role==='button'?(value==='true'?'close-detail':'open-detail'):(value==='true'?'collapse-menu':'expand-menu')});
    }
  }
  return rows;
}
type Rows=Awaited<ReturnType<typeof inspect>>;
type Frame={target:NavTarget;stateId:string;observationId:string;generation:number;remaining:number;formal:false;networkRequests:0;targetDigest:string;observation:{controls:Rows;browserVersion:string;widgets:Awaited<ReturnType<typeof readWidgetInventory>>};candidates:{candidateId:string;controlId:string;label:string;action:string}[]};
export function createNavigationSession(target:NavTarget){
  return createUnifiedSession<{candidateId:string},Frame>({observe:'observe_candidates',choose:'choose_candidate',fields:['candidateId'],tickets:f=>f.candidates,run:async(signal,advance)=>{
    const limit=AbortSignal.any([signal,AbortSignal.timeout(45000)]);
    const bytes=navigationFixtureBytes(target),policy=bindNavigationPolicy(target,bytes);
    await withFixedDocument(bytes,limit,async(page,browserVersion,_vp,boundary)=>{
      for(let generation=0;generation<=10;generation++){
        boundary();const rows=await inspect(page,policy),stateId=createHash('sha256').update(JSON.stringify(rows)).digest('hex'),observationId=randomUUID(),remaining=10-generation;
        const candidates=(remaining?rows.filter(r=>r.role!=='tab'||!r.active):[]).map(r=>({...r,candidateId:randomUUID()}));
        const chosen=await advance({target,stateId,observationId,generation,remaining,formal:false,networkRequests:0,targetDigest:policy.targetDigest,observation:{controls:rows,browserVersion,widgets:await readWidgetInventory(page)},candidates},limit);
        if(!remaining)return;
        const item=candidates.find(c=>c.candidateId===chosen?.candidateId);
        if(!item||JSON.stringify(await inspect(page,policy))!==JSON.stringify(rows))throw Error('lab-stale-observation');
        boundary();await page.getByRole(item.role,{name:item.label,exact:true}).click();boundary();
      }
    });
  }});
}
