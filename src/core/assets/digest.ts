import { createHash } from 'node:crypto';

/**
 * 规范化 JSON：对象键按 UTF-16 码元排序、无多余空白。
 * 在 Schema 允许的数据类型（字符串、整数、布尔、对象、数组）上与 RFC 8785 的结果一致。
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    const text = JSON.stringify(value);
    // undefined、函数等无法序列化的值不会出现在已解析的文档中；出现即说明调用方传错了数据
    if (text === undefined) throw new TypeError('无法规范化的值');
    return text;
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const entries = Object.keys(value)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`);
  return `{${entries.join(',')}}`;
}

/**
 * 资产的内容摘要：去掉审核信息 review 后取规范化 JSON 的 SHA-256。
 * 审核状态变化不改变内容摘要，因此批准一个版本不需要提升 version（design D5）。
 */
export function contentDigest(document: Readonly<Record<string, unknown>>): string {
  const { review: _review, ...content } = document;
  return `sha256:${createHash('sha256').update(canonicalJson(content), 'utf8').digest('hex')}`;
}
