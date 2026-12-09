// @ts-check
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUNDLED_SCHEMAS } from '../../src/core/assets/generated/schemas.js';
import { ASSET_KINDS, KIND_INFO, schemaIdOf } from '../../src/core/assets/kinds.js';
import { GENERATED_DIR, generateAssetModules, readSchemas, stripConditionals } from './asset-codegen.mjs';
import { repoRoot } from './build.mjs';

/** @param {unknown} node @param {string[]} out */
function collectRefs(node, out = []) {
  if (Array.isArray(node)) node.forEach((n) => collectRefs(n, out));
  else if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      if (k === '$ref' && typeof v === 'string') out.push(v);
      else collectRefs(v, out);
    }
  }
  return out;
}

describe('公开 Schema 契约', () => {
  const schemas = readSchemas(repoRoot);

  it('入库的生成文件与重新生成的结果逐字节一致（修改 Schema 后需运行 npm run gen:assets）', async () => {
    const fresh = await generateAssetModules(repoRoot);
    expect(readFileSync(join(repoRoot, GENERATED_DIR, 'types.ts'), 'utf8')).toBe(fresh.types);
    expect(readFileSync(join(repoRoot, GENERATED_DIR, 'schemas.ts'), 'utf8')).toBe(fresh.schemas);
  });

  it('内嵌 Schema 与 schemas/ 文件内容一致', () => {
    expect(BUNDLED_SCHEMAS).toEqual(schemas.map((s) => s.schema));
  });

  it('每种资产文档都有一个 Draft 2020-12 Schema，$id 符合 urn:ai-testops:schema:<名称>:<版本>', () => {
    const ids = schemas.map((s) => s.schema['$id']);
    for (const kind of ASSET_KINDS) {
      expect(ids).toContain(schemaIdOf(kind));
      const file = schemas.find((s) => s.schema['$id'] === schemaIdOf(kind))?.file;
      expect(file).toBe(`${KIND_INFO[kind].schemaName}.schema.json`);
    }
    for (const s of schemas) {
      expect(s.schema['$schema']).toBe('https://json-schema.org/draft/2020-12/schema');
      expect(String(s.schema['$id'])).toMatch(/^urn:ai-testops:schema:[a-z-]+:\d+$/);
    }
  });

  it('所有 $ref 都指向随包分发的 Schema，不指向网络地址', () => {
    const ids = new Set(schemas.map((s) => String(s.schema['$id'])));
    for (const s of schemas) {
      for (const ref of collectRefs(s.schema)) {
        expect(ref, `${s.file} 中的 ${ref}`).not.toMatch(/^https?:/);
        const [base = '', fragment = ''] = ref.split('#');
        const target = base === '' ? s.schema : schemas.find((x) => x.schema['$id'] === base)?.schema;
        expect(target, `${s.file} 中的 ${ref} 指向未知 Schema`).toBeDefined();
        expect(ids.has(base) || base === '').toBe(true);
        // 逐段解析 JSON Pointer，确认目标定义存在
        let node = /** @type {unknown} */ (target);
        for (const seg of fragment.split('/').filter(Boolean)) node = /** @type {Record<string, unknown>} */ (node)[seg];
        expect(node, `${s.file} 中的 ${ref} 无法解析`).toBeDefined();
      }
    }
  });

  it('类型生成只去掉条件约束，不改变结构字段', () => {
    expect(stripConditionals({ type: 'object', properties: { a: { type: 'string' } }, if: {}, then: {}, anyOf: [{ required: ['a'] }] })).toEqual({
      type: 'object',
      properties: { a: { type: 'string' } },
    });
  });
});
