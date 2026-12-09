# Proposal

## Why

AI TestOps 目前只有一个空的 OpenSpec 骨架：没有项目级规范、架构决策记录、工程工具链和产品路线图，后续每个 Change 都缺少可依据的约束和统一的验证入口。安装体验和证据驱动是产品的核心原则，必须在第一个 Change 里就固化，而不是等功能写完再补。

## What Changes

- 新增长期有效的项目级规范文档：愿景与产品范围、架构原则、开发与测试规范、安全与证据规范、数据与 API 约定、Skill 与 Agent 协作规范、安装与分发规范、版本与弃用策略、文档规范、质量门禁原则、禁止事项。
- 新增架构决策记录（ADR）机制，并记录首批决策：TypeScript + Node 运行时、单包分层结构、Git 公网地址分发、文件优先存储、Playwright 作为 Web 执行核心、许可证策略。
- 新增产品路线图，列出后续 Change 的拆分、依赖关系和 v0.1 完成定义。
- 在 `openspec/config.yaml` 中写入精简的项目上下文和各产出物规则，指向上述规范。
- 新增仓库根目录的 `AGENTS.md`，供参与本仓库开发的 AI 工具读取统一约束；另加只引用 `AGENTS.md` 的 `CLAUDE.md`，因为 Claude Code 只读取 `CLAUDE.md`。
- 新增工程基线：`package.json`（npm、Node 引擎约束）、TypeScript、ESLint、Vitest、分层边界检查、第三方许可证检查、统一验证命令 `npm run verify`。
- 新增可执行的最小 CLI 骨架（仅 `--version` 与 `--help`），用于从第一天起验证安装分发路径。
- 采用"分阶段双渠道"分发：当前阶段把预构建的 `dist/` 入库，用户从 Git 地址安装时不需要编译、不需要开发依赖（渠道 A）；正式产品以带校验和的预构建 tarball 为主要分发渠道（渠道 D），在后续企业分发 Change 中实现，本 Change 只验证本地打包与 tarball 安装链路。
- 新增构建产物一致性检查：源码是唯一事实来源，`dist/` 必须与干净重新构建的结果逐字节一致，并纳入 `npm run verify` 和 CI。
- 新增安装清单检查：禁止 `package.json` 中出现会让 npm 在 Git 安装时触发构建或开发依赖安装的生命周期脚本和工作区配置，并校验 `bin`、`files`、`exports` 等入口都指向实际交付的文件。
- 新增隔离环境中的真实安装验证：Git 安装、指定 Commit 安装、本地 tarball 安装、重复安装、安装失败处理、不访问 npm registry、不依赖开发者本地依赖与缓存、不修改用户已有配置与业务目录。
- 新增 `LICENSE`（Apache-2.0）、`README.md` 骨架、`.gitignore`、`.editorconfig`、`CHANGELOG.md`。
- 新增 GitHub Actions CI 配置（macOS、Linux、Windows）。本 Change 只在本地验证，远程 CI 运行需在获得推送授权后进行。

## Capabilities

### New Capabilities

- `project-governance`: 项目级规范、ADR、路线图和 OpenSpec 上下文的存在性与格式要求，以及自动化的规范完整性检查。
- `engineering-baseline`: 统一的构建、类型检查、代码检查、单元测试、分层边界检查、依赖许可证检查入口，构建产物一致性与安装清单检查，以及可从 Git 地址和本地 tarball 安装并运行的最小 CLI 骨架。

### Modified Capabilities

无。

## Impact

- 新增文件集中在仓库根目录、`docs/`、`src/`、`scripts/`、`.github/workflows/`，以及 `openspec/config.yaml`。
- 引入开发依赖：`typescript`（锁定 6.0.x，因为 `typescript-eslint` 8.75 尚不支持 TypeScript 7）、`eslint`、`typescript-eslint`、`vitest`、`@types/node`、`dependency-cruiser`、`yaml`。均为 MIT、ISC 或 Apache-2.0 许可证。
- 不引入任何运行时测试依赖（Playwright 等留到后续 Change）。
- 不修改 `.claude/`、`.kiro/`、`.qoder/`、`.agents/` 下已有的 OpenSpec 命令与 Skill。
- 不涉及任何外部服务、远程推送或发布操作；正式 Release、企业制品仓库、离线安装包不在本 Change 范围内。
- `dist/` 入库后，开发者修改源码必须运行 `npm run build:dist` 重新生成产物，否则 `npm run verify` 失败。
- 对三项原则的影响：独立运行不受影响；零侵入方面，安装验证会证明安装不修改用户业务目录和 npm 配置；安装体验方面，Git 安装不再需要编译和开发依赖。
