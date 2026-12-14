import { expect, it } from 'vitest';
import { analyzeSources } from './index.js';
import { buildSourceGraph } from './graph.js';

it('Vue 异步组件、双向绑定与自定义事件经具名跨文件调用关联候选接口', () => {
  const {files} = analyzeSources([
    {path:'Page.vue',content:`<template><Editor v-model:title="form.title" :busy="loading" @confirm="save"/></template>
      <script setup>import {send as save} from './actions';const Editor=defineAsyncComponent(()=>import('./Editor.vue'))</script>`},
    {path:'Editor.vue',content:'<script setup lang="ts">defineProps<{title:string}>();defineEmits(["confirm"])</script>'},
    {path:'actions.ts',content:'import {write} from "./api";export function send(){write()}'},
    {path:'api.ts',content:'export const write=()=>fetch("/book",{method:"post",body:"PRIVATE"})'},
  ]);
  expect(files[0]!.facts.map(f=>f.kind)).toEqual(expect.arrayContaining(['model','callback','prop','async-component']));
  expect(files[1]!.facts.map(f=>f.kind)).toEqual(expect.arrayContaining(['prop','emit']));
  expect(buildSourceGraph(files).edges).toContainEqual({kind:'event-api-candidate',from:'Page.vue',to:'api.ts',symbol:'confirm → POST /book',line:1});
  expect(JSON.stringify(files)).not.toContain('PRIVATE');
});

it('JSX 自定义回调、递归环和动态请求方法不能产生虚假 GET', () => {
  const {files} = analyzeSources([{path:'Page.tsx',content:'function save(){ save();fetch("/book",{...options}) } const view=<Modal onConfirm={save} title="PRIVATE"/>'}]);
  expect(files[0]!.facts.map(f=>f.kind)).toEqual(expect.arrayContaining(['callback','prop']));
  expect(files[0]!.unresolved).toContain('dynamic-api-method');
  expect(buildSourceGraph(files).edges.some(e=>e.kind==='event-api-candidate')).toBe(false);
  expect(JSON.stringify(files)).not.toContain('PRIVATE');
});

it('不将迟延回调的接口或非导出同名函数归给外层事件', () => {
  const {files} = analyzeSources([
    {path:'Page.tsx',content:'import {send} from "./actions"; function save(){register(()=>fetch("/later")); send()} const view=<button onClick={save}/>'},
    {path:'actions.ts',content:'function send(){fetch("/private")}'},
  ]);
  expect(files[0]!.unresolved).toContain('indirect-callback');
  expect(buildSourceGraph(files).edges.some(e=>e.kind==='event-api-candidate')).toBe(false);
});
