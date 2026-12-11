// 仅安装经操作人独立钉住的本地候选包；不构建、不启动浏览器、不调用模型或正式业务。
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,statSync,writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename,dirname,join,resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { installedPackages } from './lib/install-harness.mjs';
import { hashTree } from './lib/dist-check.mjs';

const options={release:{type:'string'},sha256:{type:'string'},commit:{type:'string'},previous:{type:'string'},
  'previous-sha256':{type:'string'},'previous-commit':{type:'string'},'allow-public-deps':{type:'boolean'},help:{type:'boolean'}} ;
const usage='用法：node scripts/verify-frozen-consumer.mjs --release <候选目录> --sha256 <独立摘要> --commit <完整 SHA> [--previous <旧目录> --previous-sha256 <旧摘要> --previous-commit <旧 SHA>] [--allow-public-deps]';
/** @param {unknown} value @param {string} reason @returns {asserts value} */
function check(value,reason){if(!value)throw Error(reason);}
/** @param {unknown} raw @returns {Record<string,unknown>} */
function obj(raw){check(raw!==null&&typeof raw==='object'&&!Array.isArray(raw),'清单结构无效');return /** @type {Record<string,unknown>} */(raw);}
/** @param {string} path @param {number} limit */
function data(path,limit){
  const st=lstatSync(path);
  check(st.isFile()&&st.nlink===1&&st.size>0&&st.size<=limit&&realpathSync(path)===path,'制品文件不是限额内的独立普通文件');
  const bytes=readFileSync(path);check(bytes.length===st.size,'读取制品期间内容已变化');return bytes;
}
/** @param {string} raw @param {string} pin @param {string} commit */
function select(raw,pin,commit){
  check(/^[0-9a-f]{64}$/.test(pin)&&/^[0-9a-f]{40}$/.test(commit),'必须提供独立的完整制品及来源摘要');
  const root=realpathSync(resolve(raw)), json=obj(/** @type {unknown} */(JSON.parse(data(join(root,'release-manifest.json'),2**20).toString())));
  const art=obj(json.artifact), ver=json.version, file=art.file;
  check(json.schemaVersion===1&&obj(json.source).commit===commit&&typeof ver==='string'&&/^\d+\.\d+\.\d+(?:-(?:alpha|beta|rc)\.\d+)?$/.test(ver),'版本或来源提交不一致');
  check(typeof file==='string'&&file==='ai-testops-'+ver+'.tgz'&&art.sha256===pin,'文件名或清单摘要不一致');
  const bytes=data(join(root,file),64*2**20);
  check(bytes.length===art.size&&createHash('sha256').update(bytes).digest('hex')===pin&&
    'sha512-'+createHash('sha512').update(bytes).digest('base64')===art.integrity,'候选制品字节、大小或完整性不符');
  check(data(join(root,'SHA256SUMS'),512).toString()===pin+'  '+file+'\n','SHA256SUMS 不一致');
  check(Array.isArray(json.runtimeDependencyBaseline)&&json.runtimeDependencyBaseline.length<=64&&Array.isArray(json.files)&&json.files.length>0&&json.files.length<=4000,'清单容量不符');
  const allowed=new Set(['ajv','ajv-formats','fast-deep-equal','fast-uri','json-schema-traverse','require-from-string','yaml','playwright-core']);
  const deps=json.runtimeDependencyBaseline.map((/** @type {unknown} */entry)=>{
    const {path,version,integrity}=obj(entry);
    check(typeof path==='string'&&typeof version==='string'&&/^\d+\.\d+\.\d+$/.test(version)&&typeof integrity==='string'&&/^sha512-[A-Za-z0-9+/]{86}==$/.test(integrity),'依赖清单不符合约束');
    const name=path.replace(/^node_modules\//,'');check(path==='node_modules/'+name&&allowed.has(name),'不支持此依赖布局或外部依赖名称');
    return {name,version,integrity};
  });
  check(new Set(deps.map(x=>x.name)).size===deps.length,'依赖重复');
  const files=json.files.map((/** @type {unknown} */entry)=>{
    const {path,size}=obj(entry);check(typeof path==='string'&&path.length>0&&!path.includes('\\')&&
      path.split('/').every(x=>x&&x!=='.'&&x!=='..'&&x!=='node_modules')&&typeof size==='number'&&Number.isSafeInteger(size)&&size>=0,'文件清单无效');
    return {path,size};
  });
  check(new Set(files.map(x=>x.path)).size===files.length,'文件清单重复');
  return {bytes,ver,file,commit,sha256:pin,deps,files};
}

/** 当前发行策略只使用数字版本与 alpha、beta、rc 数字预发布号。 */
/** @param {string} a @param {string} b */
function isOlder(a,b){
  /** @param {string} version */
  const tuple=(version)=>{
    const [base,pre]=version.split('-'),[tag,num]=(pre??'').split('.');
    return [...(base??'').split('.').map(v=>BigInt(v)), BigInt(tag==='alpha'?0:tag==='beta'?1:tag==='rc'?2:3),BigInt(num??0)];
  };
  const left=tuple(a),right=tuple(b);
  for(let i=0;i<left.length;i++){const x=left[i],y=right[i];if(x!==undefined&&y!==undefined&&x!==y)return x<y;}
  return false;
}

try{
  const a=parseArgs({options:/** @type {{release:{type:'string'},sha256:{type:'string'},commit:{type:'string'},previous:{type:'string'},'previous-sha256':{type:'string'},'previous-commit':{type:'string'},'allow-public-deps':{type:'boolean'},help:{type:'boolean'}}} */(options)}).values;
  if(a.help){console.log(usage);process.exit(0);}
  check(a.release&&a.sha256&&a.commit,usage);
  check(process.platform!=='win32','尚未验证 Windows 安装器路径；不得计作通过');
  const cur=select(a.release,a.sha256,a.commit);
  const old=a.previous&&a['previous-sha256']&&a['previous-commit']?select(a.previous,a['previous-sha256'],a['previous-commit']):undefined;
  check(old||(!a.previous&&!a['previous-sha256']&&!a['previous-commit']),'旧制品参数必须完整');
  check(!old||(isOlder(old.ver,cur.ver)&&old.sha256!==cur.sha256&&old.commit!==cur.commit),'升级及回滚需要不同版本、制品及来源');
  const root=realpathSync(mkdtempSync(join(tmpdir(),'testops-frozen-consumer-')));
  try{
    const home=join(root,'home'), project=join(root,'business'),prefix=join(root,'prefix'),cache=join(root,'cache'),temp=join(root,'tmp');
    for(const p of [home,project,prefix,cache,temp])mkdirSync(p,{mode:0o700});
    const npmrc=join(home,'.npmrc');
    writeFileSync(npmrc,'audit=false\n',{mode:0o600});
    writeFileSync(join(project,'package.json'),'{"name":"local-business","private":true}\n');
    for(const [leaf,content] of Object.entries({
      'assets/case.json':'{"case":"保留合成用例"}','runs/previous/result.json':'{"state":"not-run"}',
      'reports/history.html':'<p>仅用于验证原样保留的合成历史报告</p>',
    })){
      const path=join(project,'.testops',leaf);mkdirSync(dirname(path),{recursive:true,mode:0o700});writeFileSync(path,content);
    }
    const fingerprint=()=>JSON.stringify([...hashTree(project)].sort())+readFileSync(npmrc,'utf8');
    const baseline=fingerprint();
    const env={HOME:home,PATH:[dirname(process.execPath),'/usr/bin','/bin'].join(':'),TMPDIR:temp,
      npm_config_userconfig:npmrc,npm_config_globalconfig:join(root,'global.npmrc'),npm_config_registry:'https://registry.npmjs.org/',
      npm_config_cache:cache,npm_config_prefix:prefix,npm_config_fund:'false',npm_config_audit:'false',npm_config_update_notifier:'false',
      npm_config_fetch_retries:'0',npm_config_fetch_timeout:'20000',npm_config_ignore_scripts:'true'};
    const npmEntry=realpathSync(join(dirname(process.execPath),'npm'));
    check(basename(npmEntry)==='npm-cli.js','未找到与 Node 同前缀的可信 npm-cli.js');
    /** @param {string} entry @param {string[]} args @param {string} [cwd] */
    function invoke(entry,args,cwd=project){
      const r=spawnSync(process.execPath,[entry,...args],{cwd,env,encoding:'utf8',timeout:90000,maxBuffer:4*2**20});
      check(r.status===0,'命令失败：'+basename(entry)+' '+String(args[0])+'（'+String(r.status)+'）');return r.stdout.trim();
    }
    const all=old?[old,cur]:[cur];
    // 固定标识与字节，npm 只读私有副本；清单中的包名不能任意触发外部请求。
    for(const p of all)writeFileSync(join(root,p.file),p.bytes,{flag:'wx',mode:0o600});
    const deps=[...new Map(all.flatMap(p=>p.deps.map(d=>[d.name+'@'+d.version,d]))).values()];
    check(!deps.length||a['allow-public-deps'],'冷缓存缺少运行时依赖；仅明确允许读取固定公共 npm 依赖时传 --allow-public-deps');
    for(const d of deps){
      const spec=d.name+'@'+d.version;
      // 元数据复核使用单独缓存，首次消费者安装依旧从空缓存开始。
      const metadata=obj(/** @type {unknown} */(JSON.parse(invoke(npmEntry,['view',spec,'dist','--json','--cache',join(root,'metadata-cache')]))));
      check(metadata.integrity===d.integrity && metadata.tarball==='https://registry.npmjs.org/'+d.name+'/-/'+d.name+'-'+d.version+'.tgz','公共依赖来源或完整性与候选清单不符');
    }
    /** @type {{stage:string,version:string,sha256:string,commit:string}[]} */
    const stages=[];
    /** @type {{stage:string,version:string,manual:string,doctor:string,setup:string,fixture:string,scope:string}[]} */
    const productChecks=[];
    /** @param {typeof cur} pack @param {string} stage */
    function install(pack,stage){
      const cold=stage==='clean';
      if(cold)check(!existsSync(join(cache,'_cacache')),'首次安装的消费者缓存不是空的');
      invoke(npmEntry,['install','--global',cold && pack.deps.length?'--prefer-online':'--offline','--ignore-scripts',join(root,pack.file)]);
      for(const d of pack.deps){
        const expected=Buffer.from(d.integrity.slice(7),'base64').toString('hex');
        const content=join(cache,'_cacache/content-v2/sha512',expected.slice(0,2),expected.slice(2,4),expected.slice(4));
        check(existsSync(content)&&createHash('sha512').update(readFileSync(content)).digest('hex')===expected,'实际获取的运行时依赖制品不匹配');
      }
      const pkg=join(prefix,'lib/node_modules/ai-testops'),cli=join(prefix,'bin/testops');
      check(realpathSync(cli).startsWith(realpathSync(pkg)+'/')&&invoke(cli,['--version'])===pack.ver,'安装后二进制或版本不符');
      check(JSON.stringify(installedPackages(join(pkg,'node_modules')))===JSON.stringify(pack.deps.map(d=>d.name+'@'+d.version).sort()),'安装依赖闭包不符');
      const files=[...hashTree(pkg).keys()].filter(x=>!x.startsWith('node_modules/')).sort();
      check(JSON.stringify(files)===JSON.stringify(pack.files.map(f=>f.path).sort())&&pack.files.every(f=>statSync(join(pkg,f.path)).size===f.size),'安装文件清单或大小不匹配');
      if(!isOlder(pack.ver,'0.2.0-alpha.4')){
        const consumer=join(root,'consumer-'+stage);mkdirSync(consumer,{mode:0o700});
        const manual=data(join(pkg,'contracts/table-consumer.md'),256*1024).toString('utf8');
        check(manual.includes('table-core-consumer')&&manual.includes('--fixture'),'安装版消费者操作手册缺失或不完整');
        const setupArgs=['setup','--project',consumer,'--profile','core','--tool','qoder','--json'];
        const parse=(/** @type {string[]} */ args)=>obj(/** @type {unknown} */(JSON.parse(invoke(cli,args,consumer))));
        check(parse(setupArgs).ok===true && !existsSync(join(consumer,'.testops')),'setup 预演异常或有副作用');
        check(parse([...setupArgs,'--apply']).ok===true,'安装后独立项目 setup 失败');
        const skill=data(join(consumer,'.qoder/skills/testops-web-sit/SKILL.md'),2**20);
        check(skill.equals(data(join(pkg,'skills/testops-web-sit/SKILL.md'),2**20)),'项目 Skill 与安装包不一致');
        const snapshot=JSON.stringify([...hashTree(consumer)].sort());
        check(parse([...setupArgs,'--apply']).ok===true,'重复 setup 失败');
        const doctor=parse(['doctor','--project',consumer,'--profile','core','--json']);
        check(doctor.ok===true&&Array.isArray(doctor.checks)&&doctor.checks.some((/** @type {unknown} */ c)=>obj(c).id==='project'&&obj(c).status==='ready'),'核心诊断未确认项目就绪');
        const fixture=parse(['table-core-consumer','--fixture']);
        check(fixture.reportVersion===1&&fixture.fixture==='fixed-table-market'&&fixture.authorization==='not-granted'&&
          Array.isArray(fixture.fixtureDigests)&&fixture.fixtureDigests.length===3&&new Set(fixture.fixtureDigests).size===3&&
          fixture.fixtureDigests.every(d=>typeof d==='string'&&/^sha256:[0-9a-f]{64}$/u.test(d))&&
          Array.isArray(fixture.allowedAssets)&&fixture.allowedAssets.length>=2&&fixture.allowedAssets.length<=12,'夹具身份、轮次摘要或未授权状态不符');
        const routes=fixture.allowedAssets.map((/** @type {unknown} */ v)=>{
          const asset=obj(v);
          check(typeof asset.path==='string'&&/^\/(?:assets\/index-[A-Za-z0-9_-]+\.(?:js|css))?$/u.test(asset.path)&&
            typeof asset.sha256==='string'&&/^[0-9a-f]{64}$/u.test(asset.sha256),'夹具路由或资源摘要不符');
          return asset.path;
        });
        check(routes.includes('/')&&new Set(routes).size===routes.length&&snapshot===JSON.stringify([...hashTree(consumer)].sort()),'缺少根资源、重复路由或只读命令改写消费者项目');
        productChecks.push({stage,version:pack.ver,manual:'present',doctor:'core-ready',setup:'qoder-skill-installed-idempotent',
          fixture:'verified-shape',scope:'offline-no-browser-no-model'});
      }
      check(fingerprint()===baseline,'消费者文件或配置发生非预期变化');
      stages.push({stage,version:pack.ver,sha256:pack.sha256,commit:pack.commit});
    }
    install(cur,'clean');install(cur,'repeat');
    const remove=()=>{invoke(npmEntry,['uninstall','--global','--offline','--ignore-scripts','ai-testops']);
      check(!existsSync(join(prefix,'bin/testops'))&&!existsSync(join(prefix,'lib/node_modules/ai-testops'))&&fingerprint()===baseline,'卸载残留或误改业务文件');};
    remove();
    if(old){
      for(const d of old.deps)if(!cur.deps.some(c=>c.name===d.name&&c.version===d.version))
        invoke(npmEntry,['cache','add',d.name+'@'+d.version]);
      install(old,'old-baseline');install(cur,'upgrade');install(old,'rollback');remove();}
    console.log(JSON.stringify({status:'passed',platform:process.platform,arch:process.arch,node:process.version,
      npm:invoke(npmEntry,['--version']),cacheInitiallyEmpty:true,populatedPublicDependencyVersions:deps.length,installMode:'cold-local-tarball-then-offline-repeat-upgrade-rollback',
      stages,productChecks,uninstall:'passed',rollback:old?'passed':'not-tested',browser:'not-run',remoteDistribution:'not-tested'},null,2));
  }finally{rmSync(root,{recursive:true,force:true});}
}catch(err){console.error(err instanceof Error?err.message:'冻结制品检查失败');process.exitCode=1;}
