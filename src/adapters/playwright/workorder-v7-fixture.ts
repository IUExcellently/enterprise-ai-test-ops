import {createHash} from 'node:crypto';
import type {DispatchMode} from './dispatch-fixture.js';
/** 完全离线的第一方工单。故障只破坏独立的详情标记；不入站、不提交表单、不涉及账号。 */
export function workorderV7Bytes(mode:DispatchMode){
  if(!['normal','fault','recovery'].includes(mode))throw Error('workorder-fixture-mode');
  const script="const e=id=>document.getElementById(id);e('menu').onclick=()=>{e('home').hidden=true;e('list').hidden=false};e('tab').onclick=()=>{e('list').hidden=true;e('pending').hidden=false};e('detail').onclick=()=>{e('pending').hidden=true;e('item').hidden="+String(mode==='fault')+"};";
  const hash=createHash('sha256').update(script).digest('base64');
  return Buffer.from('<!doctype html><meta charset=utf-8><meta http-equiv="Content-Security-Policy" content="default-src \'none\';script-src \'sha256-'+hash+'\';base-uri \'none\';form-action \'none\'"><main><section id="home" aria-label="起始页"><button id="menu">工单菜单</button></section><section id="list" aria-label="工单列表" hidden><div role="tablist"><button id="tab" role="tab">待办工单</button></div></section><section id="pending" aria-label="待办列表" hidden><button id="detail">工单甲详情</button></section><section id="item" aria-label="工单详情" hidden>合成工单甲</section></main><script>'+script+'</script>');
}
