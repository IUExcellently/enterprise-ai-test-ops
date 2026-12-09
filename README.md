# AI TestOps

AI 原生、可独立运行的企业级自动化测试基础设施。AI 负责需求分析、测试规划、用例与脚本生成、缺陷分析和调度；测试执行、断言、证据采集、统计和质量门禁由确定性程序负责。

## 当前状态

**开发中，尚未提供测试执行能力。** 目前可用的是测试资产的数据契约与校验：7 类核心资产的 JSON Schema（见 [schemas/README.md](schemas/README.md)）和 `testops validate` 命令。测试执行、证据采集、质量门禁和报告都在计划中，进度见 [docs/roadmap.md](docs/roadmap.md)。
## 校验测试资产
```bash
testops validate <path> [--json]
```
- `<path>` 是文件时，只做解析、Schema 和文档内规则检查，引用不检查。
- `<path>` 是目录时，把该目录视为完整的引用范围，另做引用完整性检查（悬空引用、版本缺失、摘要不一致、循环引用等）。
- 命令只读，不修改、不格式化任何文件，不访问网络，不需要 AI 模型。
- 退出码：`0` 没有错误（可以有警告），`1` 存在错误或超过资源上限，`2` 用法错误（含路径不存在）。
- `--json` 时标准输出只有一个 JSON 对象（`reportVersion: 1`）。
在本仓库中可以用样例资产试运行：
```bash
node bin/testops.js validate src/core/assets/__fixtures__/valid
```

## 环境要求

- Node.js 22.12.0 或更高版本
- Git

## 安装（当前阶段）

当前阶段通过 Git 地址安装。仓库中已包含预构建的 `dist/`，安装时不需要编译，也不需要开发依赖；npm 会从 registry（或你配置的镜像）自动安装 7 个运行时依赖包（`ajv`、`ajv-formats`、`yaml` 及其依赖）：

```bash
npm install -g git+https://github.com/IUExcellently/enterprise-ai-test-ops.git
testops --version
```

可以在地址后加 `#<commit>` 或 `#<tag>` 固定版本。如果仓库设为私有，安装前需要本机 Git 已具备该仓库的访问权限。

当前限制：
- 这只是开发阶段的安装渠道。正式产品会提供带 SHA-256 校验的预构建包，计划中。
- 企业内网和完全离线安装尚未支持；安装需要能访问 npm registry 或镜像来获取运行时依赖。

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
| `npm run verify:install` | 在隔离环境中真实验证 Git 安装、指定 Commit 安装、本地 tarball 安装、重复安装、失败处理和无侵入（需要访问 npm registry 预置运行时依赖缓存，安装本身离线进行） |
| `npm run check:governance` | 只运行规范完整性检查 |
| `npm run gen:assets` | 修改 `schemas/` 后重新生成 `src/core/assets/generated/` 下的类型与内嵌 Schema |

## 文档

- 项目规范：[docs/standards/](docs/standards/)
- 架构决策：[docs/adr/](docs/adr/)
- 路线图：[docs/roadmap.md](docs/roadmap.md)
- AI 工具协作约定：[AGENTS.md](AGENTS.md)

## 许可证

[Apache-2.0](LICENSE)
