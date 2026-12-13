import {expect,it} from 'vitest';
import {compileStaticStyleTask} from './static-style-task.js';
const main='<link rel="stylesheet" href="styles/ui.css"><h2>标题</h2><button>下一页</button>';
const good='h2 { font-size: 24px; padding-left: 10px; }';
function task(html:string,css:string){return compileStaticStyleTask('ref/index.html',Buffer.from(html),new Map([['ref/styles/ui.css',Buffer.from(css)]]));}
it('从已审相对 CSS 构建 CSP 精确受限的文档，不把文件名或源链接带入输出',()=>{
  const result=task(main,good);expect(result).toMatchObject({styleSource:'ref/styles/ui.css',measured:false});
  expect(result?.document.toString()).toContain('h2{font-size:24px;padding-left:10px;}');
  expect(result?.document.toString()).toContain("style-src 'sha256-");expect(result?.document.toString()).not.toContain('href=');
});
it('路径、未知声明、可加载外部内容和多余结构不进入任务',()=>{
  for(const css of [good+'p{color:red;}',good+'@import "remote";','h2{padding-left:1px;padding-left:4px;}'])expect(task(main,css)).toBeNull();
  for(const html of [main.replace('styles/','../'),main+'<img src="x">',main.replace('styles/ui.css','missing.css')])expect(task(html,good)).toBeNull();
});
