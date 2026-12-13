import type {Page} from 'playwright-core';
/** 白名单语义只用于识别；控件被识别不代表可以操作。仅由固定第一方夹具调用。 */
export async function readWidgetInventory(page:Page){
  return page.locator('input,textarea,select,button,a[href],summary,details,table,dialog,nav,[role],[aria-haspopup]').evaluateAll(elements=>{
    type NodeView={tagName:string;type?:string;multiple?:boolean;getAttribute(s:string):string|null;getClientRects():{length:number}};
    const roles=new Set(['menu','menubar','menuitem','tab','tablist','tabpanel','dialog','button','link','switch','combobox','listbox','option','tree','treeitem','grid','table','row','navigation','checkbox','radio','searchbox','textbox','spinbutton','group','list','status','alert']);
    if(elements.length>128)throw Error('lab-inventory-limit');
    return elements.map(el=>{
      const n=el as unknown as NodeView,tag=n.tagName.toLowerCase(),role=n.getAttribute('role');
      const native:Record<string,string>={select:n.multiple?'multi-select':'select',textarea:'textarea',button:'button',a:'link',details:'collapse',summary:'collapse-trigger',table:'table',dialog:'dialog',nav:'navigation'};
      const kind=role?(roles.has(role)?role:'unknown'):tag==='input'?(['text','search','checkbox','radio','number','date'].includes(n.type??'')?n.type!:'unknown'):native[tag]??'unknown';
      const popup=n.getAttribute('aria-haspopup');
      return {kind,visible:n.getClientRects().length>0,expanded:n.getAttribute('aria-expanded'),popup:popup&&['menu','listbox','tree','dialog','grid','true'].includes(popup)?popup:null};
    });
  });
}
