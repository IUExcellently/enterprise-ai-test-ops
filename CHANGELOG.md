# 变更记录

本文件格式遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循[语义化版本](https://semver.org/lang/zh-CN/)。

## [Unreleased]

### Added

- 项目级规范（`docs/standards/`）、首批架构决策记录（`docs/adr/`）和产品路线图（`docs/roadmap.md`）。
- 工程基线：TypeScript、ESLint、Vitest、分层边界检查、依赖许可证检查、规范完整性检查，统一入口 `npm run verify`。
- 最小命令行入口 `testops`（`--version`、`--help`）。
- 分阶段双渠道分发的渠道 A：预构建的 `dist/` 入库，Git 安装不需要编译和开发依赖；`npm run check:dist` 校验构建产物一致性，`npm run check:package` 禁止安装时构建配置。
- `npm run verify:install`：在隔离环境中验证 Git 安装、指定 Commit 安装、`npm pack` 与本地 tarball 安装、重复安装、失败处理和无侵入。
