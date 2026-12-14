import { expect, it } from 'vitest';
import ts from 'typescript';
import { withFixedDocument } from '../playwright/synthetic-fixed-document.js';
import { analyzeSources } from './index.js';
import { correlateRuntime } from './runtime-correlation.js';

// 仅此固定合成源码编译后送入禁网 Chrome；自定义 JSX 工厂不代表 React 宿主。
it.runIf(process.env.TESTOPS_RUNTIME_HINTS_FIXTURE === '1')('同一 TSX 原文经静态索引和真实 CDP 监听投影得出方法候选',async()=>{
  const content = `
    function mount(tag, props) {
      const button = document.createElement(tag);
      button.setAttribute('data-testid',props['data-testid']);
      button.addEventListener('click',props.onClick);
      button.textContent = 'Open';
      document.body.append(button);
    }
    function openPanel() {}
    const panel = <button data-testid="panel" onClick={openPanel}/>;
  `;
  const {files} = analyzeSources([{path:'Panel.tsx',content}]);
  const js = ts.transpileModule(content,{fileName:'Panel.tsx',compilerOptions:{
    jsx:ts.JsxEmit.React, jsxFactory:'mount', target:ts.ScriptTarget.ES2022,
  }}).outputText;
  const result = await withFixedDocument(Buffer.from('<body><script>'+js+'</script>'),AbortSignal.timeout(12000),
    async(page,_version,_viewport,boundary)=>{
      boundary();
      const cdp = await page.context().newCDPSession(page);
      try {
        const {root} = await cdp.send('DOM.getDocument');
        const {nodeId} = await cdp.send('DOM.querySelector',{nodeId:root.nodeId,selector:'button'});
        const {object} = await cdp.send('DOM.resolveNode',{nodeId});
        if (!object.objectId) throw Error('缺少按钮对象');
        const button = page.getByRole('button');
        const [{listeners},testid,visible,enabled] = await Promise.all([
          cdp.send('DOMDebugger.getEventListeners',{objectId:object.objectId,depth:1,pierce:false}),
          button.getAttribute('data-testid'), button.isVisible(), button.isEnabled(),
        ]);
        boundary();
        return correlateRuntime(files,{version:2,controls:[{node:nodeId,tag:'button',role:'button',visible,enabled,
          listeners:listeners.map(l=>l.type),delegated:[],cssHover:false,appeared:false}],
          resources:[],sourceMapCount:0},[{node:nodeId,testid}]);
      } finally { await cdp.detach(); }
    });
  expect(result).toMatchObject({formalReady:false,controls:[{status:'candidate',available:true,
    handlers:[{event:'click',handler:'openPanel',signal:'direct-event',localMethodLine:9}]}]});
},20000);
