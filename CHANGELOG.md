# 变更记录

本文件格式遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循[语义化版本](https://semver.org/lang/zh-CN/)。

## [Unreleased]

- v0.2：归档受限声明式 API v1。预览不运行；正式合成 GET 可产生证据、门禁及回归，已按独立安装包与获批 Qoder 三轮分别验收；不适用于真实系统。
- v0.2：归档 Web 声明式计划的离线预审；回执绑定页面、操作、视口与拟采证据，不启动浏览器，也不是执行许可。

- v0.2：布局探针增加受限的单行 CSS 裁剪与省略号判定；Chromium 双视口覆盖正常、故障、恢复与不可判定。

- v0.2：在独立合成项目持久化待审任务；新进程可恢复同一份需求、草案和提议范围，发生漂移即拒绝，不继承任何执行授权。
- v0.2：为正式证据入库增加单件和单轮累计限额；缺件阻断严格门禁，保留已观察事实及已入库附件。临时原件、并发和运行时硬配额仍未实现。

- v0.2 独立开发候选：可信执行前只读核验临时卷和运行卷可用空间，无法核实或不足则拒绝启动，不等于硬配额。报告新增同次运行多配置疑似缺陷组，保留各候选及原证据，不认定同根因、不改变门禁。

- v0.2 独立开发：新增不执行的审核摘要交接与整页横向溢出探针；alpha.2 制品和原验收分开。

## [0.1.0-alpha.2]（本地候选，未发布）

- 从零安装：在包内 README 中给出自然语言接入说明。项目 Skill 自带可运行的草案例子；检查包内引用，验证消费者安装、预演、初始化及草案例子。
- 证据报告增加只读容量盘点，按已核验记录统计逻辑大小；不限制采集，不删除或归档证据，不改变门禁。
- 修复项目初始化常规失败时的恢复路径，保留来源不明的已有文件。
- alpha.1 和 alpha.2 分开验收；公开 Git HTTPS 实装记录不等于正式版本包已发布。
- Qoder 1.0.46 / macOS ARM64 为已验证的主动调用宿主（已有可信合成测试）；Codex、Claude Code、Kiro 按各自证据保留适配预览。


## [0.1.0-alpha.1]（历史开发候选）

- 建立 `0.1.0-alpha.1` 候选版本。该记录只证明这一历史候选，不替代 alpha.2 或正式发布。

### Added

- 新增项目级 `testops setup`：只读预演检查运行时、初始化与 Skill 冲突；显式 `--apply` 写入并回读，不安装依赖或启动浏览器。
- 新增带 SHA-256、Git 来源和许可证清单的本地版本化候选制作流程。

- 项目级规范（`docs/standards/`）、首批架构决策记录（`docs/adr/`）和产品路线图（`docs/roadmap.md`）。
- 工程基线：TypeScript、ESLint、Vitest、分层边界检查、依赖许可证检查、规范完整性检查，统一入口 `npm run verify`。
- 最小命令行入口 `testops`（`--version`、`--help`）。
- 分阶段双渠道分发的渠道 A：预构建的 `dist/` 入库，Git 安装不需要编译和开发依赖；`npm run check:dist` 校验构建产物一致性，`npm run check:package` 禁止安装时构建配置。
- `npm run verify:install`：在隔离环境中验证 Git 安装、指定 Commit 安装、`npm pack` 与本地 tarball 安装、重复安装、失败处理和无侵入。
- 7 类核心测试资产（需求、验收标准、测试用例、质量门禁策略、执行记录、证据、缺陷）的公开 JSON Schema（Draft 2020-12，`schemas/`），随包分发并在 `exports` 中列出；TypeScript 类型由 `npm run gen:assets` 从 Schema 生成。执行记录分为测试运行清单 `TestRun` 与用例执行记录 `ExecutionRecord`。
- 资产 ID、内容版本、内容摘要、结构化与固定引用、运行快照契约（ADR-0008），以及运行时依赖与 Schema 选型（ADR-0007）。
- 命令 `testops validate <path> [--json]`：只读校验资产文件，区分单文件与目录模式，检查安全解析、严格 Schema、文档内规则与引用完整性；退出码 `0`/`1`/`2`，JSON 输出 `reportVersion: 1`。
- 示例被测应用 `examples/demo-target-app/`（只在仓库内使用，不进入安装包）：登录与锁定、分页与查询、表单校验、角色权限、状态流转、接口错误提示、移动端布局；8 个可按 ID 开启的预埋缺陷与独立的已知缺陷清单，浏览器端看不到缺陷信息；接口延迟与暂时不可用两种异常控制；需要控制令牌的数据重置接口；39 个测试资产与 15 个参考 Playwright 测试。
- `npm run verify:demo`：基准自检，依次执行正常模式、逐个缺陷模式和回归正常模式，输出检出、漏报、误报矩阵；需要 Chromium，不纳入 `npm run verify`。
- 命令 `testops run <assets-dir> --playwright-config <file> --base-url <url>`：资产校验、生产环境拒绝、Playwright 解析、用例映射（标签 `@<用例 ID>`）与审核检查全部通过后，才独占创建运行目录；写入运行快照、运行清单、执行记录与证据，结束后对运行目录重新做完整校验。`--json` 输出 `reportVersion: 1`。
- 执行记录：每次重试是一次尝试并全部保留，重试后通过为 Flaky；没有断言的通过记为 Error；计划内没有结果的项记为 Not Run；整体超时或收到中止信号时终止整个进程组，运行清单为 `aborted`。
- 证据：截图、Trace、录像等按尝试分别保存，大小与 SHA-256 根据运行目录中的实际文件计算并复核；二进制证据标为机密、未脱敏；文本日志与文本附件按规则脱敏（含 `--secret-env` 声明的环境变量值）；POSIX 上目录 0700、文件 0600。
- ADR-0009：Playwright 执行架构与执行安全模型（不是代码沙箱）。
- `testops gate` 与 `testops report`：读取、核验既有运行，使用同一份固定快照执行确定性门禁和输出 JSON、Markdown、HTML、JUnit 报告，并从真实失败生成候选缺陷；不会修改执行或审核记录。
- `testops run --defect-ledger` 支持在运行前固定已审核的完整本地缺陷台账；`no-open-defects` 使用该快照判定，缺失、未审或篡改不放行。
- `ai-testops/playwright/ui-occlusion`：新增无点击副作用的交互遮挡探测，已用桌面及窄屏的正常与合成遮挡场景验证；未宣称整页视觉回归。
- 新增独立测试区 `init` 和只读 `doctor`；新增项目级 Codex Skill 安装/状态与只读 `trace`，可核对需求到用例和脚本声明的链路。
- 新增 `testops draft`，从受限的本地提纲创建未批准草案，保留需求追溯缺口，不执行脚本或覆盖既有资产。
- 新增只读人工例外签名核验、专用前缀安装生命周期、四工具项目级 Skill 管理和摘要绑定的声明式合成表单执行。

### Fixed

- 引擎全局异常或终结不可核验时，正式运行不再记为正常完成；现有执行事实保留。
- 正式运行尊重固定资产引用的版本和摘要；重复用例或同一运行混用同 ID 的版本在预检拒绝。
- Playwright 预检和正式执行只继承必要系统变量与明确传入的测试变量；凭证用 `--secret-env NAME`。
- 项目级 Skill 用内容收据识别未改动的旧版并支持升级，保留用户修改和来源不明的旧文件。


### Changed
- **BREAKING**：`testops validate` 目录模式新增证据文件检查（文件存在、是运行目录内的普通文件、大小与 SHA-256 与元数据一致），新增错误代码 `evidence-file-missing`、`evidence-file-invalid`、`evidence-file-mismatch` 与信息代码 `evidence-file-not-checked`。只有证据元数据、没有证据文件的目录会从通过变为不通过。
- 正式运行的审核依据优先取该运行自己的快照；当前文件后来被批准，不再改变历史运行的判断。
- 运行清单 Schema 新增可选字段 `execution`（执行引擎与版本、脚本摘要、重试次数、超时），格式版本仍为 1。
- 类型生成：只有分支覆盖判别字段全部取值时才把 `if/then` 链展开为联合类型（此前证据类型被错误地收窄为只能是 `public`）。
- 示例应用的 Playwright 配置优先读取 `TESTOPS_BASE_URL`。
- 首次引入运行时依赖 `ajv` 8.20.0、`ajv-formats` 3.0.1、`yaml` 2.9.1（精确版本，`yaml` 从开发依赖移入）。Git 安装与 tarball 安装由 npm 自动安装共 7 个运行时依赖包，因此需要能访问 npm registry 或镜像；仍不编译、不安装开发依赖。
- `npm run check:package` 新增规则：运行时依赖必须使用精确版本号。
- `npm run verify:install` 改为先从公网 registry 预置只含运行时依赖闭包的缓存，再以 `--offline` 安装；断言安装目录的依赖恰好是运行时依赖闭包，并冒烟 `testops validate` 与 Schema 文件。
- 新增开发依赖 `@playwright/test` 1.65.2（精确版本，Apache-2.0），只用于参考测试套件，不随产品分发；运行时依赖不变。
- 类型检查、代码检查与单元测试纳入 `examples/` 中的服务端代码与测试。
