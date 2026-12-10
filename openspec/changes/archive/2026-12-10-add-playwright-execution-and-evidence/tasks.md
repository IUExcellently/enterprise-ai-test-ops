# Tasks

## 1. 契约与校验

- [x] 1.1 `schemas/test-run.schema.json` 增加可选 `execution`，运行 `npm run gen:assets`；测试覆盖"记录执行信息"场景；验证 `asset-codegen` 一致性测试通过
- [x] 1.2 核心层导出 `indexAssets`；`checkFormalBasis` 优先使用本运行快照；测试覆盖"快照为草稿、当前文件已批准"
- [x] 1.3 证据文件完整性：`AssetScan.inspectArtifact` 端口、文件系统实现（不跟随符号链接、限定运行目录、流式摘要）、核心比较；更新合法夹具使其包含真实证据文件；测试覆盖缺失、篡改、符号链接、单文件模式声明未检查；验证 `npm run verify` 通过

## 2. 核心层：运行

- [x] 2.1 `src/core/run/`：环境安全判断、脱敏、计划构建（映射检查、配置推导）、事件到执行记录与证据元数据的转换（D5 状态映射、Not Run、步骤与断言）；单元测试覆盖 spec 中"执行记录与状态转换""用例与脚本映射""敏感数据保护"的场景；验证测试通过

## 3. 适配层

- [x] 3.1 `src/adapters/playwright/`：Reporter（逐行事件）、包装配置、Playwright 解析、执行器（进程组、超时、信号）；用示例应用做真实集成测试
- [x] 3.2 `src/adapters/fs-run-store/`：独占创建、快照复制、原子写入、证据复制与摘要核对、权限；临时目录测试覆盖"运行目录已存在"

## 4. CLI

- [x] 4.1 `testops run`：参数、前置检查、编排、输出、退出码；`--help`；单元测试覆盖用法错误、资产校验失败、生产环境、缺少 Playwright、正式运行含未批准用例、映射失败
- [x] 4.2 示例应用配置改为优先读取 `TESTOPS_BASE_URL`；基准自检仍全部符合

## 5. 真实执行验证

- [x] 5.1 正常模式：对示例应用执行 `testops run`，15 条执行记录全部 Passed，`testops validate` 通过，截图与摘要可复核
- [x] 5.2 缺陷模式：开启一个 UI 缺陷执行，失败记录有失败断言、截图和 Trace；`--retries 1` 时两次尝试都保留
- [x] 5.3 中断与超时：用很短的 `--timeout` 执行，运行为 `aborted`、未执行项为 Not Run、无残留进程；重试后通过记为 Flaky（用示例应用的暂时不可用控制构造）
- [x] 5.4 篡改证据文件后 `testops validate` 报错；用户项目文件执行前后一致；运行目录中不含声明的密钥值

## 6. 文档与归档

- [x] 6.1 新增 ADR-0009（执行架构与安全模型）；更新 `README.md`（run 用法、安全边界说明）、`CHANGELOG.md`（BREAKING 标注）、`docs/roadmap.md`
- [x] 6.2 运行 `npm run verify`、`npm run verify:install`、`npm run verify:demo`、`openspec-cn validate add-playwright-execution-and-evidence --strict`；编写 `verification.md`（真实输出、Scenario 对应、未验证项）；归档
