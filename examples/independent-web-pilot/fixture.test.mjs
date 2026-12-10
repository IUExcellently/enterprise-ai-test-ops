import { it } from 'vitest';
import assert from 'node:assert/strict';
import {profileResponse as response} from './fixture.mjs';

it('三个模式均符合约定字节格式，状态独立且不持久化', () => {
  for (const mode of ['normal', 'fault', 'recovery']) {
    for (const [method, body, expected] of [
      ['GET','','Ready'], ['POST','nick=','Required'], ['POST','nick=AAAAAAAA',mode === 'fault' ? 'Required' : 'Saved'], ['GET','','Ready'],
    ]) {
      const result = response(mode, method, '/profile', body);
      assert.equal(result.status,200);
      assert.equal(result.headers['x-testops-synthetic'],'form-v1');
      assert.equal(result.body,'<!doctype html><html lang="en"><title>Profile</title><form method="post"><label>Display name<input name="nick" maxlength="16"></label><button>Save</button></form><output role="status">'+expected+'</output></html>');
    }
  }
});
it('不接受变体路由、附加参数、其他方法及非协议请求体', () => {
  for (const path of ['/','/profile/','/profile?mode=fault']) assert.equal(response('normal','GET',path).status,404);
  assert.equal(response('normal','DELETE','/profile').status,405);
  for (const body of ['mode=fault','nick=AAAAAAAAAAAAAAAAA','nick=A\n','nick=A&mode=fault']) assert.equal(response('normal','POST','/profile',body).status,400);
  assert.equal(response('normal','GET','/profile','nick=A').status,400);
});
