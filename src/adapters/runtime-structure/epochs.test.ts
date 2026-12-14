import {observeRuntimeCensus} from './census.js';
import {expect,it} from 'vitest';
import {withFixedDocument} from '../playwright/synthetic-fixed-document.js';
import {analyzeRuntimeEpochs} from './epochs.js';

const button={node:1,tag:'button',role:'button',visible:true,enabled:true,listeners:[],delegated:[],cssHover:false,appeared:false};
const projection={version:2,controls:[button],resources:[],sourceMapCount:0};
const first={navigationId:'nav-1',epoch:1,projection,census:{scripts:0,stylesheets:0,axNodes:0,requests:0,responses:0}};
it('同一文档比较候选变化，切换文档重新建立基线',()=>{
  const result=analyzeRuntimeEpochs({version:1,epochs:[first,
    {...first,epoch:2,projection:{...projection,controls:[{...button,appeared:true},{...button,node:2}]}},
    {...first,epoch:3,projection:{...projection,controls:[{...button,delegated:['click']}]}},
    {...first,navigationId:'nav-2'}]});
  expect(result.epochs.map(e=>e.delta)).toMatchObject([{baseline:true},{added:[2],changed:[]},
    {changed:[1],missing:[2]},{baseline:true,changed:[]}]);
});
it('拒绝导航重放、序号缺口、原始数据及超限计数',()=>{
  for(const epochs of [[],[first,first],[first,{...first,epoch:3}],[first,{...first,navigationId:'nav-2'},first],
    [{...first,census:{...first.census,url:'private'}}],[{...first,census:{...first.census,scripts:Infinity}}],
    Array.from({length:17},(_,i)=>({...first,epoch:i+1}))]){
    expect(()=>analyzeRuntimeEpochs({version:1,epochs})).toThrow('runtime-epochs-invalid');
  }
});
it.runIf(process.env.TESTOPS_RUNTIME_HINTS_FIXTURE==='1')('离线 Chrome 被动统计并关联异步新增节点与不可用状态',async()=>{
  const html=Buffer.from('<style>button{color:red}</style><button>Open</button><script>document.querySelector("button").onclick=function(){this.disabled=true;queueMicrotask(()=>document.body.appendChild(document.createElement("button")))}</script>');
  await withFixedDocument(html,AbortSignal.timeout(12000),async(page,_version,_viewport,boundary)=>{
    const session=await page.context().newCDPSession(page);
    const observer=observeRuntimeCensus(session);
    try{
      await session.send('DOM.enable');
      await session.send('CSS.enable');
      await session.send('Debugger.enable');
      await session.send('Network.enable');
      async function snapshot(epoch:number){
        boundary();
        const [{root},{nodes}]=await Promise.all([session.send('DOM.getDocument',{depth:-1}),session.send('Accessibility.getFullAXTree')]);
        const body=root.children?.find(n=>n.nodeName==='HTML')?.children?.find(n=>n.nodeName==='BODY');
        const controls=body?.children?.filter(n=>n.nodeName==='BUTTON').map(n=>({...button,node:n.backendNodeId,
          enabled:!n.attributes?.includes('disabled'),role:nodes.find(ax=>ax.backendDOMNodeId===n.backendNodeId)?.role?.value as unknown}));
        const {resources,sourceMapCount,census}=observer.snapshot(nodes.length);
        return {...first,epoch,projection:{version:2,controls,resources,sourceMapCount},census};
      }
      const before=await snapshot(1);
      await page.getByRole('button',{name:'Open'}).click();
      const after=await snapshot(2);
      const result=analyzeRuntimeEpochs({version:1,epochs:[before,after]});
      expect(result.epochs[1]?.delta.changed).toEqual([before.projection.controls?.[0]?.node]);
      expect(result.epochs[1]?.delta.added).toHaveLength(1);
      expect(after.census.axNodes).toBeGreaterThan(before.census.axNodes);
      expect(after.census.scripts).toBeGreaterThan(0);
      expect(after.census.stylesheets).toBeGreaterThan(0);
      expect(after.census).toMatchObject({requests:0,responses:0});
      boundary();
    }finally{observer.dispose();await session.detach();}
  });
},15000);

it('事件订阅仅保留类别和数量，拒绝截断窗口并释放监听器',async()=>{
  const {EventEmitter}=await import('node:events');
  const emitter=new EventEmitter();
  const observer=observeRuntimeCensus(emitter as unknown as Parameters<typeof observeRuntimeCensus>[0]);
  emitter.emit('Debugger.scriptParsed',{sourceMapURL:'private'});
  emitter.emit('Network.requestWillBeSent',{request:{url:'private'}});
  emitter.emit('Network.responseReceived',{type:'Fetch',response:{url:'private'}});
  const snapshot=observer.snapshot(3);
  expect(snapshot).toEqual({census:{scripts:1,stylesheets:0,requests:1,responses:1,axNodes:3},resources:['Fetch'],sourceMapCount:1});
  for(let i=0;i<512;i++)emitter.emit('Network.responseReceived',{type:'private'});
  expect(snapshot.resources).toEqual(['Fetch']);
  expect(()=>observer.snapshot(3)).toThrow('runtime-census-unavailable');
  observer.dispose();
  expect(emitter.eventNames()).toEqual([]);
});
