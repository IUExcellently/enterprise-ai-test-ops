import { Ajv2020, type ErrorObject, type ValidateFunction } from 'ajv/dist/2020.js';
import addFormatsModule from 'ajv-formats';
import { BUNDLED_SCHEMAS } from './generated/schemas.js';
import type { AssetDocument } from './generated/types.js';
import { issue, printable, type Issue } from './issues.js';
import { ASSET_KINDS, isAssetKind, schemaIdOf, SUPPORTED_SCHEMA_VERSION, type AssetKind } from './kinds.js';

// ajv-formats 以 CommonJS 发布，在 NodeNext 下默认导入得到的是 module.exports，真正的插件函数在 default 上
const addFormats = addFormatsModule.default;

export type SchemaResult =
  | { readonly ok: true; readonly kind: AssetKind; readonly document: AssetDocument }
  | { readonly ok: false; readonly kind?: AssetKind; readonly issues: readonly Issue[] };

/**
 * 创建 Schema 校验器（design D2）。
 * 严格模式、报告全部错误、不做类型转换、不删字段、不填默认值、不加载任何远程 Schema；
 * strictRequired 关闭，因为 if/then 中按条件追加 required 是标准写法，开启后会误报。
 * 只注册 Schema 实际使用的 date-time（要求带时区）与 uri 两种 format，未注册的 format 会在编译时失败。
 */
export function createBundledAjv(): Ajv2020 {
  const ajv = new Ajv2020({
    strict: true,
    strictRequired: false,
    allErrors: true,
    coerceTypes: false,
    useDefaults: false,
    removeAdditional: false,
    validateFormats: true,
    // 关闭日志，避免编译期提示写到 CLI 输出中
    logger: false,
  });
  addFormats(ajv, { mode: 'full', formats: ['date-time', 'uri'] });
  for (const schema of BUNDLED_SCHEMAS) ajv.addSchema(schema);
  return ajv;
}

export function createSchemaValidator(): (value: unknown, file: string) => SchemaResult {
  const ajv=createBundledAjv();
  const validators = new Map<AssetKind, ValidateFunction>();
  for (const kind of ASSET_KINDS) {
    const fn = ajv.getSchema(schemaIdOf(kind));
    if (!fn) throw new Error(`内置 Schema 缺失：${schemaIdOf(kind)}`);
    validators.set(kind, fn);
  }

  return (value, file) => {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      return { ok: false, issues: [issue('error', 'schema-violation', file, '资产文档必须是一个对象')] };
    }
    const record = value as Record<string, unknown>;
    const kind = record['kind'];
    const assetId = typeof record['id'] === 'string' ? printable(record['id'], 64) : undefined;
    const extra = assetId === undefined ? {} : { assetId };
    if (!isAssetKind(kind)) {
      const message = kind === undefined ? '缺少字段 "kind"' : `不支持的资产种类，kind 必须是 ${ASSET_KINDS.join('、')} 之一`;
      return { ok: false, issues: [issue('error', 'kind-unsupported', file, message, { pointer: '/kind', ...extra })] };
    }
    const version = record['schemaVersion'];
    if (typeof version === 'number' && Number.isInteger(version) && version !== SUPPORTED_SCHEMA_VERSION) {
      return {
        ok: false,
        kind,
        issues: [
          issue('error', 'schema-version-unsupported', file, `不支持的 schemaVersion ${version}，当前只支持 ${SUPPORTED_SCHEMA_VERSION}`, {
            pointer: '/schemaVersion',
            ...extra,
          }),
        ],
      };
    }
    const validate = validators.get(kind) as ValidateFunction;
    if (validate(value)) return { ok: true, kind, document: value as AssetDocument };
    return { ok: false, kind, issues: toIssues(validate.errors ?? [], file, extra) };
  };
}

/**
 * 把 Ajv 错误转成问题列表。只使用 Schema 中的信息（字段名、允许值、格式名），不回显用户数据的值。
 * if 关键字的"必须匹配 then"是对具体错误的重复说明，予以过滤。
 */
function toIssues(errors: readonly ErrorObject[], file: string, extra: Partial<Issue>): Issue[] {
  const seen = new Set<string>();
  const out: Issue[] = [];
  for (const e of errors) {
    if (e.keyword === 'if') continue;
    const { pointer, message } = describe(e);
    const key = `${pointer}\u0000${message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(issue('error', 'schema-violation', file, message, { pointer, ...extra }));
  }
  return out;
}

function describe(e: ErrorObject): { pointer: string; message: string } {
  const p = e.params as Record<string, unknown>;
  const at = e.instancePath;
  switch (e.keyword) {
    case 'required':
      return { pointer: `${at}/${String(p['missingProperty'])}`, message: `缺少必填字段 "${String(p['missingProperty'])}"` };
    case 'additionalProperties':
      return { pointer: at, message: `不允许的字段 "${printable(String(p['additionalProperty']), 64)}"` };
    case 'dependentRequired':
      return {
        pointer: at,
        message: `填写 "${String(p['property'])}" 时必须同时填写 "${String(p['missingProperty'])}"`,
      };
    case 'type':
      return { pointer: at, message: `类型必须是 ${String(p['type'])}` };
    case 'enum':
      return { pointer: at, message: `取值必须是以下之一：${(p['allowedValues'] as unknown[]).map(String).join('、')}` };
    case 'const':
      return { pointer: at, message: `取值必须是 ${JSON.stringify(p['allowedValue'])}` };
    case 'format':
      return { pointer: at, message: formatMessage(String(p['format'])) };
    case 'pattern':
      return { pointer: at, message: `格式不符合要求（${String(p['pattern'])}）` };
    case 'minLength':
      return { pointer: at, message: `长度不能少于 ${String(p['limit'])} 个字符` };
    case 'maxLength':
      return { pointer: at, message: `长度不能超过 ${String(p['limit'])} 个字符` };
    case 'minItems':
      return { pointer: at, message: `至少需要 ${String(p['limit'])} 项` };
    case 'maxItems':
      return { pointer: at, message: `不能超过 ${String(p['limit'])} 项` };
    case 'minimum':
      return { pointer: at, message: `不能小于 ${String(p['limit'])}` };
    case 'maximum':
      return { pointer: at, message: `不能大于 ${String(p['limit'])}` };
    case 'minProperties':
      return { pointer: at, message: '至少需要填写一个字段' };
    case 'uniqueItems':
      return { pointer: at, message: '存在重复项' };
    case 'anyOf':
      return { pointer: at, message: '至少需要满足一种可选的字段组合' };
    case 'not':
      return { pointer: at, message: '当前状态下不允许出现该字段组合' };
    case 'false schema':
      return { pointer: at, message: '不允许出现该字段' };
    default:
      return { pointer: at, message: `不满足约束 ${e.keyword}` };
  }
}

function formatMessage(format: string): string {
  if (format === 'date-time') return '必须是带时区的 RFC 3339 日期时间，例如 2026-12-09T10:00:00+08:00';
  if (format === 'uri') return '必须是合法的 URI';
  return `必须符合格式 ${format}`;
}
