import { chmod, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { expect, it } from 'vitest';
import { readExplorerLabManifest, runExplorerLabClient } from './explorer-lab-client.js';

async function fixture(ack = '{"ok":true}', responsive = true) {
  const dir = await mkdtemp(join(await realpath('/tmp'), 'testops-lab-'));
  await chmod(dir, 0o700);
  const path = join(dir, 'session.json'), socketPath = join(dir, 'bridge.sock');
  const manifest = {version:1, socketPath, token:'a'.repeat(64), expiresAtMs: Date.now()+100000};
  let connections = 0;
  const seen: string[] = [];
  const server = createServer(sock => {
    connections++;
    let buf = '';
    sock.on('data', b => {
      buf += b.toString();
      while (buf.includes('\n')) {
        const n = buf.indexOf('\n'), line = buf.slice(0,n); buf = buf.slice(n+1);
        seen.push(line);
        if(seen.length===1)sock.write(ack+'\n');
        else if(responsive)sock.write('{"jsonrpc":"2.0","id":1,"result":{}}\n');
        else sock.end();
      }
    });
  });
  await new Promise<void>((ok,fail) => server.once('error', fail).listen(socketPath,ok));
  await chmod(socketPath,0o600);
  await writeFile(path,JSON.stringify(manifest),{mode:0o600});
  return {dir,path,manifest,seen,count:()=>connections,close:async()=>{
    await new Promise<void>(ok=>server.close(()=>ok()));
    await rm(dir,{recursive:true,force:true});
  }};
}

it.skipIf(process.platform==='win32')('仅在私有 Unix 服务认证成功后转发标准输入；输出不含令牌',async()=>{
  const f = await fixture();
  try {
    const out = new PassThrough();
    const req = '{"jsonrpc":"2.0","id":1,"method":"tools/list"}';
    await runExplorerLabClient(f.path, Readable.from([req+'\n']), out);
    expect(f.seen).toEqual([JSON.stringify({token:f.manifest.token}),req]);
    expect((out.read() as Buffer).toString()).toBe('{"jsonrpc":"2.0","id":1,"result":{}}\n');
  } finally { await f.close(); }
});

it.skipIf(process.platform==='win32')('无效握手不转发输入、不回显认证、不重连',async()=>{
  const f = await fixture('{"ok":false}');
  try {
    const out = new PassThrough();
    await expect(runExplorerLabClient(f.path,Readable.from(['{}\n']),out)).rejects.toThrow('lab-client-unavailable');
    expect(f.count()).toBe(1); expect(f.seen).toHaveLength(1); expect(out.read()).toBeNull();
  } finally { await f.close(); }
});

it.skipIf(process.platform==='win32')('拒绝权限错误、链接、过期、任意路径及额外字段；不回退连接',async()=>{
  const f = await fixture();
  try {
    await chmod(f.path,0o644);
    await expect(readExplorerLabManifest(f.path)).rejects.toThrow('lab-client-unavailable');
    await chmod(f.path,0o600);
    await chmod(f.dir,0o755);
    await expect(readExplorerLabManifest(f.path)).rejects.toThrow();
    await chmod(f.dir,0o700);
    for (const patch of [{expiresAtMs:0},{expiresAtMs:Date.now()+200000},{version:2},{url:'unused'},{socketPath:'127.0.0.1'},{token:'short'}]) {
      await writeFile(f.path, JSON.stringify({...f.manifest,...patch}));
      await expect(runExplorerLabClient(f.path)).rejects.toThrow('lab-client-unavailable');
    }
    const actual = join(f.dir,'other');
    await writeFile(actual,JSON.stringify(f.manifest),{mode:0o600});
    await rm(f.path); await symlink(actual,f.path);
    await expect(readExplorerLabManifest(f.path)).rejects.toThrow();
    expect(f.count()).toBe(0);
  } finally { await f.close(); }
});

it.skipIf(process.platform==='win32')('超过单行上限的输入在发送之前拒绝',async()=>{
  const f = await fixture();
  try {
    await expect(runExplorerLabClient(f.path,Readable.from(['x'.repeat(16385)+'\n']),new PassThrough())).rejects.toThrow();
    expect(f.seen).toHaveLength(1);
  } finally { await f.close(); }
});


it.skipIf(process.platform==='win32')('握手之后缺少请求回执，提前断开仍失败',async()=>{
  const f=await fixture('{"ok":true}',false);
  try{
    await expect(runExplorerLabClient(f.path,Readable.from(['{"jsonrpc":"2.0","id":1,"method":"tools/list"}\n']),new PassThrough()))
      .rejects.toThrow('lab-client-unavailable');
    expect(f.seen).toHaveLength(2);
  }finally{await f.close();}
});
