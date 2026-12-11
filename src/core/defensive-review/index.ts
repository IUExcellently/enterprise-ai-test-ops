// 只加工本地静态清单，不接受目标、脚本、源码片段或执行授权。
const controls = [
  ['sql', 'parameter-binding', '核对查询参数在服务端通过绑定接口传递，而非字符串拼接。'],
  ['orm', 'orm-binding', '核对 ORM 查询及原生查询入口的参数绑定。'],
  ['browser-output', 'context-encoding', '按输出上下文审核编码和受信渲染边界。'],
  ['input', 'server-schema', '审核服务端类型、长度、空值及 Unicode 的业务约定。'],
  ['logging', 'sensitive-redaction', '审核日志与报告的敏感字段脱敏和访问边界。'],
  ['errors', 'bounded-errors', '审核公开错误与受限诊断信息的分离。'],
  ['dependencies', 'dependency-inventory', '人工核对依赖清单、锁定版本及既有审查记录。'],
  ['mutation', 'idempotency', '审核正常重复提交时的幂等约定。'],
  ['identity', 'auth-session', '审核认证、会话生命周期及失效策略。'],
  ['roles', 'access-isolation', '审核服务端角色和数据访问范围的定义。'],
  ['cookie-mutation', 'csrf-control', '核对基于 Cookie 的写操作是否具有请求来源保护。'],
  ['file-upload', 'upload-policy', '核对文件上传的大小、类型、存储及访问策略。'],
  ['file-path', 'path-boundary', '核对文件处理接口是否有固定存储边界。'],
  ['redirect', 'redirect-policy', '核对跳转目的地策略及默认拒绝行为。']
] as const;
type Surface = typeof controls[number][0];
type Control = typeof controls[number][1];
type Applicability = 'in-scope' | 'reported-absent' | 'unknown';
const sha = /^sha256:[0-9a-f]{64}$/;
function fail(): never { throw new Error('无效的离线防御审查清单'); }
function obj(v: unknown, keys: string[]): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return fail();
  if (Object.keys(v).length !== keys.length || !keys.every(k => Object.hasOwn(v,k))) return fail();
  return v as Record<string, unknown>;
}
function digest(v: unknown): string {
  if (typeof v !== 'string' || v.length !== 71 || !sha.test(v)) return fail();
  return v;
}
function rows(v: unknown): unknown[] {
  if (!Array.isArray(v) || v.length > controls.length) return fail();
  return v;
}
/** 输入只接受有限大小的 JSON 文本；摘要用于关联已审材料，不证明其可信或已执行。 */
export function prepareDefensiveReview(input: string) {
  if (typeof input !== 'string' || input.length > 16384 || Buffer.byteLength(input) > 16384) return fail();
  const doc = obj(JSON.parse(input) as unknown,['version','sourceDigest','inventoryDigest','surfaces','facts']);
  if (doc.version !== 1) return fail();
  const sourceDigest = digest(doc.sourceDigest), inventoryDigest = digest(doc.inventoryDigest);
  const surfaces = new Map<Surface, boolean>(), facts = new Map<Control,string>();
  for (const row of rows(doc.surfaces)) {
    const {surface,present} = obj(row,['surface','present']);
    const match = controls.find(([s]) => s === surface);
    if (!match || typeof present !== 'boolean' || surfaces.has(match[0])) return fail();
    surfaces.set(match[0],present);
  }
  for (const row of rows(doc.facts)) {
    const {control,artifactDigest} = obj(row,['control','artifactDigest']);
    const match = controls.find(([,c]) => c === control);
    if (!match || surfaces.get(match[0]) !== true || facts.has(match[1])) return fail();
    facts.set(match[1],digest(artifactDigest));
  }
  const checks = controls.map(([surface,control,instruction]) => {
    const present = surfaces.get(surface);
    const applicability: Applicability = present === true ? 'in-scope' : present === false ? 'reported-absent' : 'unknown';
    return {surface,control,instruction,applicability,artifactDigest:facts.get(control) ?? null,
      reviewStatus:'pending-human-review' as const};
  });
  return {version:1 as const,origin:'supplemental-defensive-review' as const,sourceDigest,inventoryDigest,
    executionStatus:'not-run' as const,checks};
}
