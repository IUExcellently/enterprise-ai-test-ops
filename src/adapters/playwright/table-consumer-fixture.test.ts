import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {expect,it} from 'vitest';
import {getTableConsumerFixture,launchTableConsumerBrowser,openTableConsumerViewport} from './table-consumer-fixture.js';

async function selectPort() {
  const server=createServer();
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const address=server.address();if(!address||typeof address==='string')throw Error('无测试端口');
  await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()));
  return address.port;
}
const digest=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');

it('公开夹具声明只含固定路由，外部改写副本不影响三个独立摘要',()=>{
  const first=getTableConsumerFixture(),again=getTableConsumerFixture();
  expect(new Set(first.fixtureDigests).size).toBe(3);expect(first).toEqual(again);
  first.allowedAssets.splice(0);first.fixtureDigests[0]='编辑不生效';
  expect(getTableConsumerFixture()).toEqual(again);
});
it('固定服务的字节与审核指纹相符；三种数据模式均不提供发送方法',async()=>{
  const origin='http://127.0.0.1:'+await selectPort(),pins=getTableConsumerFixture();
  const identities=new Set<string>();
  for(const [idx,fixtureDigest] of pins.fixtureDigests.entries()){
    const view=await openTableConsumerViewport({origin,fixtureDigest,configuration:'desktop',signal:new AbortController().signal});
    try{
      expect(view.ownsListener()).toBe(true);identities.add(view.identity);
      for(const pin of pins.allowedAssets){
        const res=await fetch(origin+pin.path);
        expect(res.status).toBe(200);expect(res.headers.get('content-security-policy')).toContain("form-action 'none'");
        expect(digest(Buffer.from(await res.arrayBuffer()))).toBe(pin.sha256);
      }
      const res=await fetch(origin+'/api/experts');
      const items:unknown=await res.json();
      expect(items).toEqual([{id:'north',name:'北风助手',selectionLabel:idx===1?'南风助手':'北风助手'},
        {id:'south',name:'南风助手',selectionLabel:'南风助手'}]);
    }finally{await view.close();}
    expect(view.ownsListener()).toBe(false);
  }
  expect(identities.size).toBe(3);
});
it('未绑定来源、其他主机、非固定路径及轮次不启动；已占用端口不接管',async()=>{
  const {fixtureDigests}=getTableConsumerFixture(),signal=new AbortController().signal;
  for(const origin of ['https://example.invalid','http://127.0.0.1:43217/extra','http://127.0.0.1:80','http://localhost:43217']){
    await expect(openTableConsumerViewport({origin,fixtureDigest:fixtureDigests[0],configuration:'desktop',signal})).rejects.toThrow();
  }
  const origin='http://127.0.0.1:'+await selectPort();
  await expect(openTableConsumerViewport({origin,fixtureDigest:'x',configuration:'mobile',signal})).rejects.toThrow();
  const view=await openTableConsumerViewport({origin,fixtureDigest:fixtureDigests[0],configuration:'mobile',signal});
  try{
    await expect(openTableConsumerViewport({origin,fixtureDigest:fixtureDigests[0],configuration:'desktop',signal})).rejects.toThrow();
    expect(view.ownsListener()).toBe(true);
    const denied=await fetch(origin+'/api/send',{method:'POST'});expect(denied.status).toBe(403);expect(view.ownsListener()).toBe(false);
  }finally{await expect(view.close()).rejects.toThrow('request-scope');}
});
it('取消后回收监听，未完成的工程视口不会变成通过；取消的浏览器请求不启动',async()=>{
  const origin='http://127.0.0.1:'+await selectPort(),fixtureDigest=getTableConsumerFixture().fixtureDigests[0];
  const stop=new AbortController(),view=await openTableConsumerViewport({origin,fixtureDigest,configuration:'mobile',signal:stop.signal});
  stop.abort();
  expect(view.ownsListener()).toBe(false);await expect(view.close()).rejects.toThrow('request-scope');
  await expect(openTableConsumerViewport({origin,fixtureDigest,configuration:'mobile',signal:stop.signal})).rejects.toThrow();
  await expect(launchTableConsumerBrowser({workDirectory:'unused',signal:stop.signal,expectedBrowser:{
    browser:'Google Chrome',version:'0',engine:'playwright-core',engineVersion:'1.65.2',executable:'unused',executableSha256:'unused',
  }})).rejects.toThrow();
});
