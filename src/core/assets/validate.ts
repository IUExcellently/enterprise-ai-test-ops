import { checkCollection, type ValidDocument } from './collection.js';
import { contentDigest } from './digest.js';
import { checkDocumentRules } from './document-rules.js';
import type { AssetDocument, Evidence } from './generated/types.js';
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
  /**
   * 检查证据文件（集合模式）。runDir 为运行清单所在目录、location 为证据元数据中的位置，都相对于扫描目标、用 / 分隔。
   * 未提供时（例如内存中的资产集合）证据文件不检查，结果中以 info 声明。
   */
  readonly inspectArtifact?: (runDir: string, location: string, maxBytes?:number) => ArtifactInspection;
}

/** 证据文件检查结果。只读，不解析文件内容。 */
export type ArtifactInspection =
  | { readonly status: 'file'; readonly size: number; readonly digest: string }
  | { readonly status: 'missing' }
  | { readonly status: 'invalid'; readonly reason: string };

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
  return indexAssets(scan).report;
}

/** 校验并返回通过了 Schema 校验的文档，供执行等能力读取资产内容与摘要。报告与 validateAssets 完全相同。 */
export function indexAssets(scan: AssetScan): { report: ValidationReport; documents: readonly ValidDocument[] } {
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
    issues.push(...result.issues, ...checkEvidenceFiles(valid, scan));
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
    for (const d of valid.filter((v) => v.kind === 'Evidence')) {
      issues.push(issue('info', 'evidence-file-not-checked', d.file, '单文件模式不检查证据文件', { assetId: d.document.id }));
    }
  }

  const sorted = sortIssues(issues);
  const count = (s: Issue['severity']) => sorted.filter((i) => i.severity === s).length;
  const byKind: Partial<Record<AssetKind, number>> = {};
  for (const kind of [...new Set(valid.map((d) => d.kind))].sort(compareText)) {
    byKind[kind] = valid.filter((d) => d.kind === kind).length;
  }
  const errors = count('error');
  const report: ValidationReport = {
    mode: scan.mode,
    ok: errors === 0,
    summary: { files: scan.files, documents, validDocuments, byKind, errors, warnings: count('warning'), infos: count('info') },
    references,
    issues: sorted,
  };
  return { report, documents: valid };
}

/**
 * 证据文件完整性（asset-validation "证据文件完整性"）：文件存在、是运行目录内的普通文件，大小与 SHA-256 与元数据一致。
 * 找不到所属运行时不在这里重复报错：悬空的运行引用已由集合规则报告。
 */
function checkEvidenceFiles(valid: readonly ValidDocument[], scan: AssetScan): Issue[] {
  const evidence = valid.filter((d) => d.kind === 'Evidence');
  if (evidence.length === 0) return [];
  const inspect = scan.inspectArtifact;
  if (!inspect) {
    return evidence.map((d) => issue('info', 'evidence-file-not-checked', d.file, '资产来源未提供文件访问，证据文件未检查', { assetId: d.document.id }));
  }
  const runFiles = new Map<string, string>();
  for (const d of valid) if (d.kind === 'TestRun') runFiles.set(d.document.id, d.file);
  const issues: Issue[] = [];
  for (const d of evidence) {
    const ev = d.document as Evidence;
    const runFile = runFiles.get(ev.run.id);
    if (runFile === undefined) continue;
    const runDir = runFile.includes('/') ? runFile.slice(0, runFile.lastIndexOf('/')) : '';
    const at = { pointer: '/location/path', assetId: ev.id };
    const result = inspect(runDir, ev.location.path);
    if (result.status === 'missing') {
      issues.push(issue('error', 'evidence-file-missing', d.file, `证据文件不存在：${ev.location.path}`, at));
    } else if (result.status === 'invalid') {
      issues.push(issue('error', 'evidence-file-invalid', d.file, `证据文件不合法（${result.reason}）：${ev.location.path}`, at));
    } else if (result.size !== ev.size || result.digest !== ev.digest) {
      const what = result.size !== ev.size ? `大小为 ${result.size} 字节，元数据记录为 ${ev.size}` : 'SHA-256 与元数据不一致';
      issues.push(issue('error', 'evidence-file-mismatch', d.file, `证据文件${what}：${ev.location.path}`, at));
    }
  }
  return issues;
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
