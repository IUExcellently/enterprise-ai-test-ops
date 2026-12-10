# Proposal

## Why

资产模型和示例应用都已就绪，但 AI TestOps 还不能执行任何测试：没有执行入口，没有把 Playwright 结果转成执行记录的程序，也没有写入运行快照和证据文件。v0.1 闭环中的"执行测试、记录证据"这一段目前是空的，后续的门禁、报告和缺陷报告都要以真实执行记录为输入。

## What Changes

- 新增命令 `testops run <assets-dir>`：校验资产、解析用例与 Playwright 测试的映射、执行前置检查、创建运行、执行、采集证据、写入执行记录，最后对生成的记录重新做一次完整校验。
- 用例与脚本映射：Playwright 测试用标签 `@<测试用例 ID>` 声明它实现的用例；一个测试只能对应一个用例，一个用例在每个 Playwright 项目中只能对应一个测试。Playwright 项目即配置矩阵中的一项。
- 运行目录 `runs/<run-id>/`：独占创建，已存在时拒绝；先写快照（固定引用的资产原样复制，含审核信息）和运行清单，再写执行记录与证据；运行清单最终状态为 `completed` 或 `aborted`。
- 执行记录：每个"用例 x 配置"一条；每次 Playwright 重试是一次尝试，首次失败和后续重试都保留；`test.step` 映射为步骤，断言映射为断言；没有任何断言的通过记为 Error；计划内但没有结果的项写为 Not Run 并写明原因。
- 证据：截图、Trace、录像、错误上下文和测试输出日志复制到 `artifacts/`，按实际文件计算 SHA-256 和大小；无法可靠脱敏的二进制证据标为机密、未脱敏；文本日志按规则脱敏后写入。
- 执行安全：只访问 `--base-url` 指定的测试环境，拒绝生产环境标识；正式运行只执行已批准的用例；探索运行执行未批准用例需要显式参数；整体超时后终止整个进程组；文档如实说明这不是代码沙箱。
- Playwright 从用户项目中解析，不是 AI TestOps 的运行时依赖；缺失时给出安装提示。`validate` 等命令不受影响。
- **BREAKING（`validate` 行为收紧）**：目录校验新增证据文件检查（文件存在、在运行目录内、大小与 SHA-256 与元数据一致）；正式运行的审核依据优先取该运行自己的快照。此前只有元数据、没有证据文件的目录会从通过变为不通过。
- 运行清单 Schema 新增可选字段 `execution`（执行引擎与版本、脚本文件摘要、重试次数），向后兼容，格式版本仍为 1。
- 示例应用的 Playwright 配置改为优先读取 `TESTOPS_BASE_URL`，使同一套参考测试既能由基准自检运行，也能由 `testops run` 运行。

## Capabilities

### New Capabilities

- `test-execution`: `testops run` 的输入、前置检查、映射、运行目录、执行记录、状态转换、重试与 Flaky、异常与中断、执行安全、输出与退出码。
- `evidence-capture`: 证据文件的采集、存放、完整性摘要、脱敏与密级、访问约束。

### Modified Capabilities

- `asset-validation`: "引用完整性检查"中正式运行的审核依据改为优先使用运行快照；新增"证据文件完整性"需求。
- `test-asset-model`: "运行、执行、尝试与步骤"增加运行清单记录执行引擎、脚本摘要和重试设置。

## Impact

- 新增 `src/core/run/`（计划、结果转换、状态映射、脱敏，纯函数）、`src/adapters/playwright/`（Reporter、执行器、配置包装）、`src/adapters/fs-run-store/`（运行目录、快照、证据写入）、`src/interfaces/cli/run.ts`，以及对应测试。
- 修改 `schemas/test-run.schema.json` 与生成文件、`src/core/assets/`（证据文件检查、快照优先、集合索引导出）、`src/adapters/fs-asset-source/`（证据文件摘要）、测试夹具、`examples/demo-target-app/playwright.config.mjs`、`README.md`、`CHANGELOG.md`、`docs/roadmap.md`；新增 ADR-0009。
- 公开契约：新增 `run` 子命令及其 `--json` 输出（`reportVersion: 1`）；`TestRun` 新增可选字段；`validate` 新增错误代码。已有退出码含义不变。
- 无新增运行时依赖。Playwright 是用户项目自己的依赖，AI TestOps 只在执行时从用户项目解析它。
- 对三项原则的影响：
  - 独立运行：执行、记录、证据全部由确定性程序完成，不需要 AI 模型。
  - 零侵入：不修改用户项目中的任何文件；包装配置、临时输出和运行目录都写在用户指定的运行目录中。
  - 安装体验：核心安装不变；只做 `validate` 的用户不需要 Playwright 和浏览器。
- 需要用户授权的点：执行测试时访问的测试环境由用户通过 `--base-url` 指定，AI TestOps 不会自行选择环境；被执行的脚本是用户项目中的代码，执行即视为用户授权运行这些代码。
