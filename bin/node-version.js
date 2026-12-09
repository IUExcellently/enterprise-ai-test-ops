// @ts-check
// 本文件必须保持为不经编译的纯 JavaScript，并只使用旧版本 Node 也能解析的语法，
// 因为它要在确认 Node 版本满足要求之前运行。

/** 产品支持的最低 Node.js 版本，需与 package.json 的 engines.node 保持一致。 */
export const MIN_NODE_VERSION = '22.12.0';

/**
 * 把 "v22.12.0" 或 "22.12.0" 解析为 [主, 次, 修订]，无法解析的部分按 0 处理。
 * @param {string} version
 * @returns {[number, number, number]}
 */
export function parseVersion(version) {
  const parts = (version.replace(/^v/, '').split('-')[0] ?? '').split('.');
  const nums = [0, 1, 2].map((i) => {
    const n = Number.parseInt(parts[i] ?? '0', 10);
    return Number.isNaN(n) ? 0 : n;
  });
  return [nums[0] ?? 0, nums[1] ?? 0, nums[2] ?? 0];
}

/**
 * 判断当前版本是否不低于最低版本。
 * @param {string} current
 * @param {string} [minimum]
 * @returns {boolean}
 */
export function isSupportedNodeVersion(current, minimum = MIN_NODE_VERSION) {
  const a = parseVersion(current);
  const b = parseVersion(minimum);
  for (let i = 0; i < 3; i += 1) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x > y;
  }
  return true;
}
