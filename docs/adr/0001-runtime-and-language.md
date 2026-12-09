# ADR-0001: 运行时与语言采用 TypeScript + Node.js

- 状态：Accepted
- 日期：2026-12-08

## 背景

AI TestOps 的 Web 执行核心是 Playwright，分发要覆盖 Claude Code、Codex、Kiro、Qoder 等 AI 工具。需要一种语言同时承载核心、CLI、执行适配器和安装器，并能共享类型定义。

## 决策

- 使用 TypeScript（严格模式、ESM），运行于 Node.js 22.12.0 及以上。CI 覆盖 Node 22 与 24。
- TypeScript 锁定在 6.0.x：TypeScript 7 已发布，但 `typescript-eslint` 8.75 的 peer 依赖范围为 `>=4.8.4 <6.1.0`。
- 22.12.0 是 Vitest 5 的最低要求，且该版本起 `require(esm)` 默认可用；Playwright 1.65 起不再在 Node 20 上测试。

## 备选方案

- Python：Playwright 有 Python 版本，但 Reporter API、Test Agents 和 `@playwright/cli` 以 Node 版为准，Agent Skills 生态的分发工具也以 npm 为主。
- Go：适合单文件分发，但 Playwright Go 由社区维护，能力落后于官方版本。

## 取舍与后果

- 好处：与 Playwright 官方能力对齐；核心、CLI、适配器共享类型；npm 分发对 AI 工具用户门槛最低。
- 代价：用户机器需要 Node.js 22.12+；TypeScript 暂不能使用 7.x。
- 重新评估条件：`typescript-eslint` 支持 TypeScript 7 后，通过独立 Change 升级。
