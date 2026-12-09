// 分层依赖规则，对应 docs/adr/0002-package-layout.md。
// 规则基于路径匹配，因此同一份配置也能用于 scripts/__fixtures__ 下的违规样例测试。
/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      comment: '禁止循环依赖。',
      from: {},
      to: { circular: true },
    },
    {
      name: 'core-is-innermost',
      severity: 'error',
      comment: '核心层只能依赖 shared，不能依赖接入层、执行适配层或外部集成层。',
      from: { path: '(^|/)src/core/' },
      to: { path: '(^|/)src/(interfaces|adapters|integrations)/' },
    },
    {
      name: 'shared-has-no-deps',
      severity: 'error',
      comment: 'shared 不能依赖 src 下任何其他层。',
      from: { path: '(^|/)src/shared/' },
      to: { path: '(^|/)src/(core|interfaces|adapters|integrations)/' },
    },
    {
      name: 'adapters-not-to-interfaces-or-integrations',
      severity: 'error',
      comment: '执行适配层不能依赖接入层或外部集成层。',
      from: { path: '(^|/)src/adapters/' },
      to: { path: '(^|/)src/(interfaces|integrations)/' },
    },
    {
      name: 'integrations-not-to-interfaces-or-adapters',
      severity: 'error',
      comment: '外部集成层不能依赖接入层或执行适配层。',
      from: { path: '(^|/)src/integrations/' },
      to: { path: '(^|/)src/(interfaces|adapters)/' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(^|/)node_modules/' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.json' },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default'],
      extensions: ['.ts', '.js', '.mjs', '.cjs'],
    },
  },
};
