// @ts-check
import { expect, test } from 'vitest';
import { checkPackageDocs } from './check-package-docs.mjs';

test('消费端只信包清单内的相对引用，说明中展示的代码块不作文件引用', () => {
  const files = ['README.md', 'skills/demo/SKILL.md', 'LICENSE'];
  const read = (/** @type {string} */ file) => file === 'README.md'
    ? '[产品工作流](skills/demo/SKILL.md) 与 [历史说明](https://example.invalid/docs)\n```md\n[孤立示例](nothing)\n```'
    : '[许可](../../LICENSE) [章节](#section)';
  expect(checkPackageDocs(files, read)).toEqual([]);
  expect(checkPackageDocs(files.filter((p) => p !== 'LICENSE'), read)).toEqual(['skills/demo/SKILL.md → ../../LICENSE']);
});
