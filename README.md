# AI TestOps

AI 原生、可独立运行的企业级自动化测试基础设施。AI 负责需求分析、测试规划、用例与脚本生成、缺陷分析和调度；测试执行、断言、证据采集、统计和质量门禁由确定性程序负责。

## 当前状态

**开发中，尚未提供任何测试能力。** 目前只有工程骨架和一个最小命令行入口（`testops --version`、`testops --help`）。计划中的能力和进度见 [docs/roadmap.md](docs/roadmap.md)。

## 环境要求

- Node.js 22.12.0 或更高版本
- Git

## 安装（当前阶段）

当前阶段通过 Git 地址安装。仓库中已包含预构建的 `dist/`，安装时不需要编译，也不需要开发依赖：

```bash
npm install -g git+https://github.com/IUExcellently/enterprise-ai-test-ops.git
testops --version
```

可以在地址后加 `#<commit>` 或 `#<tag>` 固定版本。如果仓库设为私有，安装前需要本机 Git 已具备该仓库的访问权限。

当前限制：
- 这只是开发阶段的安装渠道。正式产品会提供带 SHA-256 校验的预构建包，计划中。
- 企业内网和完全离线安装尚未支持。

## 从源码开发

```bash
npm ci
npm run build:dist
node bin/testops.js --version
```

修改 `src/` 后必须运行 `npm run build:dist`，并把 `dist/` 的变化一起提交。`dist/` 是生成的文件，不要手工修改。

常用命令：

| 命令 | 作用 |
|---|---|
| `npm run verify` | 统一验证：类型检查、代码检查、单元测试、分层边界、许可证、安装清单、构建产物一致性、规范完整性 |
| `npm run verify:install` | 在隔离环境中真实验证 Git 安装、指定 Commit 安装、本地 tarball 安装、重复安装、失败处理和无侵入 |
| `npm run check:governance` | 只运行规范完整性检查 |

## 文档

- 项目规范：[docs/standards/](docs/standards/)
- 架构决策：[docs/adr/](docs/adr/)
- 路线图：[docs/roadmap.md](docs/roadmap.md)
- AI 工具协作约定：[AGENTS.md](AGENTS.md)

## 许可证

[Apache-2.0](LICENSE)
