// @ts-check
// 从 schemas/*.schema.json 生成核心层使用的类型与内嵌 Schema 模块。
// Schema 文件是唯一事实来源；生成结果入库，并由测试比较"重新生成"与"入库内容"是否逐字节一致，防止两者漂移。
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compile } from 'json-schema-to-typescript';

export const SCHEMA_DIR = 'schemas';
export const GENERATED_DIR = 'src/core/assets/generated';
export const COMMON_SCHEMA_ID = 'urn:ai-testops:schema:common:1';

const BANNER = [
  '// 本文件由 npm run gen:assets 从 schemas/*.schema.json 生成，禁止手工修改。',
  '// Schema 是唯一事实来源；修改 Schema 后重新生成，单元测试会检查两者一致。',
].join('\n');

/**
 * 按文件名排序读取全部 Schema，保证生成结果与文件系统返回顺序无关。
 * @param {string} root 仓库根目录
 * @returns {{ file: string, schema: Record<string, unknown> }[]}
 */
export function readSchemas(root) {
  const dir = join(root, SCHEMA_DIR);
  return readdirSync(dir)
    .filter((f) => f.endsWith('.schema.json'))
    .sort()
    .map((file) => {
      /** @type {unknown} */
      const raw = JSON.parse(readFileSync(join(dir, file), 'utf8'));
      return { file, schema: /** @type {Record<string, unknown>} */ (raw) };
    });
}

/**
 * 把所有 Schema 合并成一个只含 $defs 的文档，并把跨文件引用改写为文档内引用，供类型生成器一次处理。
 * 各资产 Schema 的 $defs 名称不能与公共定义或资产名冲突，冲突时直接失败而不是静默覆盖。
 * @param {{ file: string, schema: Record<string, unknown> }[]} schemas
 */
export function bundleForTypes(schemas) {
  /** @type {Record<string, unknown>} */
  const defs = {};
  /** @type {string[]} */
  const kinds = [];
  const put = (/** @type {string} */ name, /** @type {unknown} */ value) => {
    if (Object.hasOwn(defs, name)) throw new Error(`类型生成：定义名 ${name} 冲突`);
    defs[name] = value;
  };
  for (const { schema } of schemas) {
    const clone = /** @type {Record<string, unknown>} */ (structuredClone(schema));
    const ownDefs = /** @type {Record<string, unknown>} */ (clone['$defs'] ?? {});
    delete clone['$defs'];
    delete clone['$schema'];
    delete clone['$id'];
    if (schema['$id'] === COMMON_SCHEMA_ID) {
      for (const [k, v] of Object.entries(ownDefs)) put(k, v);
      continue;
    }
    for (const [k, v] of Object.entries(ownDefs)) put(k, v);
    const title = String(schema['title']);
    kinds.push(title);
    put(title, clone);
  }
  // 生成器只在根为对象时才输出未被引用的 $defs（例如门禁规则各类型的参数），因此用一个索引对象作为根
  const bundle = {
    title: 'GeneratedTypeIndex',
    description: '仅用于让类型生成器输出全部定义，业务代码不要使用。',
    type: 'object',
    properties: {
      document: { title: 'AssetDocument', description: '任意一种资产文档。', anyOf: kinds.map((k) => ({ $ref: `#/$defs/${k}` })) },
    },
    additionalProperties: false,
    $defs: defs,
  };
  return /** @type {Record<string, unknown>} */ (stripConditionals(rewriteRefs(bundle)));
}

/**
 * 识别"按某个字段的取值选择另一个字段的 Schema"的 if/then 链（例如门禁规则按 type 选择 params），
 * 展开成各取值对应的对象变体，使生成的类型成为可辨识联合，而不是宽泛的 {}。
 * 只处理每个分支都是 if: { properties: { P: { const } } } + then: { properties: { ... } } 的情形，其他情形返回 undefined。
 * @param {Record<string, unknown>} node
 * @returns {Record<string, unknown>[] | undefined}
 */
function discriminatedVariants(node) {
  const allOf = node['allOf'];
  const props = /** @type {Record<string, unknown> | undefined} */ (node['properties']);
  if (!Array.isArray(allOf) || allOf.length === 0 || !props) return undefined;
  /** @param {unknown} v @returns {Record<string, unknown> | undefined} */
  const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? /** @type {Record<string, unknown>} */ (v) : undefined);
  /** @type {Record<string, unknown>[]} */
  const variants = [];
  /** @type {unknown[]} */
  const seen = [];
  /** @type {string | undefined} */
  let discriminator;
  for (const branch of allOf) {
    const b = obj(branch);
    const ifProps = obj(obj(b?.['if'])?.['properties']);
    const thenProps = obj(obj(b?.['then'])?.['properties']);
    const keys = ifProps ? Object.keys(ifProps) : [];
    if (!b || !ifProps || !thenProps || keys.length !== 1 || Object.keys(b).some((k) => k !== 'if' && k !== 'then')) return undefined;
    const key = /** @type {string} */ (keys[0]);
    if (discriminator !== undefined && discriminator !== key) return undefined;
    discriminator = key;
    const cond = obj(ifProps[key]);
    if (!cond || !('const' in cond)) return undefined;
    const { allOf: _allOf, title, ...base } = node;
    const suffix = String(cond['const']).replace(/(^|-)([a-z])/g, (_m, _d, c) => String(c).toUpperCase());
    seen.push(cond['const']);
    variants.push({
      ...base,
      ...(typeof title === 'string' ? { title: `${title}${suffix}` } : {}),
      properties: { ...props, [key]: { const: cond['const'] }, ...thenProps },
    });
  }
  // 只有分支覆盖了判别字段的全部取值时才能展开：否则未覆盖的取值会从类型中消失
  //（例如证据只对 classification 为 public 的情况加了条件，展开后其他密级都无法表示）
  const values = obj(discriminator === undefined ? undefined : props[discriminator])?.['enum'];
  if (!Array.isArray(values) || values.some((v) => !seen.includes(v))) return undefined;
  return variants;
}

/** 只约束"必填组合"或条件的关键字，不改变数据结构。 */
const CONDITIONAL_KEYS = new Set(['if', 'then', 'else', 'not', 'dependentRequired']);

/**
 * 去掉条件约束后再生成类型。生成器会把 if/then、只含 required 的 anyOf 误译成交叉类型或索引签名，
 * 而这些约束本来就只能在运行时校验；去掉后类型略宽于 Schema，但不会与 Schema 冲突（见 design D1）。
 * @param {unknown} node
 * @returns {unknown}
 */
export function stripConditionals(node) {
  if (Array.isArray(node)) return node.map(stripConditionals);
  if (!node || typeof node !== 'object') return node;
  const variants = discriminatedVariants(/** @type {Record<string, unknown>} */ (node));
  if (variants) {
    const n = /** @type {Record<string, unknown>} */ (node);
    return { ...(n['title'] ? { title: n['title'] } : {}), anyOf: variants.map(stripConditionals) };
  }
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const [k, v] of Object.entries(node)) {
    if (CONDITIONAL_KEYS.has(k)) continue;
    if ((k === 'allOf' || k === 'anyOf' || k === 'oneOf') && Array.isArray(v)) {
      const kept = v
        .map(stripConditionals)
        .filter((b) => b && typeof b === 'object' && Object.keys(b).some((key) => key !== 'required'));
      if (kept.length > 0) out[k] = kept;
      continue;
    }
    out[k] = stripConditionals(v);
  }
  return out;
}

/** @param {unknown} node @returns {unknown} */
function rewriteRefs(node) {
  if (Array.isArray(node)) return node.map(rewriteRefs);
  if (node && typeof node === 'object') {
    /** @type {Record<string, unknown>} */
    const out = {};
    for (const [k, v] of Object.entries(node)) {
      out[k] = k === '$ref' && typeof v === 'string' ? v.replace(/^urn:ai-testops:schema:[a-z-]+:\d+#/, '#') : rewriteRefs(v);
    }
    return out;
  }
  return node;
}

/**
 * 生成两个模块的源码文本。
 * @param {string} root
 * @returns {Promise<{ types: string, schemas: string }>}
 */
export async function generateAssetModules(root) {
  const schemas = readSchemas(root);
  const typesBody = await compile(/** @type {any} */ (bundleForTypes(schemas)), 'GeneratedTypeIndex', {
    bannerComment: '',
    additionalProperties: false,
    unreachableDefinitions: true,
    maxItems: -1,
    strictIndexSignatures: true,
    format: true,
    style: { singleQuote: true, printWidth: 120 },
  });
  const types = `${BANNER}\n${typesBody.trimEnd()}\n`;
  const literal = JSON.stringify(
    schemas.map((s) => s.schema),
    null,
    2,
  );
  const schemasModule = `${BANNER}\n\n/** 随包分发的全部 JSON Schema，按文件名排序。 */\nexport const BUNDLED_SCHEMAS: readonly Readonly<Record<string, unknown>>[] = ${literal};\n`;
  return { types, schemas: schemasModule };
}
