// 测试辅助：加载合法样例、按路径修改单个文档、运行校验。只供测试使用，不进入构建产物。
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { contentDigest } from '../digest.js';
import type { Issue } from '../issues.js';
import { validateAssets, type AssetEntry, type ValidationReport } from '../validate.js';

export const VALID_DIR = fileURLToPath(new URL('./valid', import.meta.url));
export const RUN_ID = 'run-01jf3k8z9q4w7m2n5p6r8t0v1x';
export const RUN_DIR = `runs/${RUN_ID}`;
export const EXE_FLAKY = `${RUN_DIR}/executions/exe-01jf3k8zaa4w7m2n5p6r8t0v1a.json`;
export const EXE_PASSED = `${RUN_DIR}/executions/exe-01jf3k8zab4w7m2n5p6r8t0v1b.json`;
export const EVIDENCE = `${RUN_DIR}/evidence/ev-01jf3k8zac4w7m2n5p6r8t0v1c.json`;
export const RUN_FILE = `${RUN_DIR}/${RUN_ID}.json`;
export const DEFECT = 'defects/def-01jf3k8zad4w7m2n5p6r8t0v1d.yaml';

const encoder = new TextEncoder();

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

/** 合法样例目录中的全部资产文件。 */
export function loadValidEntries(): AssetEntry[] {
  return walk(VALID_DIR)
    .filter((p) => /\.(ya?ml|json)$/.test(p))
    .map((p) => ({ path: relative(VALID_DIR, p).split(sep).join('/'), bytes: readFileSync(p) }));
}

// 测试需要自由修改样例的任意字段来构造非法输入，因此这里刻意使用 any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Doc = Record<string, any>;

/** 读出某个样例文档的对象形式。 */
export function readDoc(entries: readonly AssetEntry[], path: string): Doc {
  const entry = entries.find((e) => e.path === path);
  if (!entry) throw new Error(`样例中没有 ${path}`);
  return parse(new TextDecoder().decode(entry.bytes)) as Doc;
}

/** 把对象写成 JSON 文本（JSON 也是合法的 YAML，因此可以保留原扩展名）。 */
export function entryOf(path: string, doc: unknown): AssetEntry {
  return { path, bytes: encoder.encode(JSON.stringify(doc, null, 2)) };
}

export function textEntry(path: string, text: string): AssetEntry {
  return { path, bytes: encoder.encode(text) };
}

/** 修改样例中某个文档，返回新的条目列表。 */
export function mutate(entries: readonly AssetEntry[], path: string, change: (doc: Doc) => void): AssetEntry[] {
  const doc = readDoc(entries, path);
  change(doc);
  return entries.map((e) => (e.path === path ? entryOf(path, doc) : e));
}

export function digestOf(doc: Doc): string {
  return contentDigest(doc);
}

export function validateCollection(entries: readonly AssetEntry[]): ValidationReport {
  return validateAssets({ mode: 'collection', entries, issues: [], files: entries.length });
}

export function validateFile(entry: AssetEntry): ValidationReport {
  return validateAssets({ mode: 'file', entries: [entry], issues: [], files: 1 });
}

export function codesOf(report: ValidationReport, severity: Issue['severity'] = 'error'): string[] {
  return report.issues.filter((i) => i.severity === severity).map((i) => i.code);
}
