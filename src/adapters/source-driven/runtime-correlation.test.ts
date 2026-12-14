import { expect, it } from 'vitest';
import { analyzeSources } from './index.js';
import { correlateRuntime } from './runtime-correlation.js';

const vue = {path:'Form.vue',content:'<template><button @click="save(123)" data-testid="confirm"/></template>\n<script setup>function save(){}</script>'};
const react = {path:'Page.tsx',content:'const load=()=>{}; const page=<button data-testid="open" onMouseEnter={load}/>'};
const {files} = analyzeSources([vue,react]);
const button = {node:1,tag:'button',role:'button',visible:true,enabled:true,listeners:[],delegated:['click'],cssHover:false,appeared:false};
const runtime = {version:2,controls:[button,{...button,node:2,listeners:['mouseenter'],appeared:true}],resources:[],sourceMapCount:0};
const keys = [{node:1,testid:'confirm'},{node:2,testid:'open'}];

it('关联同标签上的 Vue 与 TSX 方法，冒泡信号不是直接监听或授权',()=>{
  const result = correlateRuntime(files,runtime,keys);
  expect(result).toMatchObject({formalReady:false,expectations:[],controls:[
    {node:1,status:'candidate',handlers:[{handler:'save',localMethodLine:2,signal:'delegated-uncertain'}]},
    {node:2,status:'candidate',appeared:true,handlers:[{handler:'load',localMethodLine:1,signal:'direct-event'}]},
  ]});
  expect(JSON.stringify(result)).not.toMatch(/confirm|123|open/);
});
it('重复源键、运行时键、缺失映射与未知键不推断',()=>{
  const dup = analyzeSources([vue,{...vue,path:'Copy.vue'}]).files;
  expect(correlateRuntime(dup,runtime,keys).controls.map(c=>c.status)).toEqual(['ambiguous','unmatched']);
  expect(correlateRuntime(files,runtime,[keys[0],{node:2,testid:'confirm'}]).controls.map(c=>c.status)).toEqual(['ambiguous','ambiguous']);
  expect(correlateRuntime(files,runtime,[]).controls[0]?.status).toBe('unmapped');
});
it('拒绝动态覆盖、额外值、重复节点和投影外引用',()=>{
  const unsafe = analyzeSources([{...vue,content:vue.content.replace('<button','<button v-bind="attrs"')},
    {...react,content:react.content.replace('<button','<button {...props}')}]);
  expect(correlateRuntime(unsafe.files,runtime,keys).controls.map(c=>c.status)).toEqual(['unmatched','unmatched']);
  for (const input of [[keys[0],keys[0]],[{...keys[0],node:3}],[{...keys[0],value:'bad'}],[{node:1,testid:'/url'}]]) {
    expect(()=>correlateRuntime(files,runtime,input)).toThrow();
  }
  expect(()=>correlateRuntime(files,{...runtime,body:'bad'},keys)).toThrow();
});

it('箭头调用不会带出参数，同行多个控件不串联；标签不符时不建立候选',()=>{
  const source = analyzeSources([{path:'Action.tsx',content:
    'const page=<><button data-testid="confirm" onClick={()=>run("private")}/><input data-testid="open" onBlur={clear}/></>'}]);
  const result = correlateRuntime(source.files,runtime,keys);
  expect(result.controls).toMatchObject([
    {status:'candidate',handlers:[{handler:'run',localMethodLine:null}]},{status:'tag-mismatch'},
  ]);
  expect(JSON.stringify([source,result])).not.toContain('private');
});
