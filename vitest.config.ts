import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'bin/**/*.test.ts', 'scripts/**/*.test.{ts,mjs}', 'examples/**/*.test.mjs'],
    // examples/**/tests/ 是 Playwright 参考套件，只能由 Playwright 执行
    exclude: ['**/node_modules/**', 'dist/**', 'scripts/__fixtures__/**', 'examples/**/tests/**'],
  },
});
