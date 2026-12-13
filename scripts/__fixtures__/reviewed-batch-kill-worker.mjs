// 仅测试入口。重定向 TypeScript 的同目录 .js 导入，不修改产品，也不启动网络服务。
import {registerHooks,syncBuiltinESMExports} from 'node:module';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import {join} from 'node:path';
const [dir,phase]=process.argv.slice(2);
if(!dir||!/^\/private\/tmp\/tob-kill-[A-Za-z0-9]+$/u.test(dir)||!['ready','accepted','spent','dispatch','native','settled'].includes(phase)||!process.send)throw Error('test-fixture-only');
registerHooks({resolve(s,c,next){try{return next(s,c);}catch(e){if(s.startsWith('.')&&s.endsWith('.js'))return next(s.slice(0,-3)+'.ts',c);throw e;}}});
const originalOpen=fs.openSync,originalMkdir=fs.mkdirSync;
function pause(){fs.writeFileSync(join(dir,'barrier'),phase,{flag:'wx',mode:0o600});Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,15000);throw Error('fault-injection-timeout');}
// 等待点仅装在本次专用子进程的测试侧；不修改产品入口或注入成功结果。
fs.openSync=function(...args){if(phase==='native'&&args[0]===join(dir,'s','settled.json'))pause();return originalOpen.apply(this,args);};
fs.mkdirSync=function(...args){if(phase==='spent'&&String(args[0]).startsWith(join(dir,'runs','run-')))pause();return originalMkdir.apply(this,args);};
if(phase==='dispatch'){
  // 执行器创建的临时 HOME 仍只给独立工程进程，强杀后由测试父进程随整棵私有目录清理。
  const tmp=fsp.mkdtemp.bind(fsp);fsp.mkdtemp=(prefix,...args)=>tmp(prefix==='/private/tmp/testops-reviewed-dispatch-'?join(dir,'browser-'):prefix,...args);
  const open=fsp.open.bind(fsp);
  fsp.open=async(path,...opts)=>{const h=await open(path,...opts);
    if(typeof path==='string'&&path.startsWith(join(dir,'ledger','dispatch-start-'))){
      const close=h.close.bind(h);h.close=async()=>{await close();pause();};
    }
    return h;
  };
}
syncBuiltinESMExports();
const {bootDisposableBatch}=await import('../../src/interfaces/service/__fixtures__/batch-worker.ts');
const o=await bootDisposableBatch(dir);
process.send(o);
if(phase==='ready')setInterval(()=>{},5000);
if(phase==='accepted'){
  const fd=fs.openSync;
  fs.openSync=function(...args){if(args[0]===join(dir,'batch-ledger','.table-batch-session-owned-crash-test'))pause();return fd.apply(this,args);};
  syncBuiltinESMExports();
}
