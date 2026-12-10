import {createServer} from 'node:http';

/** @typedef {{id:string,title:string,quantity:number,status:'pending'|'approved'}} Item */
const css='*{box-sizing:border-box}body{margin:0;background:#f2f5f2;color:#20342c;font:16px/1.55 system-ui,sans-serif}main{max-width:64rem;margin:auto;padding:clamp(1rem,4vw,3rem);min-width:0}header,article,section{background:#fff;border:1px solid #bacbc0;border-radius:.75rem;padding:1rem;margin-bottom:1rem;min-width:0}h1,h2,p{margin:0 0 .6rem;overflow-wrap:anywhere}nav,form,article{display:flex;gap:.75rem;flex-wrap:wrap;align-items:center}article>div{flex:1 1 18rem;min-width:0}label{display:block}input,select,button,a{font:inherit;max-width:100%}input,select,button{border:1px solid #61776a;border-radius:.4rem;padding:.55rem}button{background:#234f3a;color:#fff;cursor:pointer}a{color:#235d3e}form.create{display:grid;max-width:32rem}form.create input{width:100%}button:focus-visible,a:focus-visible{outline:3px solid #ac5414;outline-offset:2px}@media(max-width:36rem){article{display:grid;grid-template-columns:minmax(0,1fr)}nav{align-items:flex-start}}';
const headers={'content-type':'text/html; charset=utf-8','cache-control':'no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff','content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"};
/** 只渲染固定结构；申请事项须先满足允许字符范围。 @param {string} h @param {string} content */
function html(h,content){return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+h+' · 办公物料申请台</title><style>'+css+'</style></head><body><main><header><p>办公室 · 物料服务</p><h1>'+h+'</h1><nav aria-label="申请导航"><a href="/requests">申请列表</a><a href="/requests/new">新建申请</a></nav></header>'+content+'</main></body></html>';}
const newForm='<section><form class="create" method="post" action="/requests"><label for="title">申请事项</label><input id="title" name="title" required minlength="2" maxlength="40"><label for="qty">申请数量</label><input id="qty" name="quantity" type="text" inputmode="numeric" required pattern="[1-9][0-9]?"><button>提交申请</button></form></section>';
/** @param {Item[]} items @param {string} status */
function list(items,status){
  const shown=items.filter(i=>status==='all'||i.status===status);
  const options=[['all','全部'],['pending','待处理'],['approved','已批准']].map(([v,label])=>'<option value="'+v+'"'+(v===status?' selected':'')+'>'+label+'</option>').join('');
  const cards=shown.map(i=>'<article aria-label="申请 '+i.id+'"><div><h2>'+i.title+'</h2><p>编号：'+i.id+'</p><p>数量：'+i.quantity+'</p><p>状态：'+(i.status==='pending'?'待处理':'已批准')+'</p></div>'+(i.status==='pending'?'<form method="post" action="/requests/approve"><input type="hidden" name="id" value="'+i.id+'"><button>批准申请</button></form>':'')+'</article>').join('');
  return html('申请列表','<section><form method="get" action="/requests"><label for="scope">状态</label><select name="status" id="scope">'+options+'</select><button>筛选</button></form></section>'+(cards||'<p role="status">暂无符合条件的申请</p>'));
}
/** @param {number} status @param {string} body @param {Record<string,string>} [extra] */
const reply=(status,body,extra={})=>({status,headers:{...headers,...extra},body});
/** @param {URLSearchParams} form @param {string[]} keys */
const exact=(form,keys)=>[...form].length===keys.length&&keys.every(k=>form.getAll(k).length===1);
/** @param {number} port */
function originFor(port){if(!Number.isInteger(port)||port<1024||port>65535)throw Error('须显式选择回环端口');return 'http://127.0.0.1:'+port;}
/** 新实例即复位；不公开网络重置、导入或故障控制端点。 @param {number} port */
export function createRequestApp(port){
  const origin=originFor(port),host=new URL(origin).host;
  /** @type {Item[]} */ const items=[];
  /** @param {{method:string,path:string,host:string,origin?:string|undefined,site?:string|undefined,type?:string|undefined,body?:string}} request */
  return function handle(request){
    const {method,path,body=''}=request;
    if(request.host!==host||(request.origin!==undefined&&request.origin!==origin)||(request.site!==undefined&&!['none','same-origin'].includes(request.site)))return reply(403,'拒绝来源');
    if(path.length>256||!/^\/requests(?:\/new|\/approve)?(?:\?status=(?:all|approved|pending))?$/.test(path)||/[\r\n]/.test(path))return reply(404,'没有此页面');
    if(method==='GET'&&!body){
      if(path==='/requests/new')return reply(200,html('新建申请',newForm));
      if(path==='/requests'||path.startsWith('/requests?'))return reply(200,list(items,new URL(path,origin).searchParams.get('status')??'all'));
    }
    if(method!=='POST'||!['/requests','/requests/approve'].includes(path))return reply(405,'方法不支持');
    if(request.origin!==origin||request.type!=='application/x-www-form-urlencoded')return reply(403,'拒绝来源或表单格式');
    if(Buffer.byteLength(body)>2048)return reply(413,'内容过长');
    const f=new URLSearchParams(body);
    if(path==='/requests'){
      const title=(f.get('title')??'').trim(),q=f.get('quantity')??'';
      if(!exact(f,['title','quantity'])||!/^[\p{Script=Han}a-zA-Z0-9 -]{2,40}$/u.test(title)||!/^[1-9][0-9]?$/.test(q)||q!==q.trim())return reply(422,html('新建申请','<p role="alert">请检查申请事项和数量，数量须为 1 至 99 的整数。</p>'+newForm));
      if(items.length>=32)return reply(409,html('新建申请','<p role="alert">申请已达容量上限。</p>'));
      items.unshift({id:'REQ-'+String(items.length+1).padStart(3,'0'),title,quantity:Number(q),status:'pending'});
    }else{
      if(!exact(f,['id']))return reply(400,'无效表单');
      const entry=items.find(i=>i.id===f.get('id'));
      if(!entry)return reply(404,'申请不存在');
      if(entry.status!=='pending')return reply(409,'申请已经批准');
      entry.status='approved';
    }
    return reply(303,'',{location:'/requests'});
  };
}

/** 仅由已经独立获批的本机监督器显式调用。导入与创建处理器均不会监听。 @param {number} port */
export function startRequestFixture(port){
  const handle=createRequestApp(port);
  const server=createServer({requestTimeout:4000,headersTimeout:4000,maxHeaderSize:4096},(req,res)=>{
    /** @type {Buffer[]} */const chunks=[];let size=0;
    req.on('error',()=>res.destroy());
    req.on('data', (/** @type {Buffer} */ chunk)=>{size+=chunk.length;if(size<=2048)chunks.push(chunk);else req.destroy();});
    req.on('end',()=>{
      const result=handle({method:req.method??'',path:req.url??'',host:req.headers.host??'',origin:req.headers.origin??undefined,
        site:typeof req.headers['sec-fetch-site']==='string'?req.headers['sec-fetch-site']:undefined,type:req.headers['content-type']??undefined,body:Buffer.concat(chunks).toString('utf8')});
      res.writeHead(result.status,result.headers);res.end(result.body);
    });
  });
  server.maxConnections=4;
  return server.listen(port,'127.0.0.1');
}
