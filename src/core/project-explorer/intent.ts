/** 只分流用户本轮的任务描述；不得传入网页、接口正文或模型生成的授权。 */
export const explorerInputKinds = ['source', 'partial-source', 'url', 'api', 'cases', 'design'] as const;
export type ExplorerInputKind = typeof explorerInputKinds[number];
export type ExplorerMode = Exclude<ExplorerInputKind, 'url'> | 'blackbox' | 'mixed';
type RouteReason = 'no-task' | 'not-requested' | 'needs-input' | 'review-only' | 'matched';
function result(mode: ExplorerMode | null, reason: RouteReason) {
  return { matched: mode !== null, mode, reason, requiresSource: false, networkRequests: 0, executionAuthorized: false } as const;
}

export function routeExplorerIntent(text: string, inputs: readonly ExplorerInputKind[] = []) {
  if (typeof text !== 'string' || text.length > 2048 || !Array.isArray(inputs) || inputs.length > 6 || inputs.some((k: unknown) => !explorerInputKinds.some(known => known === k))) {
    throw new Error('任务描述或输入来源超出离线路由范围');
  }
  const raw = text.normalize('NFKC').trim().toLowerCase();
  // URL、文件名内部可能带有 test、api 等字符，不将它们作为测试意图。
  const target = /(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?::[0-9]{1,5})?(?:[/?#][a-z0-9!$&'()*+,;=:@%_~./?#-]*)?/gi;
  const phrase = raw.replace(target, ' [target] ');
  const hasTarget = phrase !== raw;
  if (!raw) return result(null, 'no-task');
  const draftingOnly = /(?:只|仅)(?:需要)?(?:生成|设计|编写|准备).{0,12}(?:用例|测试方案)|(?:only|just) (?:draft|design|write) test cases/u.test(phrase);
  if (!draftingOnly && /(?:不要|不用|禁止|不需要|无需)(?:执行|进行|启动|做)?(?:任何)?(?:自动化测试|测试|探索)(?!运行)|\bdo not (?:test|explore)\b/u.test(phrase)) return result(null, 'not-requested');
  if (/漏洞利用|主动扫描|撞库|绕过(?:登录|认证|授权)|(?:exploit|brute force|vulnerability scan)\b/u.test(phrase)) return result(null, 'review-only');
  const qa = /测试|探索|验收|走查|用例|分析(?:这个|当前|本|该)?\s*(?:项目|系统|sit\s*环境)|检查.{0,12}(?:有哪些|有哪些业务|有哪些页面|有哪些模块)功能|\b(?:test|explore|testing|test cases)\b/u.test(phrase);
  if (!qa || /(?:介绍|解释|翻译|总结|摘要|查一下|查询|查找|what is|summari[sz]e).{0,18}(?:测试|探索|验收|用例|test|testing)/u.test(phrase)) return result(null, 'no-task');
  // 已显式列举的来源比对话中可能提及或排除但并未提供的材料可靠。
  const kinds = new Set<ExplorerInputKind>(inputs);
  if (kinds.size === 0) {
    const withoutSource = /(?:没(?:有)?|无|未提供|不提供|不带|没有完整)(?:项目)?源码|no source/u.test(phrase);
    if (/部分源码|部分代码|源码片段|代码片段|partial source/u.test(phrase)) kinds.add('partial-source');
    else if (!withoutSource && /源码|当前项目|本地项目|代码库|仓库|source code/u.test(phrase)) kinds.add('source');
    if (/接口文档|接口契约|openapi|api\s*(?:服务|地址|文档)|\bapi\b/u.test(phrase)) kinds.add('api');
    if (/已有(?:的)?(?:测试)?用例|提供的(?:测试)?用例|(?:excel|xlsx|csv).{0,6}用例|用例表/u.test(phrase)) kinds.add('cases');
    if (/设计稿|设计基准|figma/u.test(phrase)) kinds.add('design');
    if ((hasTarget || /域名|网址|网站|服务地址|sit\s*环境|这个系统|直接测试页面/u.test(phrase)) && (!kinds.has('api') || /网页|网站|界面/u.test(phrase))) kinds.add('url');
  }
  const [only] = kinds;
  if (!only) return result(null, 'needs-input');
  return result(kinds.size > 1 ? 'mixed' : only === 'url' ? 'blackbox' : only, 'matched');
}
