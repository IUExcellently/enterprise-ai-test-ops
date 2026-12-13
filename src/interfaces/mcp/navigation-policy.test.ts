import {expect,it} from 'vitest';
import {navigationFixtureBytes} from './navigation-fixture.js';
import {bindNavigationPolicy} from './navigation-policy.js';

it.each(['semantic-menu','semantic-tree'] as const)('%s 在启动浏览器前拒绝资产漂移',target=>{
  const bytes=navigationFixtureBytes(target);
  expect(()=>bindNavigationPolicy(target,Buffer.concat([bytes,Buffer.from(' ')]))).toThrow('target-drift');
  expect(()=>bindNavigationPolicy(target,navigationFixtureBytes(target==='semantic-menu'?'semantic-tree':'semantic-menu'))).toThrow('target-drift');
});
it('页面不能通过复用获准名字为其他角色或其他目标授权',()=>{
  const p=bindNavigationPolicy('semantic-menu',navigationFixtureBytes('semantic-menu'));
  expect(p.permits('menuitem','运营中心')).toBe(true);
  expect(p.permits('button','运营中心')).toBe(false);
  expect(p.permits('menuitem','教学资源')).toBe(false);
  expect(p.permits('button','提交并发布')).toBe(false);
});
