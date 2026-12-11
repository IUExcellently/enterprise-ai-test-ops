// 只读复核本地合成批次材料；有审批状态的事实只能来自用户会话，脚本不会假定批准。
import { createHash } from 'node:crypto';
import { accessSync,constants,lstatSync,readdirSync,realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname,join,resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const dist=(/** @type {string} */ leaf)=>fileURLToPath(new URL("../dist/"+leaf,import.meta.url));
const rawAssembly=/** @type {unknown} */(await import(dist("interfaces/cli/table-core-formal-run.js")));
const rawAssets=/** @type {unknown} */(await import(dist("core/assets/index.js")));
const rawReview=/** @type {unknown} */(await import(dist("interfaces/cli/review-bundle.js")));
const {assembleTableCoreRun}=/** @type {typeof import("../src/interfaces/cli/table-core-formal-run.js")} */(rawAssembly);
const {canonicalJson}=/** @type {typeof import("../src/core/assets/index.js")} */(rawAssets);
const {loadReviewFile}=/** @type {typeof import("../src/interfaces/cli/review-bundle.js")} */(rawReview);
const root=realpathSync(new URL('..',import.meta.url));
const require=createRequire(import.meta.url);
const hash=(/** @type {Uint8Array|string} */ b)=>createHash('sha256').update(b).digest('hex');
const digest=(/** @type {unknown} */ v)=>'sha256:'+hash(canonicalJson(v));
const equal=(/** @type {unknown} */ a,/** @type {unknown} */ b)=>canonicalJson(a)===canonicalJson(b);
const check=(/** @type {unknown} */ v,/** @type {string} */ code)=>{if(!v)throw new Error(code);};
function regular(/** @type {string} */ path,/** @type {number} */ limit){
  const stat=lstatSync(path);
  check(stat.isFile()&&stat.nlink===1&&stat.size<=limit&&realpathSync(path)===path,'file-outside-review-or-over-limit');
  return loadReviewFile(path,limit);
}
const readJson=(/** @type {string} */ file)=>/** @type {unknown} */(JSON.parse(regular(file,128*1024).toString('utf8')));
function verify(/** @type {string} */ target){
  const review=resolve(target);
  check(realpathSync(review)===review,'invalid-review-directory');
  const home=dirname(review),modes=['healthy','wrong-selection','restored'];
  const input=/** @type {Parameters<typeof assembleTableCoreRun>[0]} */(readJson(join(review,'input.json')));
  const packet=/** @type {{outcome:string,executed:boolean,authorization:string,executionDigest:string,scope:unknown,modes:string[],fixtureHashes:{path:string,sha256:string}[]}} */(readJson(join(review,'scope.json')));
  check(input?.target==='http://127.0.0.1:43217/' && input.source===join(home,'cases.xlsx') &&
    input.manifest===join(home,'import-manifest.json') && input.assets===join(home,'assets') &&
    input.runsDir===join(home,'runs'),'review-roots-or-target-drift');
  check(packet?.outcome==='review-required'&&packet.executed===false&&packet.authorization==='not-granted'&&
    equal(packet.modes,modes),'invalid-pending-receipt');
  const built='examples/spreadsheet-market/vue-market';
  const allowed=/^examples\/spreadsheet-market\/vue-market\/(?:serve\.mjs|package-lock\.json|public\/build\/(?:index\.html|assets\/[A-Za-z0-9_-]+\.(?:css|js)))$/u;
  check(Array.isArray(packet.fixtureHashes)&&packet.fixtureHashes.length>=4&&packet.fixtureHashes.length<=14&&
    new Set(packet.fixtureHashes.map(x=>x.path)).size===packet.fixtureHashes.length,'invalid-fixture-file-list');
  for(const pin of packet.fixtureHashes){
    check(allowed.test(pin.path)&&/^[a-f0-9]{64}$/u.test(pin.sha256),'invalid-fixture-file');
    check(hash(regular(join(root,pin.path),8*1024*1024))===pin.sha256,'fixture-content-drift');
  }
  check(['serve.mjs','package-lock.json','public/build/index.html'].every(s=>packet.fixtureHashes.some(f=>f.path===built+'/'+s)),'fixture-file-missing');
  const contentFiles=readdirSync(join(root,built,'public/build/assets')).sort();
  const routes=[{path:'/',sha256:hash(regular(join(root,built,'public/build/index.html'),8*1024*1024))},
    ...contentFiles.map(leaf=>({
      path:'/assets/'+leaf,sha256:hash(regular(join(root,built,'public/build/assets',leaf),8*1024*1024)),
    }))];
  check(equal(input.allowedAssets,routes)&&contentFiles.every(leaf=>packet.fixtureHashes.some(f=>f.path===built+'/public/build/assets/'+leaf)),'fixture-route-drift');
  check(equal(input.fixtureDigests,modes.map(mode=>digest({fixtureHashes:packet.fixtureHashes,mode}))),'fixture-mode-drift');
  const actual=assembleTableCoreRun(input);
  check(actual.executionDigest===packet.executionDigest&&equal(actual.scope,packet.scope) &&
    actual.plan.equals(regular(join(review,'table-core-plan.json'),8192))&&
    actual.config.equals(regular(join(review,'table-core-config.json'),8192)),'review-scope-drift');
  const rawPlaywright=/** @type {unknown} */(require('playwright-core/package.json'));
  const playwright=/** @type {{version:string}} */(rawPlaywright);
  check(playwright.version==='1.65.2','playwright-version-mismatch');
  const chrome='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const versionInfo='/Applications/Google Chrome.app/Contents/Info.plist';
  accessSync(chrome,constants.X_OK);
  const result=spawnSync('/usr/bin/plutil',['-extract','CFBundleShortVersionString','raw','-o','-',versionInfo],{encoding:'utf8',timeout:1000});
  const chromeVersion=result.stdout?.trim();
  check(result.status===0&&chromeVersion&&/^\d+(?:\.\d+){3}$/u.test(chromeVersion),'chrome-version-unreadable');
  return {version:1,executionDigest:actual.executionDigest,checkedOnly:true,authorized:false,browserStarted:false,
    currentNode:process.versions.node,playwrightCore:playwright.version,installedChrome:chromeVersion,
    runEntries:readdirSync(input.runsDir).length,ledgerEntries:readdirSync(join(home,'ledger')).length};
}
try{
  if(process.argv.length!==3)throw new Error('usage');
  process.stdout.write(JSON.stringify(verify(/** @type {string} */(process.argv[2])),null,2)+'\n');
}catch(error){
  const reason=error instanceof Error&&/^[a-z-]{1,72}$/u.test(error.message)?error.message:'preflight-unavailable';
  process.stderr.write(JSON.stringify({version:1,checkedOnly:true,authorized:false,browserStarted:false,error:reason})+'\n');
  process.exitCode=1;
}
