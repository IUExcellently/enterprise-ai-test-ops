import { describe, expect, it } from 'vitest';
import { prepareTargetPreview } from './target-preview.js';

const base = {version:1,entry:'https://App.Example.invalid:443/start',assetOrigins:[],apiOrigins:[],maxRequests:5,maxResponseBytes:1024};
describe('目标与范围的离线预览', () => {
  it('规范化地址，仅输出待审范围，不加载页面', () => {
    expect(prepareTargetPreview(base)).toMatchObject({origin:'https://app.example.invalid',entry:'https://app.example.invalid/start',status:'blocked-no-transport',executionAuthorized:false,networkRequests:0});
  });
  it.each(['http://localhost:8080','http://127.0.0.1','http://[::1]'])('回环也不赋权：%s', entry => {
    expect(prepareTargetPreview({...base,entry}).executionAuthorized).toBe(false);
  });
  it.each(['http://app.invalid','https://name@app.invalid','https://app.invalid/?q=1','https://app.invalid/#x','https://app.invalid/x/../y','https://app.invalid/%2e','https://127.1','file:///tmp','https://app.invalid\\x','https://app.invalid\n','https://app.invalid:65536'])('拒绝不明确地址：%s', entry => {
    expect(() => prepareTargetPreview({...base,entry})).toThrow();
  });
  it('绑定角色、预算和入口，声明顺序不改变摘要', () => {
    const hosts=['https://b.invalid','https://a.invalid'];
    const preview=prepareTargetPreview({...base,assetOrigins:hosts});
    expect(prepareTargetPreview({...base,assetOrigins:[...hosts].reverse()}).scopeDigest).toBe(preview.scopeDigest);
    for (const changes of [{apiOrigins:hosts},{assetOrigins:hosts,maxRequests:6},{assetOrigins:hosts,entry:'https://app.example.invalid/other'}]) {
      expect(prepareTargetPreview({...base,...changes}).scopeDigest).not.toBe(preview.scopeDigest);
    }
  });
  it.each([{assetOrigins:['https://cdn.invalid/path']},{apiOrigins:['https://app.example.invalid']},{assetOrigins:['https://a.invalid','https://A.invalid/']},{maxRequests:0},{maxResponseBytes:8388609},{cookies:'forbidden'}])('拒绝越界声明', changes => {
    expect(() => prepareTargetPreview({...base,...changes})).toThrow();
  });
});
