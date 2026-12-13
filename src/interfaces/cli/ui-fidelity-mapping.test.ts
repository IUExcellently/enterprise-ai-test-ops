import {expect,it} from 'vitest';
import {mkdtempSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {runUiFidelityLab} from './ui-fidelity-lab.js';
import {digestTableBytes} from '../../core/table-intake/review.js';
it('消费者只读映射两个独立钉扎的合成输入，拒绝过期摘要，不上传或创建证据文件',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'testops-figma-map-')),log:string[]=[];
  try{
    const data=Buffer.from(JSON.stringify({version:'v1',nodes:{'1:2':{document:{id:'1:2',type:'FRAME',name:'列表'}}}}));
    const scope=Buffer.from(JSON.stringify({page:'list',state:'ready',renderDigest:'sha256:'+'b'.repeat(64),elements:[{id:'main',role:'region',accessibleName:'列表',section:'body'}]}));
    const x=join(dir,'nodes.json'),y=join(dir,'scope.json');writeFileSync(x,data);writeFileSync(y,scope);
    const args=['figma-map',x,y,'--file-key','fixture','--node-id','1:2','--revision','v1','--digest',digestTableBytes(data),'--scope-digest',digestTableBytes(scope)],io={stdout:(s:string)=>log.push(s),stderr:()=>{}};
    expect(await runUiFidelityLab(args,io)).toBe(0);
    expect(JSON.parse(log[0]!) as unknown).toMatchObject({approved:false,formalGate:false,converted:[{status:'candidate',candidates:['main']}]});
    args[args.length-1]=digestTableBytes(data);expect(await runUiFidelityLab(args,io)).toBe(1);
    expect(readdirSync(dir).sort()).toEqual(['nodes.json','scope.json']);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
