// @ts-check
// 预埋缺陷的开关与浏览器资源裁剪（design D2）。
// 浏览器资源中的缺陷分支在发送前就被裁剪掉，页面里看不到缺陷 ID 和开关，避免在浏览器中探索的智能体直接读到答案。
import { readFileSync } from 'node:fs';

export const CATALOG_URL = new URL('../defects/catalog.json', import.meta.url);

/** 缺陷 ID 格式：kd- 加两位数字。 */
export const DEFECT_ID_PATTERN = /^kd-\d{2}$/;

/**
 * 分支标记：`/* @defect kd-07 *\/ 有缺陷的写法 /* @else *\/ 正确的写法 /* @end *\/`。
 * 不支持嵌套；正常分支可以为空。
 */
const MARKER = /\/\*\s*@defect\s+([a-z0-9-]+)\s*\*\/([\s\S]*?)\/\*\s*@else\s*\*\/([\s\S]*?)\/\*\s*@end\s*\*\//g;
const ANY_MARKER = /\/\*\s*@(?:defect|else|end)\b/;

/** @returns {string[]} 清单中登记的缺陷 ID */
export function loadCatalogIds() {
  /** @type {unknown} */
  const raw = JSON.parse(readFileSync(CATALOG_URL, 'utf8'));
  if (typeof raw !== 'object' || raw === null || !Array.isArray(/** @type {{ defects?: unknown }} */ (raw).defects)) {
    throw new Error('缺陷清单格式错误：缺少 defects 数组');
  }
  const defects = /** @type {unknown[]} */ (/** @type {{ defects: unknown[] }} */ (raw).defects);
  return defects.map((d) => {
    const id = typeof d === 'object' && d !== null ? /** @type {{ id?: unknown }} */ (d).id : undefined;
    if (typeof id !== 'string' || !DEFECT_ID_PATTERN.test(id)) throw new Error('缺陷清单格式错误：存在不合法的缺陷 ID');
    return id;
  });
}

export class UnknownDefectError extends Error {}

/**
 * @typedef {object} DefectSet
 * @property {(id: string) => boolean} has
 * @property {number} size
 */

/**
 * 按启动参数创建缺陷集合。未知 ID 直接报错：静默忽略会让"以为开了缺陷"的一轮实际在正常模式下运行。
 * @param {readonly string[]} ids
 * @param {readonly string[]} [known]
 * @returns {DefectSet}
 */
export function createDefectSet(ids, known = loadCatalogIds()) {
  const unknown = ids.filter((id) => !known.includes(id));
  if (unknown.length > 0) throw new UnknownDefectError(`未知的缺陷 ID：${unknown.join(', ')}`);
  const enabled = new Set(ids);
  return {
    has: (id) => {
      // 服务端代码里写错 ID 时立即暴露，而不是永远返回 false
      if (!known.includes(id)) throw new UnknownDefectError(`代码引用了未登记的缺陷 ID：${id}`);
      return enabled.has(id);
    },
    size: enabled.size,
  };
}

/**
 * 按已开启的缺陷裁剪浏览器资源，返回不含任何标记的内容。
 * @param {string} source
 * @param {DefectSet} defects
 */
export function renderVariant(source, defects) {
  const out = source.replace(MARKER, (_m, /** @type {string} */ id, /** @type {string} */ buggy, /** @type {string} */ correct) => {
    if (ANY_MARKER.test(buggy) || ANY_MARKER.test(correct)) throw new Error(`缺陷分支不支持嵌套：${id}`);
    return defects.has(id) ? buggy : correct;
  });
  if (ANY_MARKER.test(out)) throw new Error('存在不完整的缺陷分支标记');
  return out;
}

/**
 * 列出源码中引用的缺陷 ID，用于检查清单与实现一致。
 * @param {string} source
 * @returns {string[]}
 */
export function referencedDefectIds(source) {
  /** @type {Set<string>} */
  const ids = new Set();
  for (const m of source.matchAll(/@defect\s+([a-z0-9-]+)/g)) ids.add(m[1] ?? '');
  for (const m of source.matchAll(/defects\.has\('([a-z0-9-]+)'\)/g)) ids.add(m[1] ?? '');
  return [...ids].sort();
}
