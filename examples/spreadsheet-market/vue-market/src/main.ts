import {computed,createApp,h,onMounted,onUnmounted,ref} from 'vue';
import './style.css';

type Expert={id:string;name:string;domain:string;description:string;installed:boolean;selectionLabel:string};
const tabs=['目录','已收藏'] as const;
const button=(name:string,fn:()=>void,extra:Record<string,unknown>={})=>h('button',{type:'button',onClick:fn,...extra},name);

createApp({setup(){
  const market=ref(location.pathname==='/market'), items=ref<Expert[]>([]), phase=ref<'idle'|'loading'|'ready'|'error'>('idle');
  const tab=ref<string>('目录'), term=ref(''), group=ref('全部'), page=ref(1), detail=ref<Expert|null>(null), chosen=ref('');
  const filtered=computed(()=>items.value.filter(item=>(tab.value!=='已收藏'||item.installed)&&(group.value==='全部'||item.domain===group.value)&&
    [item.name,item.description,item.domain].some(value=>value.includes(term.value.trim()))));
  const pages=computed(()=>Math.max(1,Math.ceil(filtered.value.length/2)));
  async function load(){
    if(phase.value==='loading')return;phase.value='loading';
    try{
      const response=await fetch('/api/experts',{credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store'});
      if(!response.ok)throw new Error('目录暂不可用');
      const payload:unknown=await response.json();
      if(!Array.isArray(payload)||!payload.every((x:unknown)=>{if(!x||typeof x!=='object')return false;const v=x as Record<string,unknown>;return ['id','name','domain','description','selectionLabel'].every(k=>typeof v[k]==='string')&&typeof v.installed==='boolean';}))throw new Error('目录格式不符');
      items.value=payload as Expert[];phase.value='ready';
    }catch{phase.value='error';}
  }
  function open(){if(!market.value)history.pushState(null,'','/market');market.value=true;if(phase.value!=='ready')void load();}
  function navigation(){market.value=location.pathname==='/market';detail.value=null;if(market.value&&phase.value==='idle')void load();}
  function select(item:Expert){chosen.value=item.selectionLabel;detail.value=null;}
  onMounted(()=>{addEventListener('popstate',navigation);navigation();});
  onUnmounted(()=>removeEventListener('popstate',navigation));
  return ()=>h('div',{class:'shell'},[
    h('aside',{'aria-label':'侧边栏'},[h('strong','北岸工作台'),button('打开示例目录',open)]),
    h('main',[
      market.value?h('section',{'aria-label':'示例目录'},[
        h('h1','示例目录'),h('div',{class:'banner','data-testid':'market-banner'},'为任务选择合适的助手'),
        h('nav',{'aria-label':'目录视图'},tabs.map(t=>button(t,()=>{tab.value=t;page.value=1;},{'aria-pressed':t===tab.value}))),
        h('div',{class:'filters'},[
          h('label',['搜索',h('input',{type:'search',maxlength:50,value:term.value,onInput:(e:Event)=>{term.value=(e.target as HTMLInputElement).value.slice(0,50);page.value=1;}})]),
          h('label',['领域',h('select',{value:group.value,onChange:(e:Event)=>{group.value=(e.target as HTMLSelectElement).value;page.value=1;}},
            ['全部','办公','技术'].map(s=>h('option',{value:s},s)))])]),
        phase.value==='error'?h('div',{role:'alert'},['读取失败',button('重试',()=>void load())]):null,
        phase.value==='loading'?h('p',{role:'status'},'加载中'):null,
        phase.value==='ready'&&!filtered.value.length?h('p',{role:'status','data-testid':'empty-state'},'未找到匹配的助手'):null,
        h('div',{class:'cards'},filtered.value.slice((page.value-1)*2,page.value*2).map(item=>h('article',{key:item.id,'aria-label':item.name},[
          h('h2',item.name),h('p',item.description),h('small',item.domain),h('div',{class:'actions'},[
            button('查看'+item.name+'详情',()=>{detail.value=item;}),button('选中'+item.name,()=>select(item))])
        ]))),
        h('nav',{'aria-label':'分页'},[button('上一页',()=>{page.value--;},{disabled:page.value===1}),h('span',page.value+' / '+pages.value),
          button('下一页',()=>{page.value++;},{disabled:page.value>=pages.value})])
      ]):h('h1','合成工作台'),
      h('label',{class:'composer'},['输入框',h('input',{readonly:true,value:chosen.value,'data-testid':'selection'})]),
      detail.value?h('div',{role:'dialog','aria-modal':'true','aria-label':'助手详情'},[h('h2',detail.value.name),h('p',detail.value.description),
        button('关闭详情',()=>{detail.value=null;})]):null
    ])]);
}}).mount('#app');
