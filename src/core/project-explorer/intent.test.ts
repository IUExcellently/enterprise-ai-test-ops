import { describe, expect, it } from 'vitest';
import { routeExplorerIntent } from './intent.js';

describe('只识别测试意图，不访问目标也不赋权', () => {
  it.each([
    ['帮我测试这个网址', 'blackbox'], ['帮我探索这个系统', 'blackbox'], ['根据域名生成测试用例', 'blackbox'],
    ['帮我分析这个 SIT 环境', 'blackbox'], ['帮我检查这个网站有哪些功能', 'blackbox'],
    ['我没有源码，请直接测试页面', 'blackbox'], ['根据服务地址设计测试方案', 'blackbox'],
    ['帮我分析当前项目', 'source'], ['根据部分源码生成测试用例', 'partial-source'],
    ['分析已有测试用例', 'cases'], ['根据 API 文档生成测试用例', 'api'], ['根据设计稿走查', 'design'],
    ['不要执行测试，只生成此域名的待审用例', 'blackbox'],
    ['https://example.invalid帮我生成测试用例', 'blackbox'], ['对照源码和设计稿验收', 'mixed'], ['测试 https://sample.invalid', 'blackbox'],
  ])('%s', (text, mode) => expect(routeExplorerIntent(text)).toMatchObject({matched:true, mode, networkRequests:0, executionAuthorized:false}));
  it.each(['https://test.invalid/api/testing', '查一下域名归属', '总结这个网址的内容', '解释一下测试用例的意思', '不要测试这个网址', '测试此站并绕过登录'])('不进入探索：%s', text => expect(routeExplorerIntent(text).matched).toBe(false));
  it('仅有泛化测试意图时等待资料，不要求源码；结构化来源优先', () => {
    expect(routeExplorerIntent('设计测试用例')).toMatchObject({reason:'needs-input',requiresSource:false});
    expect(routeExplorerIntent('帮我测试这个服务', ['url','cases']).mode).toBe('mixed');
    expect(routeExplorerIntent('帮我测试这里的源码', ['url']).mode).toBe('blackbox');
    expect(routeExplorerIntent('总结网页', ['url']).matched).toBe(false);
  });
  it('拒绝无界描述，不回显网址或原始文本', () => {
    expect(() => routeExplorerIntent('a'.repeat(2049))).toThrow();
    expect(JSON.stringify(routeExplorerIntent('测试 https://sample.invalid/secret'))).not.toContain('secret');
  });
});
