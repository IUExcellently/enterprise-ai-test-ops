import {createServer as http} from 'node:http';
import {createServer as https} from 'node:https';

/**
 * 独立合成服务只接收本次临时身份和证书，不接收测试计划、断言或用户秘密。
 * @param {{key:Buffer,cert:string,bearer:string}} config
 */
export function createSyntheticIdentityFixture({key,cert,bearer}) {
  if (!/^synthetic-[0-9a-f]{32}$/u.test(bearer)||bearer.length!==42) throw Error('仅可使用临时合成身份');
  let hits=0;
  const server=https({key,cert,maxHeaderSize:2048,requestTimeout:5000},(req,res)=>{
    if(req.method!=='GET'||req.url!=='/synthetic/auth-status'){res.writeHead(404);res.end();return;}
    hits++;
    const accepted=req.headers.authorization==='Bearer '+bearer;
    res.writeHead(accepted?200:401,{'content-type':'application/json','cache-control':'no-store'});
    res.end(JSON.stringify({accepted}));
  });
  return {server,hits:()=>hits};
}

/** 此数据由服务维护，与数据集、映射和独立测试预期分开。 */
export function createSyntheticInventoryFixture(){
  let hits=0;
  const server=http({maxHeaderSize:2048,requestTimeout:5000},(req,res)=>{
    if(req.method!=='GET'||(req.url!=='/items/a'&&req.url!=='/items/b')){res.writeHead(404);res.end();return;}
    hits++;
    res.writeHead(200,{'content-type':'application/json'});
    res.end(JSON.stringify({available:req.url==='/items/a'}));
  });
  return {server,hits:()=>hits};
}
