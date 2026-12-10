/** 校验问题的严重级别。只有 error 使结果不通过。 */
export type Severity = 'error' | 'warning' | 'info';

/** 问题代码属于 validate --json 的公开契约，只能新增，不能改变已有含义。 */
export type IssueCode =
  // 目标与扫描
  | 'file-unreadable'
  | 'symlink-skipped'
  | 'limit-file-size'
  | 'limit-files'
  | 'limit-total-size'
  | 'limit-directory-depth'
  | 'limit-depth'
  | 'file-name-mismatch'
  // 解析
  | 'parse-encoding'
  | 'parse-syntax'
  | 'parse-multiple-documents'
  | 'parse-alias-forbidden'
  | 'parse-merge-key-forbidden'
  | 'parse-tag-forbidden'
  | 'parse-duplicate-key'
  | 'parse-dangerous-key'
  | 'parse-complex-key'
  // Schema
  | 'kind-unsupported'
  | 'schema-version-unsupported'
  | 'schema-violation'
  // 文档内规则
  | 'duplicate-local-id'
  | 'status-inconsistent'
  | 'attempt-number-sequence'
  | 'attempt-assertions-inconsistent'
  | 'time-order'
  | 'run-configuration-unknown'
  | 'reviewed-api-inconsistent'
  | 'declarative-web-inconsistent'
  | 'declarative-api-inconsistent'
  | 'review-self-approval'
  | 'defect-ledger-invalid'
  // 集合规则
  | 'duplicate-id'
  | 'version-conflict'
  | 'reference-dangling'
  | 'reference-version-missing'
  | 'reference-digest-mismatch'
  | 'reference-kind-mismatch'
  | 'reference-cycle'
  | 'reference-inconsistent'
  | 'execution-not-planned'
  | 'execution-duplicate'
  | 'execution-missing'
  | 'project-mismatch'
  | 'formal-run-unapproved-basis'
  | 'external-link-not-checked'
  // 证据文件
  | 'evidence-file-missing'
  | 'evidence-file-invalid'
  | 'evidence-file-mismatch'
  | 'evidence-file-not-checked';

export interface Issue {
  readonly severity: Severity;
  readonly code: IssueCode;
  /** 相对目标目录的路径，使用 / 分隔；与具体文件无关的问题为空字符串。 */
  readonly file: string;
  /** JSON Pointer，指向出问题的字段。 */
  readonly pointer?: string;
  readonly line?: number;
  readonly column?: number;
  readonly assetId?: string;
  readonly message: string;
}

export function issue(severity: Severity, code: IssueCode, file: string, message: string, extra: Partial<Issue> = {}): Issue {
  return { severity, code, file, message, ...extra };
}

/** 码点顺序比较，不受运行环境区域设置影响。 */
export function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** 按 文件、行、字段位置、代码、说明 排序，保证输出与扫描顺序无关。 */
export function sortIssues(issues: readonly Issue[]): Issue[] {
  return [...issues].sort(
    (a, b) =>
      compareText(a.file, b.file) ||
      (a.line ?? 0) - (b.line ?? 0) ||
      compareText(a.pointer ?? '', b.pointer ?? '') ||
      compareText(a.code, b.code) ||
      compareText(a.message, b.message),
  );
}

/** 把控制字符转义后再输出，防止文件名或键名中的控制字符干扰终端。 */
export function printable(text: string, maxLength = 120): string {
  // eslint-disable-next-line no-control-regex
  const escaped = text.replace(/[\u0000-\u001f\u007f-\u009f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
  return escaped.length > maxLength ? `${escaped.slice(0, maxLength)}…` : escaped;
}

/** JSON Pointer 片段转义（RFC 6901）。 */
export function pointerOf(...segments: readonly (string | number)[]): string {
  return segments.map((s) => `/${String(s).replace(/~/g, '~0').replace(/\//g, '~1')}`).join('');
}
