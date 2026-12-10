import { directoryLink, fileLink } from '../../../scripts/lib/test-link-fixtures.js';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LIMITS, validateAssets } from '../../core/assets/index.js';
import { VALID_DIR } from '../../core/assets/__fixtures__/helpers.js';
import { scanAssetPath, ScanTargetError } from './scan.js';

let tmp: string;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'aitestops-scan-'));
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const copyValid = () => {
  const dir = join(tmp, 'assets');
  cpSync(VALID_DIR, dir, { recursive: true });
  return dir;
};
const codes = (dir: string, severity = 'error') =>
  validateAssets(scanAssetPath(dir))
    .issues.filter((i) => i.severity === severity)
    .map((i) => i.code);

/** 目录下全部文件的路径与内容快照，用来证明校验是只读的。 */
function snapshot(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else out.set(p, readFileSync(p, 'base64'));
    }
  };
  walk(dir);
  return out;
}

describe('文件系统扫描', () => {
  it('合法样例目录扫描后校验通过，路径相对目标目录', () => {
    const dir = copyValid();
    const scan = scanAssetPath(dir);
    expect(scan.mode).toBe('collection');
    expect(scan.files).toBe(15);
    expect(scan.entries.every((e) => !e.path.startsWith('/') && !e.path.includes('\\'))).toBe(true);
    expect(validateAssets(scan).ok).toBe(true);
  });

  it('只读：对包含错误的目录校验前后文件完全一致', () => {
    const dir = copyValid();
    writeFileSync(join(dir, 'broken.yaml'), 'kind: [\n');
    const before = snapshot(dir);
    expect(validateAssets(scanAssetPath(dir)).ok).toBe(false);
    expect(snapshot(dir)).toEqual(before);
  });

  it('文件链接指向目录外：不读取目标，报告警告', (ctx) => {
    const dir = copyValid();
    const outside = join(tmp, 'outside.yaml');
    writeFileSync(outside, 'kind: Requirement\n');
    fileLink(ctx, outside, join(dir, 'link.yaml'));
    const scan = scanAssetPath(dir);
    expect(scan.entries.some((e) => e.path.startsWith('link'))).toBe(false);
    expect(scan.issues.map((i) => [i.severity, i.code, i.file])).toEqual([['warning', 'symlink-skipped', 'link.yaml']]);
    expect(validateAssets(scan).ok).toBe(true);
  });

  it('目录链接指向目录外：不读取目标，报告警告', () => {
    const dir = copyValid();
    directoryLink(tmp, join(dir, 'link-dir'));
    const scan = scanAssetPath(dir);
    expect(scan.entries.some((e) => e.path.startsWith('link'))).toBe(false);
    expect(scan.issues.map((i) => `${i.severity} ${i.code} ${i.file}`)).toEqual([
      'warning symlink-skipped link-dir',
    ]);
    expect(validateAssets(scan).ok).toBe(true);
  });

  it('跳过隐藏目录、node_modules 和 artifacts，其他资产文件不会被静默忽略', () => {
    const dir = copyValid();
    for (const d of ['.git', 'node_modules', 'runs/x/artifacts']) {
      mkdirSync(join(dir, d), { recursive: true });
      writeFileSync(join(dir, d, 'junk.json'), '{"not": "an asset"}');
    }
    writeFileSync(join(dir, 'README.md'), '# 说明\n');
    expect(codes(dir)).toEqual([]);
    writeFileSync(join(dir, 'typo.yaml'), 'schemaVersion: 1\nkind: Requirment\nid: req-typo\n');
    expect(codes(dir)).toEqual(['kind-unsupported']);
  });

  it('超大文件不解析，结果不通过', () => {
    const dir = copyValid();
    writeFileSync(join(dir, 'big.yaml'), Buffer.alloc(2 * 1024 * 1024, 0x61));
    expect(codes(dir)).toEqual(['limit-file-size']);
  });

  it('目录深度超限时停止扫描并报错', () => {
    let d = join(tmp, 'deep');
    for (let i = 0; i <= LIMITS.maxDirectoryDepth; i += 1) d = join(d, `d${i}`);
    mkdirSync(d, { recursive: true });
    expect(codes(join(tmp, 'deep'))).toEqual(['limit-directory-depth']);
  });

  it('文件数量超限时停止扫描并报错', () => {
    const dir = join(tmp, 'many');
    mkdirSync(dir);
    for (let i = 0; i <= LIMITS.maxFiles; i += 1) writeFileSync(join(dir, `f${i}.json`), '{}');
    const scan = scanAssetPath(dir);
    expect(scan.issues.map((i) => i.code)).toEqual(['limit-files']);
    expect(scan.files).toBe(LIMITS.maxFiles);
    expect(validateAssets(scan).ok).toBe(false);
  }, 60_000);

  it('扫描顺序与创建顺序无关', () => {
    const a = join(tmp, 'a');
    const b = join(tmp, 'b');
    mkdirSync(a);
    mkdirSync(b);
    for (const n of ['z', 'm', 'a']) writeFileSync(join(a, `${n}.json`), '{}');
    for (const n of ['a', 'm', 'z']) writeFileSync(join(b, `${n}.json`), '{}');
    expect(JSON.stringify(validateAssets(scanAssetPath(a)))).toBe(JSON.stringify(validateAssets(scanAssetPath(b))));
  });

  it('单文件模式：路径只保留文件名', () => {
    const scan = scanAssetPath(join(VALID_DIR, 'test-cases', 'tc-login-001.yaml'));
    expect(scan.mode).toBe('file');
    expect(scan.entries.map((e) => e.path)).toEqual(['tc-login-001.yaml']);
  });

  it('目标路径不存在或扩展名不受支持时抛出用法错误', () => {
    expect(() => scanAssetPath(join(tmp, 'nope'))).toThrow(ScanTargetError);
    writeFileSync(join(tmp, 'a.txt'), 'x');
    expect(() => scanAssetPath(join(tmp, 'a.txt'))).toThrow(/不支持的文件类型/);
  });
});

describe('证据文件完整性', () => {
  const RUN = 'runs/run-01jf3k8z9q4w7m2n5p6r8t0v1x';
  const ART = `${RUN}/artifacts/exe-01jf3k8zaa4w7m2n5p6r8t0v1a/attempt-1/submit.png`;

  it('合法样例中的证据文件存在且摘要一致', () => {
    expect(codes(copyValid())).toEqual([]);
  });

  it('证据文件缺失', () => {
    const dir = copyValid();
    rmSync(join(dir, ART));
    expect(codes(dir)).toEqual(['evidence-file-missing']);
  });

  it('证据文件被篡改', () => {
    const dir = copyValid();
    const file = join(dir, ART);
    const bytes = readFileSync(file);
    bytes[bytes.length - 1] = (bytes.at(-1) ?? 0) ^ 0xff;
    writeFileSync(file, bytes);
    expect(codes(dir)).toEqual(['evidence-file-mismatch']);
    writeFileSync(file, Buffer.concat([bytes, Buffer.from('x')]));
    expect(validateAssets(scanAssetPath(dir)).issues.find((i) => i.code === 'evidence-file-mismatch')?.message).toContain('大小');
  });

  it('证据文件是符号链接：不读取目标，判为不合法', (ctx) => {
    const dir = copyValid();
    const file = join(dir, ART);
    const outside = join(tmp, 'outside.png');
    cpSync(file, outside);
    rmSync(file);
    fileLink(ctx, outside, file);
    expect(codes(dir)).toEqual(['evidence-file-invalid']);
  });

  it('中间目录是指向运行目录外的符号链接：判为不合法', () => {
    const dir = copyValid();
    const exeDir = join(dir, `${RUN}/artifacts/exe-01jf3k8zaa4w7m2n5p6r8t0v1a`);
    const outside = join(tmp, 'outside-dir');
    cpSync(exeDir, outside, { recursive: true });
    rmSync(exeDir, { recursive: true });
    directoryLink(outside, exeDir);
    expect(codes(dir)).toEqual(['evidence-file-invalid']);
  });

  it('单文件模式声明证据文件未检查', () => {
    const dir = copyValid();
    const r = validateAssets(scanAssetPath(join(dir, `${RUN}/evidence/ev-01jf3k8zac4w7m2n5p6r8t0v1c.json`)));
    expect(r.ok).toBe(true);
    expect(r.issues.map((i) => i.code)).toContain('evidence-file-not-checked');
  });
});
