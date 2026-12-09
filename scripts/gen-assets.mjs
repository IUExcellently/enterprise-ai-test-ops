#!/usr/bin/env node
// @ts-check
// npm run gen:assets：从 schemas/ 重新生成 src/core/assets/generated/ 下的类型与内嵌 Schema。
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { GENERATED_DIR, generateAssetModules } from './lib/asset-codegen.mjs';
import { repoRoot } from './lib/build.mjs';

const out = join(repoRoot, GENERATED_DIR);
mkdirSync(out, { recursive: true });
const { types, schemas } = await generateAssetModules(repoRoot);
writeFileSync(join(out, 'types.ts'), types);
writeFileSync(join(out, 'schemas.ts'), schemas);
process.stdout.write(`已生成 ${GENERATED_DIR}/types.ts 与 schemas.ts。请与 schemas/ 的修改一起提交。\n`);
