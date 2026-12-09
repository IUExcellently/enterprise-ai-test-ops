import { checkCollection, type ValidDocument } from './collection.js';
import { contentDigest } from './digest.js';
import { checkDocumentRules } from './document-rules.js';
import type { AssetDocument } from './generated/types.js';
import { compareText, issue, sortIssues, type Issue } from './issues.js';
import { KIND_INFO, type AssetKind } from './kinds.js';
import { formatOfPath, parseAssetBytes } from './parse.js';
import { listReferences } from './references.js';
import { createSchemaValidator, type SchemaResult } from './schema.js';

/** 一个待校验的文件：相对目标目录的路径（/ 分隔）与原始字节。 */
export interface AssetEntry {
  readonly path: string;
  readonly bytes: Uint8Array;
}

/**
 * 资产来源端口：由外层（例如文件系统适配器）扫描后提供。核心层不做文件 I/O。
 * issues 是扫描阶段发现的问题（超限、符号链接、无法读取等），files 是发现的资产文件总数（含未读取的）。
 */
export interface AssetScan {
  readonly mode: 'file' | 'collection';
  readonly entries: readonly AssetEntry[];
  readonly issues: readonly Issue[];
  readonly files: number;
}

export interface ValidationReport {
  readonly mode: 'file' | 'collection';
  readonly ok: boolean;
  readonly summary: {
    readonly files: number;
    readonly documents: number;
    readonly validDocuments: number;
    readonly byKind: Readonly<Partial<Record<AssetKind, number>>>;
    readonly errors: number;
    readonly warnings: number;
    readonly infos: number;
  };
  readonly references: {
    readonly checked: boolean;
    readonly total: number;
    readonly resolved: number;
    readonly unresolved: number;
    readonly notChecked: number;
    readonly external: number;
  };
  readonly issues: readonly Issue[];
}

let sharedValidator: ((value: unknown, file: string) => SchemaResult) | undefined;

/** Schema 编译有一定开销，进程内只编译一次。 */
function schemaValidator(): (value: unknown, file: string) => SchemaResult {
  sharedValidator ??= createSchemaValidator();
  return sharedValidator;
}

/**
 * 校验入口（design D11）。单文件模式只做解析、Schema 与文档内规则，引用一律不检查；
 * 集合模式把扫描范围视为完整的引用范围，再做集合规则。结果与输入顺序无关。
 */
export function validateAssets(scan: AssetScan): ValidationReport {
  const issues: Issue[] = [...scan.issues];
  const valid: ValidDocument[] = [];
  let documents = 0;
  let validDocuments = 0;
  const entries = [...scan.entries].sort((a, b) => compareText(a.path, b.path));
  for (const entry of entries) {
    const format = formatOfPath(entry.path);
    if (!format) continue;
    const parsed = parseAssetBytes(entry.bytes, entry.path, format);
    if (!parsed.ok) {
      issues.push(...parsed.issues);
      continue;
    }
    documents += 1;
    const checked = schemaValidator()(parsed.value, entry.path);
    if (!checked.ok) {
      issues.push(...checked.issues);
      continue;
    }
    const ruleIssues = checkDocumentRules(checked.document, entry.path);
    issues.push(...ruleIssues, ...fileNameIssues(entry.path, checked.document));
    if (ruleIssues.length === 0) validDocuments += 1;
    const doc = checked.document;
    valid.push({
      file: entry.path,
      kind: checked.kind,
      document: doc,
      ...(KIND_INFO[checked.kind].versioned ? { digest: contentDigest(doc as unknown as Record<string, unknown>) } : {}),
    });
  }

  let references: ValidationReport['references'];
  if (scan.mode === 'collection') {
    const result = checkCollection(valid);
    issues.push(...result.issues);
    references = { checked: true, ...result.references, notChecked: 0 };
  } else {
    let total = 0;
    let external = 0;
    for (const d of valid) {
      const refs = listReferences(d.document);
      total += refs.references.length;
      external += refs.externalLinks.length;
    }
    references = { checked: false, total, resolved: 0, unresolved: 0, notChecked: total, external };
  }

  const sorted = sortIssues(issues);
  const count = (s: Issue['severity']) => sorted.filter((i) => i.severity === s).length;
  const byKind: Partial<Record<AssetKind, number>> = {};
  for (const kind of [...new Set(valid.map((d) => d.kind))].sort(compareText)) {
    byKind[kind] = valid.filter((d) => d.kind === kind).length;
  }
  const errors = count('error');
  return {
    mode: scan.mode,
    ok: errors === 0,
    summary: { files: scan.files, documents, validDocuments, byKind, errors, warnings: count('warning'), infos: count('info') },
    references,
    issues: sorted,
  };
}

/** 文件名约定：<id>.<扩展名> 或 <id>@<version>.<扩展名>（design D9）。不符合只报警告。 */
function fileNameIssues(path: string, doc: AssetDocument): Issue[] {
  const base = path.slice(path.lastIndexOf('/') + 1).replace(/\.(ya?ml|json)$/, '');
  const allowed = [doc.id];
  if ('version' in doc) allowed.push(`${doc.id}@${doc.version}`);
  if (allowed.includes(base)) return [];
  return [
    issue('warning', 'file-name-mismatch', path, `文件名建议为 ${allowed.map((a) => `${a}.yaml`).join(' 或 ')}`, { assetId: doc.id }),
  ];
}
