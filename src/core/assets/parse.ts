import { isAlias, isMap, isPair, isScalar, isSeq, LineCounter, parseAllDocuments, type Document } from 'yaml';
import { issue, printable, type Issue, type IssueCode } from './issues.js';
import { LIMITS } from './limits.js';

/** 在任意层级出现都会被拒绝的键：它们可能在后续处理中改写对象原型。 */
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export type ParseResult = { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly issues: readonly Issue[] };

export type AssetFormat = 'yaml' | 'json';

export function formatOfPath(path: string): AssetFormat | undefined {
  if (/\.ya?ml$/.test(path)) return 'yaml';
  if (/\.json$/.test(path)) return 'json';
  return undefined;
}

/** YAML 解析器报错代码到中文说明。只输出说明与位置，不回显源文本。 */
const YAML_ERROR_TEXT: Readonly<Record<string, string>> = {
  DUPLICATE_KEY: '映射中存在重复的键',
  MULTIPLE_DOCS: '一个文件只能包含一个文档',
  BAD_INDENT: '缩进不正确',
  BLOCK_AS_IMPLICIT_KEY: '不允许把块结构用作隐式键',
  MISSING_CHAR: '缺少必需的字符',
  UNEXPECTED_TOKEN: '出现了意外的符号',
  MULTILINE_IMPLICIT_KEY: '隐式键不能跨行',
  TAB_AS_INDENT: '不能用制表符缩进',
};

/**
 * 安全解析资产文件内容（design D10）。
 * 外部输入一律视为不可信：严格 UTF-8、单文档、禁止别名/锚点/合并键/显式标签/重复键/危险键，限制大小和嵌套深度。
 * JSON 文件先用 JSON 语法校验，再交给同一个 YAML 解析器做重复键与结构检查，避免 JSON.parse 静默取最后一个重复键。
 */
export function parseAssetBytes(bytes: Uint8Array, file: string, format: AssetFormat): ParseResult {
  const fail = (code: IssueCode, message: string, extra: Partial<Issue> = {}): ParseResult => ({
    ok: false,
    issues: [issue('error', code, file, message, extra)],
  });
  if (bytes.byteLength > LIMITS.maxFileBytes) {
    return fail('limit-file-size', `文件大小 ${bytes.byteLength} 字节，超过上限 ${LIMITS.maxFileBytes} 字节，未解析`);
  }
  let text: string;
  try {
    // fatal 模式下非法字节序列直接抛错；ignoreBOM 为 false 时开头的 BOM 会被去掉
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    return fail('parse-encoding', '文件不是合法的 UTF-8 编码');
  }
  if (format === 'json') {
    try {
      JSON.parse(text);
    } catch {
      return fail('parse-syntax', '不是合法的 JSON');
    }
  }
  const lineCounter = new LineCounter();
  const docs = parseAllDocuments(text, {
    version: '1.2',
    // core schema 不会把 yes/on 转成布尔值，也不会把日期字符串转成 Date
    schema: format === 'json' ? 'json' : 'core',
    merge: false,
    uniqueKeys: true,
    strict: true,
    prettyErrors: false,
    lineCounter,
  });
  const list: Document.Parsed[] = Array.isArray(docs) ? docs : [];
  const at = (offset: number | undefined): Partial<Issue> => {
    if (offset === undefined) return {};
    const pos = lineCounter.linePos(offset);
    return { line: pos.line, column: pos.col };
  };
  if (!Array.isArray(docs)) {
    // 空文件或只有注释时，parseAllDocuments 返回一个空的结果对象而不是数组
    return fail('parse-syntax', '文件中没有文档');
  }
  if (list.length === 0) return fail('parse-syntax', '文件中没有文档');
  if (list.length > 1) return fail('parse-multiple-documents', '一个文件只能包含一个资产文档', at(list[1]?.range[0]));
  const doc = list[0] as Document.Parsed;
  if (doc.errors.length > 0) {
    // 每类错误只报告最早出现的一处，避免恶意文件产生海量输出
    const firstByCode = new Map<IssueCode, Issue>();
    for (const e of doc.errors) {
      const code = yamlErrorCode(e.code);
      if (firstByCode.has(code)) continue;
      const message =
        code === 'limit-depth' ? `嵌套过深，超过解析器可处理的范围（上限 ${LIMITS.maxNestingDepth} 层）` : (YAML_ERROR_TEXT[e.code] ?? `语法错误（${e.code}）`);
      firstByCode.set(code, issue('error', code, file, message, at(e.pos[0])));
    }
    // 解析器资源耗尽后的其他语法错误都是连带结果，只保留嵌套超限这一条
    const depth = firstByCode.get('limit-depth');
    return { ok: false, issues: depth ? [depth] : [...firstByCode.values()] };
  }
  const structural = checkStructure(doc, file, at);
  if (structural.length > 0) return { ok: false, issues: structural };
  if (doc.contents === null) return fail('parse-syntax', '文件中没有文档');
  // 结构检查已拒绝别名；maxAliasCount 为 0 是第二道防线
  return { ok: true, value: doc.toJS({ maxAliasCount: 0, mapAsMap: false }) as unknown };
}

/** 解析器在深层嵌套时会捕获栈溢出并报告 RESOURCE_EXHAUSTION，这类输入按超过嵌套上限处理。 */
function yamlErrorCode(code: string): IssueCode {
  if (code === 'DUPLICATE_KEY') return 'parse-duplicate-key';
  if (code === 'RESOURCE_EXHAUSTION') return 'limit-depth';
  return 'parse-syntax';
}

type NodeLike = unknown;

/**
 * 迭代遍历 AST（不用递归，避免恶意深层嵌套耗尽调用栈），检查别名、锚点、标签、键与嵌套深度。
 * 同类问题每个文件只报告一次，避免一个恶意文件产生海量输出。
 */
function checkStructure(doc: Document.Parsed, file: string, at: (offset: number | undefined) => Partial<Issue>): Issue[] {
  const found = new Map<IssueCode, Issue>();
  const offsets = new Map<IssueCode, number>();
  // 遍历顺序与源文件顺序不同，因此每类问题保留源文件中最靠前的一处
  const report = (code: IssueCode, message: string, node: NodeLike) => {
    const offset = rangeStart(node) ?? Number.MAX_SAFE_INTEGER;
    if ((offsets.get(code) ?? Number.MAX_SAFE_INTEGER) <= offset && found.has(code)) return;
    offsets.set(code, offset);
    found.set(code, issue('error', code, file, message, at(rangeStart(node))));
  };
  const stack: { node: NodeLike; depth: number }[] = [{ node: doc.contents, depth: 0 }];
  while (stack.length > 0) {
    const { node, depth } = stack.pop() as { node: NodeLike; depth: number };
    if (node === null || node === undefined) continue;
    if (isAlias(node)) {
      report('parse-alias-forbidden', '不允许使用 YAML 别名', node);
      continue;
    }
    if (isScalar(node) || isMap(node) || isSeq(node)) {
      if (node.anchor) report('parse-alias-forbidden', '不允许使用 YAML 锚点', node);
      if (node.tag) report('parse-tag-forbidden', '不允许使用显式标签', node);
    }
    if (isMap(node) || isSeq(node)) {
      if (depth + 1 > LIMITS.maxNestingDepth) {
        report('limit-depth', `嵌套超过 ${LIMITS.maxNestingDepth} 层`, node);
        continue;
      }
      for (const item of node.items) stack.push({ node: item, depth: depth + 1 });
      continue;
    }
    if (isPair(node)) {
      const key = node.key;
      if (isScalar(key) && (typeof key.value === 'string' || typeof key.value === 'number' || typeof key.value === 'boolean')) {
        if (key.tag) report('parse-tag-forbidden', '不允许使用显式标签', key);
        if (key.anchor) report('parse-alias-forbidden', '不允许使用 YAML 锚点', key);
        const name = String(key.value);
        if (name === '<<') report('parse-merge-key-forbidden', '不允许使用合并键 <<', key);
        else if (DANGEROUS_KEYS.has(name)) report('parse-dangerous-key', `不允许使用键 "${printable(name)}"`, key);
      } else if (isAlias(key)) {
        report('parse-alias-forbidden', '不允许使用 YAML 别名', key);
      } else {
        report('parse-complex-key', '映射的键必须是字符串', key);
      }
      // 值与所在映射处于同一层级，深度不增加
      stack.push({ node: node.value, depth });
    }
  }
  return [...found.values()];
}

function rangeStart(node: NodeLike): number | undefined {
  if (node && typeof node === 'object' && 'range' in node) {
    const range = (node as { range?: unknown }).range;
    if (Array.isArray(range) && typeof range[0] === 'number') return range[0];
  }
  return undefined;
}
