import { mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect,it } from 'vitest';
import { reserveWebRoundConsumption } from './web-round-consumption.js';

it.skipIf(process.platform==='win32')('同一批准轮次只占用一次，中断留下的空标记亦不能重放',()=>{
  const dir=mkdtempSync(join(realpathSync(tmpdir()),'testops-web-round-'));
  try{
    const digest='sha256:'+'f'.repeat(64),id='approvalunique1234567890';
    reserveWebRoundConsumption(dir,id+'-r1',digest);
    const before=readFileSync(join(dir,id+'-r1'));
    expect(()=>reserveWebRoundConsumption(dir,id+'-r1',digest)).toThrow();
    expect(readFileSync(join(dir,id+'-r1'))).toEqual(before);
    reserveWebRoundConsumption(dir,id+'-r2',digest);
    const interrupted=join(dir,id+'-r3');
    writeFileSync(interrupted,'',{flag:'wx',mode:0o600});
    expect(()=>reserveWebRoundConsumption(dir,id+'-r3',digest)).toThrow();
    expect(readdirSync(dir)).toEqual([id+'-r1',id+'-r2',id+'-r3']);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
