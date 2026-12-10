// 执行安全的确定性判断与文本脱敏（design D8、D9）。纯函数，不做 I/O。

/** 表示生产环境的标识。按"标签"匹配，避免把 product、prdemo 之类误判为生产。 */
const PRODUCTION_LABELS = ['prod', 'production', 'prd'];

/**
 * 检查测试环境是否允许执行。返回问题列表，为空表示允许。
 * 没有"强制访问生产环境"的选项：默认禁止访问生产环境（04 号规范），需要时应先通过 OpenSpec 设计授权机制。
 */
export function checkTargetEnvironment(envId: string, baseUrl: string): string[] {
  const problems: string[] = [];
  let url: URL | undefined;
  try {
    url = new URL(baseUrl);
  } catch {
    problems.push('测试环境地址不是合法的 URL');
  }
  if (url && url.protocol !== 'http:' && url.protocol !== 'https:') problems.push('测试环境地址只支持 http 与 https');
  if (url && (url.username !== '' || url.password !== '')) problems.push('测试环境地址不能包含用户名或密码，凭证请通过环境变量提供');
  const labels = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (labels(envId).some((l) => PRODUCTION_LABELS.includes(l))) problems.push(`环境标识 ${envId} 表明是生产环境，默认禁止执行`);
  if (url && labels(url.hostname).some((l) => PRODUCTION_LABELS.includes(l))) {
    problems.push(`测试环境主机名 ${url.hostname} 表明是生产环境，默认禁止执行`);
  }
  return problems;
}

export const REDACTED = '[REDACTED]';
/** 脱敏规则版本，写入证据元数据的 redaction.method。 */
export const REDACTION_METHOD = 'testops-text-rules-v1';

const RULES: readonly RegExp[] = [
  // HTTP 头：Authorization、Proxy-Authorization、Cookie、Set-Cookie 的整个值
  /((?:proxy-)?authorization|set-cookie|cookie)(\s*[:=]\s*)([^\r\n]+)/gi,
  // Bearer / Basic 令牌
  /\b(bearer|basic)(\s+)([A-Za-z0-9._~+/=-]{8,})/gi,
  // 键值对：password=xxx、"token": "xxx"、api_key: xxx
  /((?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key)["']?)(\s*[:=]\s*["']?)([^\s"',;&}]+)/gi,
];

/**
 * 文本脱敏：先按原文替换已声明的密钥值，再应用通用规则。
 * 无法识别未声明、格式不固定的敏感数据，因此二进制证据不依赖本函数，而以密级控制（spec "敏感数据保护"）。
 */
export function redactText(text: string, secrets: readonly string[]): string {
  let out = text;
  // 长的先替换，避免一个密钥是另一个的子串时只替换了一部分
  for (const secret of [...secrets].filter((s) => s.length >= 4).sort((a, b) => b.length - a.length)) {
    out = out.split(secret).join(REDACTED);
  }
  for (const rule of RULES) out = out.replace(rule, (_m, key: string, sep: string) => `${key}${sep}${REDACTED}`);
  return out;
}

/** 把任意文本收窄为 Schema 中的单行短文本：去掉控制字符，截断到 200 个字符。 */
export function toShortText(text: string, fallback: string): string {
  // eslint-disable-next-line no-control-regex
  const clean = text.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
  const value = clean.length > 0 ? clean : fallback;
  return value.length > 200 ? `${value.slice(0, 199)}…` : value;
}

/** 收窄为多行文本：保留换行与制表符，去掉其他控制字符和 ANSI 颜色码，截断到给定长度。 */
export function toText(text: string, fallback: string, max = 20000): string {
  // eslint-disable-next-line no-control-regex
  const clean = text.replace(/\u001b\[[0-9;]*[A-Za-z]/g, '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  const value = clean.length > 0 ? clean : fallback;
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}
