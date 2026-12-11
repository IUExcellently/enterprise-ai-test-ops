import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readFile,stat} from 'node:fs/promises';
import {connect,createServer} from 'node:net';
import {dirname} from 'node:path';
import {createInterface} from 'node:readline';
import {expect,it} from 'vitest';
import {explorerWorkerProfile,startExplorerLabBroker} from './explorer-lab-broker.js';

it.runIf(process.platform==='darwin')('本机单次授权、真实子进程握手、重放拒绝及断线回收',async()=>{
  const service=await startExplorerLabBroker();
  try{
    const {token,socketPath}=JSON.parse(await readFile(service.manifestPath,'utf8')) as {token:string;socketPath:string};
    for(const [path,mode] of [[dirname(socketPath),0o700],[socketPath,0o600],[service.manifestPath,0o600]] as const)
      expect((await stat(path)).mode&0o777).toBe(mode);
    const wrong=connect(socketPath);wrong.on('error',()=>{});const denied=once(wrong,'close');
    wrong.write(JSON.stringify({token:'a'.repeat(64)})+'\n');await denied;
    const sock=connect(socketPath);const lines=createInterface({input:sock})[Symbol.asyncIterator]();
    sock.write(JSON.stringify({token})+'\n');
    expect(JSON.parse((await lines.next()).value as string)).toEqual({ok:true});
    const replay=connect(socketPath);const end=new Promise<void>(ok=>replay.once('close',()=>ok()));
    replay.on('error',()=>{});replay.write(JSON.stringify({token})+'\n');await end;
    sock.write('{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}\n');
    expect((await lines.next()).value).toContain('testops-explorer-lab');
    sock.end();await service.done;
    await expect(stat(dirname(socketPath))).rejects.toMatchObject({code:'ENOENT'});
  }finally{await service.close();}
});
it.runIf(process.platform==='darwin').each(['127.0.0.1','::1'])('同一策略拒绝 %s IP 回环连接',async(host)=>{
  let reached=false;
  const listener=createServer(sock=>{reached=true;sock.destroy();});
  listener.listen(0,host);await once(listener,'listening');
  try{
    const addr=listener.address();if(!addr||typeof addr==='string')throw Error('fixture-address');
    const child=spawn('/usr/bin/sandbox-exec',['-p',explorerWorkerProfile,process.execPath,'-e',
      "const s=require('node:net').connect(+process.argv[1],process.argv[2]);s.once('connect',()=>process.exit(1));s.once('error',e=>process.exit(['EPERM','EACCES'].includes(e.code)?0:2));setTimeout(()=>process.exit(3),2000)",String(addr.port),host],{stdio:'ignore',env:{PATH:'/usr/bin:/bin'}});
    expect((await once(child,'close'))[0]).toBe(0);expect(reached).toBe(false);
  }finally{await new Promise<void>(ok=>listener.close(()=>ok()));}
});
it.runIf(process.platform!=='darwin')('非 macOS 明确阻断',async()=>{await expect(startExplorerLabBroker()).rejects.toThrow('unsupported');});
