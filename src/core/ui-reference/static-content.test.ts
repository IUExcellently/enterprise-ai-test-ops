import {it,expect} from 'vitest';
import {compileStaticUiContent} from './static-content.js';
const encode=(components:unknown[])=>Buffer.from(JSON.stringify({format:'static-ui-content/v1',components}));
const c={id:'save',role:'button',text:'<img src=x onerror=alert(1)>'};
it('固定语义组件的文字转义、字节来源固定，编译不产生执行或采证许可',()=>{
  const result=compileStaticUiContent(encode([c]));expect(result.document.toString()).toContain('&lt;img');expect(result.document.toString()).not.toContain('<img');expect(result.status).toBe('draft');expect(result.componentIds).toEqual(['save']);
});
it('拒绝脚本、路径、重复身份、额外字段及容量越界',()=>{
  for(const rows of [[{...c,role:'script'}],[{...c,id:'../x'}],[c,c],[{...c,url:'file:///x'}],[{...c,text:'x'.repeat(32769)}]])expect(()=>compileStaticUiContent(encode(rows))).toThrow();
});
