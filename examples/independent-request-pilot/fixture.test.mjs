import {expect,it} from 'vitest';
import {createRequestApp} from './fixture.mjs';
const origin='http://127.0.0.1:43871',host='127.0.0.1:43871';
/** @param {string} method @param {string} path @param {string} [body] */
const req=(method,path,body='')=>({host,origin,type:'application/x-www-form-urlencoded',method,path,body});
it('独立实例，列表与输入校验不产生意外状态',()=>{
  const h=createRequestApp(43871);
  expect(h(req('GET','/requests')).body).toContain('暂无符合条件的申请');
  expect(h(req('GET','/requests/new')).body).toContain('申请事项');
  for(const body of ['title=Z&quantity=1','title=Desk&quantity=01','title=Desk&quantity=100','title=Desk&quantity=1&quantity=2']){
    expect(h(req('POST','/requests',body)).status).toBe(422);
  }
  expect(h(req('GET','/requests')).body).not.toContain('REQ-001');
});
it('批准与筛选遵照状态流转，重建实例不继承状态',()=>{
  const h=createRequestApp(43871);
  expect(h(req('POST','/requests','title=Desk&quantity=99'))).toMatchObject({status:303,headers:{location:'/requests'}});
  expect(h(req('GET','/requests?status=pending')).body).toContain('REQ-001');
  expect(h(req('POST','/requests/approve','id=REQ-001')).status).toBe(303);
  expect(h(req('GET','/requests?status=approved')).body).toContain('状态：已批准');
  expect(h(req('GET','/requests?status=pending')).body).not.toContain('REQ-001');
  expect(h(req('POST','/requests/approve','id=REQ-001')).status).toBe(409);
  expect(createRequestApp(43871)(req('GET','/requests')).body).not.toContain('REQ-001');
});
it('拒绝外部来源和未声明入口，页面不引用脚本',()=>{
  const h=createRequestApp(43871);
  for(const override of [{origin:undefined},{site:'cross-site'},{host:'localhost:43871'},{type:'application/json'}]){
    expect(h({...req('POST','/requests','title=Desk&quantity=1'),...override}).status).toBe(403);
  }
  expect(h(req('GET','/requests?status=unknown')).status).toBe(404);
  expect(h(req('GET','/requests')).body).not.toMatch(/<script|<iframe|<img/i);
});
