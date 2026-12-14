import { expect,it } from 'vitest';
import { analyzeSources } from './index.js';
import { buildSourceGraph } from './graph.js';

it('TSX 导入、事件、组件、状态与表单规则指向明确提供的文件',()=>{
  const {files}=analyzeSources([
    {path:'src/form.tsx',content:'import {submit as save} from "@/api";import Form from "~/Form.vue";export function Screen(){useState();save();return <Form required onClick={save} />}'},
    {path:'src/api.ts',content:'export function submit(){fetch("/submit")}'},
    {path:'views/Form.vue',content:'<template><input :required="on" maxlength="20" @blur="check" /></template><script setup>function check(){}</script>'},
  ]);
  const graph=buildSourceGraph(files,{'@':'src','~':'views'});
  expect(graph.edges.map(e=>[e.kind,e.to,e.symbol])).toEqual(expect.arrayContaining([
    ['call','src/api.ts','save'],['component','views/Form.vue','Form'],['event','src/api.ts','save'],['event','views/Form.vue','check'],
  ]));
  expect(files[0]!.facts.map(f=>f.kind)).toEqual(expect.arrayContaining(['rule','store','import-alias']));
  expect(files[2]!.facts.filter(f=>f.kind==='rule').map(f=>f.name)).toEqual(['required','maxlength']);
  expect(graph.formalReady).toBe(false);
});

it('别名必须显式提供且局限相对路径，歧义不得任选',()=>{
  const {files}=analyzeSources([
    {path:'a.ts',content:'import { save } from "@/save";save()'},
    {path:'src/save.ts',content:''},{path:'src/save.js',content:''},
  ]);
  expect(buildSourceGraph(files).unresolved).toContain('a.ts');
  expect(buildSourceGraph(files,{'@':'src'}).edges).toEqual([]);
  for(const value of ['../src','/tmp','src/../../lib','node_modules','']) {
    expect(()=>buildSourceGraph(files,{'@':value})).toThrow();
  }
});

it('Vue 只关联直接调用，不保存参数，也不误读普通文案',()=>{
  const result=analyzeSources([{path:'Form.vue',content:`<template><button title="文案 @blur='fake' required" @click.prevent="save('PRIVATE')"></button></template>`}]);
  expect(result.files[0]!.facts).toEqual([{kind:'event',name:'click',owner:'save',line:1}]);
  expect(JSON.stringify(result)).not.toContain('PRIVATE');
});
