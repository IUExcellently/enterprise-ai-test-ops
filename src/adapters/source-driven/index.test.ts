import { expect, it } from 'vitest';
import { analyzeSources } from './index.js';

it('串联静态路由、事件、方法、API、状态和规则，不执行项目或派生预期', () => {
  const graph = analyzeSources([{path:'src/Page.vue',content:
    '<template><MyButton @click.prevent="save"/></template>\n<script setup lang="ts">\n' +
    'import Page from "./Page.vue"; const route={path:"/book",component:Page};\n' +
    'const save=()=>submit(); function submit(){useBookStore();fetch("/books")}\n' +
    'const rules={required:true};throw Error("must not execute")</script>'}]);
  expect(graph.files[0]?.dependencies).toEqual(['./Page.vue']);
  const facts = graph.files[0]!.facts.map(f => [f.kind,f.name,f.owner,f.line]);
  expect(facts).toEqual(expect.arrayContaining([
    ['route','/book','',3],['component','MyButton','',1],['event','click','save',1],
    ['call','submit','save',4],['api','/books','submit',4],['store','useBookStore','submit',4],['rule','required','',5],
  ]));
  expect(JSON.stringify(graph)).not.toContain('must not execute');
});

it('不回显请求参数、外域、动态表达式及无效语法', () => {
  const graph = analyzeSources([
    {path:'a.js',content:'fetch("/book?key=SECRET"); import("https://SECRET"); el.addEventListener("blur",check)'},
    {path:'b.ts',content:'const broken = ;'},
  ]);
  expect(JSON.stringify(graph)).not.toContain('SECRET');
  expect(graph.files[0]?.unresolved).toContain('dynamic-api');
  expect(graph.files[0]?.facts).toContainEqual({kind:'event',name:'blur',owner:'check',line:1});
  expect(graph.files[1]?.unresolved).toContain('syntax-error');
});

it('拒绝重复、越界与超预算输入', () => {
  const f = {path:'a.js',content:''};
  expect(() => analyzeSources([f,f])).toThrow();
  expect(() => analyzeSources([{...f,path:'../a.ts'}])).toThrow();
  expect(() => analyzeSources([{...f,content:'a'.repeat(262145)}])).toThrow();
});
