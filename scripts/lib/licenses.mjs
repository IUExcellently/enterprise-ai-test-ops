// @ts-check
// 许可证检查的纯逻辑部分。不读文件、不调用 npm，便于用夹具数据测试。

/**
 * @typedef {object} PackageInfo
 * @property {string} name
 * @property {string} version
 * @property {string | undefined} license  SPDX 表达式；缺失时为 undefined
 * @property {string[]} via  从根包到该包的引入路径（不含根包）
 */

/**
 * @typedef {object} LicenseException
 * @property {string} package
 * @property {string} versionRange
 * @property {string} license
 * @property {string} reason
 * @property {string} approvedBy
 */

/**
 * @typedef {object} LicensePolicy
 * @property {string[]} allow
 * @property {Record<string, string>} conditional  需要登记例外才能通过的许可证，值为使用条件
 * @property {string[]} deny  按前缀匹配，例如 "GPL" 匹配 GPL-2.0、GPL-3.0-only
 * @property {LicenseException[]} exceptions
 */

/**
 * @typedef {object} Finding
 * @property {'allowed' | 'exception' | 'denied' | 'unknown' | 'unlisted' | 'conditional'} verdict
 * @property {PackageInfo} pkg
 * @property {string} detail
 */

/**
 * 判断版本是否匹配例外清单中的版本范围。
 * 只支持 *、精确版本和 4.* / 4.14.* 通配，刻意不实现完整 semver，避免为此引入依赖。
 * @param {string} version
 * @param {string} range
 */
export function matchesVersionRange(version, range) {
  const r = range.trim();
  if (r === '*' || r === '') return true;
  if (!r.includes('*')) return version === r;
  const prefix = r.slice(0, r.indexOf('*'));
  return version.startsWith(prefix);
}

/**
 * 判断 SPDX 表达式是否是"带括号且混用 AND/OR"的复杂形式。
 * 这类表达式按简单规则拆分会改变语义（例如 "GPL-3.0 AND (MIT OR Apache-2.0)"），
 * 因此不做自动判定，要求人工登记例外。
 * @param {string} expression
 */
export function isComplexSpdx(expression) {
  return /[()]/.test(expression) && /\sAND\s/i.test(expression) && /\sOR\s/i.test(expression);
}

/**
 * 把不含括号嵌套歧义的 SPDX 表达式拆成"外层 OR、内层 AND"的二维数组。
 * 调用前应先用 isComplexSpdx 排除复杂表达式。
 * @param {string} expression
 * @returns {string[][]}
 */
export function splitSpdx(expression) {
  return expression
    .replace(/[()]/g, ' ')
    .split(/\s+OR\s+/i)
    .map((alt) =>
      alt
        .split(/\s+AND\s+/i)
        .map((s) => s.trim().replace(/\+$/, ''))
        .filter(Boolean),
    )
    .filter((alt) => alt.length > 0);
}

/**
 * @param {string} id
 * @param {LicensePolicy} policy
 * @returns {'allowed' | 'conditional' | 'denied' | 'unlisted'}
 */
function classifyId(id, policy) {
  if (policy.allow.includes(id)) return 'allowed';
  if (Object.hasOwn(policy.conditional, id)) return 'conditional';
  const upper = id.toUpperCase();
  if (policy.deny.some((d) => upper.startsWith(d.toUpperCase()))) return 'denied';
  return 'unlisted';
}

/**
 * @param {PackageInfo} pkg
 * @param {LicensePolicy} policy
 */
function findException(pkg, policy) {
  return policy.exceptions.find(
    (e) =>
      e.package === pkg.name &&
      matchesVersionRange(pkg.version, e.versionRange) &&
      e.reason.trim() !== '' &&
      e.approvedBy.trim() !== '',
  );
}

/**
 * 评估单个包。
 * @param {PackageInfo} pkg
 * @param {LicensePolicy} policy
 * @returns {Finding}
 */
export function evaluatePackage(pkg, policy) {
  const license = pkg.license?.trim();
  const exception = findException(pkg, policy);

  if (!license || /^(UNLICENSED|UNKNOWN|SEE LICENSE IN)/i.test(license)) {
    if (exception) return { verdict: 'exception', pkg, detail: `许可证未知，已登记例外：${exception.reason}` };
    return { verdict: 'unknown', pkg, detail: '许可证未知' };
  }

  if (isComplexSpdx(license)) {
    if (exception) return { verdict: 'exception', pkg, detail: `${license}，已登记例外：${exception.reason}` };
    return { verdict: 'unlisted', pkg, detail: `${license} 是混用 AND/OR 的复杂表达式，需人工审核并登记例外` };
  }

  const alternatives = splitSpdx(license).map((ids) => ids.map((id) => classifyId(id, policy)));
  // 任一 OR 分支的所有 AND 项都被允许时，整体允许
  if (alternatives.some((alt) => alt.every((v) => v === 'allowed'))) {
    return { verdict: 'allowed', pkg, detail: license };
  }

  if (exception) {
    return { verdict: 'exception', pkg, detail: `${license}，已登记例外：${exception.reason}` };
  }

  const all = alternatives.flat();
  if (all.includes('denied') && alternatives.every((alt) => alt.includes('denied'))) {
    return { verdict: 'denied', pkg, detail: `${license} 属于禁止的许可证系列` };
  }
  if (alternatives.some((alt) => alt.every((v) => v === 'allowed' || v === 'conditional'))) {
    const conds = Object.entries(policy.conditional)
      .filter(([id]) => license.includes(id))
      .map(([id, cond]) => `${id}：${cond}`)
      .join('；');
    return { verdict: 'conditional', pkg, detail: `${license} 需要在例外清单中登记（${conds}）` };
  }
  return { verdict: 'unlisted', pkg, detail: `${license} 不在允许清单中` };
}

/**
 * 评估全部包，按 name@version 去重。
 * @param {PackageInfo[]} packages
 * @param {LicensePolicy} policy
 */
export function evaluateLicenses(packages, policy) {
  /** @type {Map<string, PackageInfo>} */
  const unique = new Map();
  for (const p of packages) {
    const key = `${p.name}@${p.version}`;
    if (!unique.has(key)) unique.set(key, p);
  }
  const findings = [...unique.values()].map((p) => evaluatePackage(p, policy));
  const failures = findings.filter((f) => f.verdict !== 'allowed' && f.verdict !== 'exception');
  return { findings, failures, ok: failures.length === 0 };
}

/**
 * 把未知值收窄为普通对象，便于安全地读取外部 JSON。
 * @param {unknown} value
 * @returns {Record<string, unknown> | undefined}
 */
function asRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? /** @type {Record<string, unknown>} */ (value)
    : undefined;
}

/**
 * 把 npm ls --json --long 的依赖树展开为包列表。
 * @param {unknown} tree
 * @returns {PackageInfo[]}
 */
export function flattenNpmTree(tree) {
  /** @type {PackageInfo[]} */
  const out = [];
  /**
   * @param {unknown} deps
   * @param {string[]} via
   */
  const walk = (deps, via) => {
    const record = asRecord(deps);
    if (!record) return;
    for (const [name, raw] of Object.entries(record)) {
      const node = asRecord(raw);
      const version = node?.['version'];
      if (!node || typeof version !== 'string') continue;
      const path = [...via, `${name}@${version}`];
      out.push({ name, version, license: normalizeLicenseField(node), via: path });
      walk(node['dependencies'], path);
    }
  };
  walk(asRecord(tree)?.['dependencies'], []);
  return out;
}

/**
 * 兼容 package.json 中 license 的几种历史写法。
 * @param {unknown} manifest
 * @returns {string | undefined}
 */
export function normalizeLicenseField(manifest) {
  const m = asRecord(manifest);
  const l = m?.['license'];
  if (typeof l === 'string') return l;
  const lType = asRecord(l)?.['type'];
  if (typeof lType === 'string') return lType;
  const ls = m?.['licenses'];
  if (Array.isArray(ls) && ls.length > 0) {
    const ids = ls
      .map((x) => (typeof x === 'string' ? x : asRecord(x)?.['type']))
      .filter((x) => typeof x === 'string');
    return ids.length > 0 ? ids.join(' OR ') : undefined;
  }
  return undefined;
}
