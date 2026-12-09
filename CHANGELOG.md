# 变更记录

本文件格式遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循[语义化版本](https://semver.org/lang/zh-CN/)。

## [Unreleased]

### Added

- 项目级规范（`docs/standards/`）、首批架构决策记录（`docs/adr/`）和产品路线图（`docs/roadmap.md`）。
- 工程基线：TypeScript、ESLint、Vitest、分层边界检查、依赖许可证检查、规范完整性检查，统一入口 `npm run verify`。
- 最小命令行入口 `testops`（`--version`、`--help`）。
- 分阶段双渠道分发的渠道 A：预构建的 `dist/` 入库，Git 安装不需要编译和开发依赖；`npm run check:dist` 校验构建产物一致性，`npm run check:package` 禁止安装时构建配置。
- `npm run verify:install`：在隔离环境中验证 Git 安装、指定 Commit 安装、`npm pack` 与本地 tarball 安装、重复安装、失败处理和无侵入。
- 7 类核心测试资产（需求、验收标准、测试用例、质量门禁策略、执行记录、证据、缺陷）的公开 JSON Schema（Draft 2020-12，`schemas/`），随包分发并在 `exports` 中列出；TypeScript 类型由 `npm run gen:assets` 从 Schema 生成。执行记录分为测试运行清单 `TestRun` 与用例执行记录 `ExecutionRecord`。
- 资产 ID、内容版本、内容摘要、结构化与固定引用、运行快照契约（ADR-0008），以及运行时依赖与 Schema 选型（ADR-0007）。
- 命令 `testops validate <path> [--json]`：只读校验资产文件，区分单文件与目录模式，检查安全解析、严格 Schema、文档内规则与引用完整性；退出码 `0`/`1`/`2`，JSON 输出 `reportVersion: 1`。
### Changed
- 首次引入运行时依赖 `ajv` 8.20.0、`ajv-formats` 3.0.1、`yaml` 2.9.1（精确版本，`yaml` 从开发依赖移入）。Git 安装与 tarball 安装由 npm 自动安装共 7 个运行时依赖包，因此需要能访问 npm registry 或镜像；仍不编译、不安装开发依赖。
- `npm run check:package` 新增规则：运行时依赖必须使用精确版本号。
- `npm run verify:install` 改为先从公网 registry 预置只含运行时依赖闭包的缓存，再以 `--offline` 安装；断言安装目录的依赖恰好是运行时依赖闭包，并冒烟 `testops validate` 与 Schema 文件。
