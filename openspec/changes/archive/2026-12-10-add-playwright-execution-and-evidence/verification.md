# 验证记录：add-playwright-execution-and-evidence

本文件只记录真实执行过的命令和结果。未执行或无法执行的项目列在"未验证项"中。

## 1. 运行环境

| 项目 | 值 |
|---|---|
| 操作系统 | macOS 27.2（darwin arm64） |
| Node.js / npm | v22.18.0 / 10.9.3 |
| Playwright | `@playwright/test` 1.65.2，Chromium 159.0.8154.6（修订版 1255） |
| 日期 | 2026-12-09 |

## 2. 统一验证与专项验证

| 命令 | 结果 |
|---|---|
| `npm run verify` | 退出码 0；8 个步骤全部通过；23 个测试文件、386 个用例通过（上一个 Change 归档时为 344 个） |
| `node scripts/verify-install.mjs --report …` | 10 个场景全部通过；tarball 49 个文件，包含 `dist/adapters/playwright/reporter.js`；运行时依赖闭包仍为 7 个包。原始诊断输出仅保留在本地 |
| `node scripts/verify-demo.mjs --report …` | 11 轮全部符合（参考套件的 Playwright 配置改为优先读取 `TESTOPS_BASE_URL` 后，基准自检行为不变）。原始诊断输出仅保留在本地 |
| `openspec-cn validate add-playwright-execution-and-evidence --strict` | 通过 |

`verify` 第一次运行时 `dist-check.test.mjs` 中"连续构建两次"的用例在 5 秒默认超时处失败。单独运行耗时 1.8 秒；与新增的、会启动 Playwright 子进程的集成测试并行时超时。处理方式：为这个执行两次真实 `tsc` 构建的用例单独设置 30 秒时间预算，断言不变。

## 3. 对示例应用的真实执行（任务 5.1 至 5.4）

完整输出原始诊断输出仅保留在本地。

| 场景 | 结果 |
|---|---|
| A 正常模式 | 退出码 0；15 条执行记录全部 Passed；`testops validate <运行目录>` 通过（68 个文档、125 个引用全部解析）；声明为 `--secret-env` 的控制令牌在运行目录中出现 0 次 |
| B 开启 kd-07，`--retries 1` | 退出码 1；`tc-users-005` 为 Failed，两次尝试都是 Failed 且各自保留失败断言（`Expect "toHaveText"`）；两次尝试各有截图、Trace（机密、未脱敏）和错误上下文（机密、已脱敏）；用 Python 对每份证据重新计算 SHA-256，不一致 0 份；`validate` 通过 |
| C 整体超时 `--timeout 3`（示例应用加 400ms 接口延迟） | 退出码 1；运行清单 `aborted`，原因类别 `timeout`；1 条 Passed、14 条 Not Run；与该运行相关的残留进程 0 个；`validate` 通过 |
| D 篡改证据文件（追加 1 个字节） | `validate` 报 `evidence-file-mismatch`（大小 19052 与 19051 不一致），退出码 1；恢复后通过 |
| 用户项目不被修改 | `examples/demo-target-app/` 全部文件（不含 node_modules）的摘要在 A 至 D 前后都是 `651b458f3c74e8b4` |

## 4. 从安装包执行（`evidence/installed-run.log`）

`npm pack` 后安装到临时前缀，用安装后的 `testops run` 执行示例应用：15 条全部 Passed，退出码 0，安装后的 `testops validate` 校验运行目录通过。README 中的命令按原样执行，结果相同。

第一次尝试时 README 示例使用端口 4173，被本机一个与本项目无关的 node 进程占用，示例应用启动失败；15 个用例因重置接口返回 404 全部记为 Error，没有一条被记为 Passed，这也说明环境故障被如实记录。随后把 README 示例端口改为 4199 并重新执行。

## 5. 集成测试（`src/interfaces/cli/run.integration.test.ts`）

在临时目录中构造一个独立的用户项目，真实启动 Playwright 执行（不需要浏览器）：

- 正式运行、`--retries 1`、`--secret-env`：通过 1、重试后通过记为 Flaky（尝试为 Failed、Passed）、没有断言记为 Error（`no-assertions`）、跳过记为 Skipped、失败记为 Failed（两次尝试都保留）、没有用例标签的测试没有执行；运行目录的文本文件中不含密钥值和 Bearer 令牌；运行目录单独校验没有任何错误或警告；`.work/` 已删除；用户项目文件前后一致。
- `--json`：标准输出可解析为一个 JSON 对象。
- `--timeout 3` 执行一个 60 秒的测试：30 秒内结束，运行为 `aborted`，Not Run 1 条，没有残留进程，运行目录校验通过。
- 前置检查失败时不创建运行目录：生产环境、正式运行包含未批准用例、正式运行没有门禁、用例没有对应测试、资产校验失败、项目中没有 Playwright、用法错误（退出码 2）。

开发中发现并修复的问题：
- macOS 上 `/var` 是 `/private/var` 的符号链接，脚本路径比较必须使用真实路径。
- Playwright 的错误上下文附件（Markdown）包含断言消息原文；改为对文本附件脱敏后写入。断言的自定义消息会成为步骤标题，也改为脱敏。
- 类型生成把证据的密级错误地收窄为只能是 `public`：只对 `public` 加了条件的 `if/then` 被当作完整的判别分支展开。已修正生成器。

## 6. Scenario 与测试的对应

| spec | Scenario | 对应测试或检查 |
|---|---|---|
| test-execution | 资产校验失败、生产环境、项目中没有 Playwright、正式运行包含未批准用例 | 集成测试"前置检查失败时不创建运行目录"；`run.test.ts`"生产环境与不合法地址被拒绝" |
| test-execution | 用例没有对应测试、一个测试带两个用例标签 | `run.test.ts`"用例与脚本映射"；集成测试"用例没有对应测试" |
| test-execution | 运行目录已存在 | `store.test.ts`"运行目录已存在时拒绝" |
| test-execution | 用例升级后历史运行可解析、记录可通过校验 | 第 3 节各场景的 `validate`；运行目录自带快照，单独校验即可解析全部固定引用；`collection.test.ts`"用例升级后有快照" |
| test-execution | 重试后通过、没有断言的测试、运行中途进程被终止、多个配置 | 集成测试；第 3 节 C；`run.test.ts`"多个配置分别产生执行记录" |
| test-execution | 不修改用户项目、整体超时 | 集成测试；第 3 节摘要对比与 C |
| test-execution | 存在失败用例、JSON 输出 | 第 3 节 B；集成测试 |
| evidence-capture | 失败尝试的证据、重试的证据分别保留 | 第 3 节 B；`run.test.ts`"附件按尝试分别保存" |
| evidence-capture | 摘要来自实际文件 | `store.test.ts`"摘要与大小来自运行目录中的实际文件"；第 3 节 B 的 Python 复核 |
| evidence-capture | 日志中的令牌、截图密级 | 集成测试的脱敏断言；`run.test.ts`"日志中的令牌与声明的密钥被替换"；第 3 节 B |
| asset-validation | 快照为草稿、当前文件已批准 | `collection.test.ts` 同名用例 |
| asset-validation | 证据文件缺失、被篡改、是符号链接 | `scan.test.ts`"证据文件完整性"；第 3 节 D |
| test-asset-model | 记录执行信息 | `schema.test.ts`"记录执行信息" |

## 7. 未验证项与已知限制

- Linux、Windows：未验证。Windows 上的进程树终止（`taskkill /T /F`）与文件权限没有实测。
- Node 24：本 Change 没有在 Node 24 上运行。
- Playwright 版本：只验证了 1.65.2。TypeScript 格式的 Playwright 配置、`webServer`、`globalSetup` 的路径改写没有真实执行过。
- Firefox、WebKit：没有执行。
- 执行隔离：不是代码沙箱。不拦截浏览器请求，不限制脚本访问网络和文件系统。容器隔离因本机没有容器运行时而没有实现。
- 断言的"预期"和"实际"是近似值：Playwright 不提供结构化的期望值与实际值，`expected` 为断言标题，失败时 `actual` 为脱敏后的错误信息。
- 文本脱敏只能识别已声明的值和常见凭证格式；截图、Trace、录像不脱敏，靠密级控制。
- 示例应用的暂时不可用控制在每个用例前的重置中会重新计数，无法用它构造"重试后通过"；Flaky 只在集成测试中用真实的 Playwright 重试验证。
- 证据没有体积上限和保留周期。
