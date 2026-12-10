# Design

## Context

动机见 proposal.md。现状与约束：

- 核心层已有：Schema 校验、`contentDigest`、ULID 生成、`deriveExecutionStatus`、集合校验（含快照解析）。`validateAssets` 只返回报告，不返回解析后的文档。
- 示例应用有 15 个带 `@tc-*` 标签的参考测试和 39 个资产，基准自检证明了"正常通过、缺陷失败"。
- 本机：Node 22.18.0、`@playwright/test` 1.65.2（开发依赖）、Chromium 1255。没有 Docker，因此容器隔离无法在本 Change 中实现和验证。
- 基线审查遗留：正式运行的审核依据取任意副本（见 `add-demo-target-app/baseline-review.md`）。
- 实测 Playwright 1.65.2 的 JSON 报告：标签去掉 `@` 后放在 `spec.tags`；`--list` 模式下 Reporter 同样收到 `onBegin`。

## Goals / Non-Goals

**Goals:** 用示例应用真实跑通"执行 → 执行记录 → 证据 → 校验通过"；首次失败、重试、跳过、无断言、中断都被如实记录；证据摘要来自真实文件并可被 `validate` 复核；核心安装不依赖 Playwright。

**Non-Goals:** 质量门禁求值、报告、缺陷报告（下一个 Change）；浏览器与 Playwright 的自动安装（`add-cli-and-install-lifecycle`）；容器或虚拟机隔离；请求级网络拦截；视觉回归与多浏览器矩阵编排（v0.2）；证据的保留周期与清理命令。

## Decisions

### D1. 分层与模块

| 位置 | 职责 | I/O |
|---|---|---|
| `src/core/run/` | 运行计划、Reporter 事件到执行记录与证据元数据的转换、状态映射、脱敏、环境安全判断 | 无 |
| `src/adapters/playwright/` | Reporter（在 Playwright 进程内运行）、包装配置生成、执行器（子进程、超时、进程组终止）、Playwright 解析 | 有 |
| `src/adapters/fs-run-store/` | 运行目录独占创建、快照复制、原子写入、证据复制与摘要核对、文件权限 | 有 |
| `src/adapters/fs-asset-source/` | 新增证据文件摘要函数，供集合校验使用 | 只读 |
| `src/interfaces/cli/run.ts` | 参数、编排、输出、退出码 | 经由下层 |

核心层通过参数接收时钟、ID 生成器和事件数据，转换逻辑全部可单元测试。备选：把转换写在 Reporter 内部。放弃理由：Reporter 运行在用户的 Playwright 进程中，崩溃时什么都留不下；转换逻辑也难以脱离 Playwright 测试。

### D2. Reporter 只写事件流，转换在 testops 进程中完成

Reporter（`dist/adapters/playwright/reporter.js`）不在运行时导入 Playwright（只用类型），把 `onBegin`、`onTestEnd`、`onError`、`onEnd` 逐行追加为 JSON 到 `TESTOPS_REPORTER_OUTPUT` 指定的文件。逐行写入的原因：进程被终止时，已结束测试的结果仍在文件中，未结束的测试可据此判为 Not Run。只保留 `test.step` 与 `expect` 两类步骤（`pw:api` 步骤标题中可能包含 `fill` 的输入值，不采集）。

备选：使用内置 JSON Reporter。放弃理由：只在结束时一次性写出，中断时没有结果；也不包含步骤类别。

### D3. 包装配置

为了强制采集截图与 Trace、替换 Reporter、把输出写到运行目录，同时不修改用户项目，testops 在运行目录的 `.work/` 中生成一个包装配置：导入用户配置，覆盖 `reporter`、`outputDir`、`retries`，在顶层与每个项目的 `use` 中设置 `screenshot: 'on'`、`trace: 'retain-on-failure'`，并把 `testDir` 改为基于用户配置目录的绝对路径。子进程的工作目录是用户配置所在目录，`@playwright/test` 从用户项目解析。`.work/` 在运行结束后删除（证据已复制到 `artifacts/`）。

备选：要求用户在配置中加入 testops Reporter。放弃理由：修改用户项目，违反零侵入；也无法保证证据采集设置。

### D4. 用例映射与计划

- 前置检查用 `--list` 加 testops Reporter 列出测试，读取标签与项目。映射规则见 spec。
- 执行时用 `--grep` 只选中计划内的测试：`@(tc-a|tc-b)(?![a-z0-9-])`，避免 `@tc-a` 匹配到 `@tc-a1`。
- 配置 ID 为 Playwright 项目名；浏览器取 `use.browserName`（缺省为 `chromium`），视口取 `use.viewport`，`isMobile` 为真时记录模拟设备；操作系统取执行机。
- 计划项：每个选中用例一项，配置为它有对应测试的全部项目。

### D5. 状态映射

| Playwright 结果 | 尝试状态 |
|---|---|
| `passed` 且有断言 | Passed |
| `passed` 但没有断言 | Error（`no-assertions`） |
| `failed` 且有失败断言 | Failed |
| `failed` 但没有失败断言（动作异常） | Error |
| `timedOut` | Error（`timeout`） |
| `interrupted` | Error（`interrupted`） |
| `skipped` | Skipped（原因取 `skip` 注解说明） |

执行记录状态用核心层 `deriveExecutionStatus` 推导。Passed 尝试中断言 `expected` 为断言标题，`actual` 为"断言成立"；失败断言的 `actual` 为脱敏后的错误首段（最多 2000 字符）。Playwright 不提供结构化的期望值与实际值，这是如实的近似，文档说明。

### D6. 运行生命周期与中断

1. 前置检查全部通过后才 `mkdir`（非递归、目录已存在即失败）。
2. 写快照 → 写运行清单（`running`）→ 执行 → 写执行记录与证据 → 更新运行清单（`completed`/`aborted`）。运行清单通过"写临时文件再改名"更新。
3. 判为 `aborted` 的情况：子进程超时被终止、收到 SIGINT/SIGTERM、Reporter 没有写出 `onEnd`、`onEnd` 状态为 `interrupted` 或 `timedout`。
4. 计划内没有结果的项写 Not Run，原因类别 `not-executed`。

### D7. 证据

- 附件按类型映射：`image/*` → screenshot，`video/*` → video，名为 `trace` → trace，名含 `error-context` → dom-snapshot，其余 → other。
- 路径：`artifacts/<exe-id>/a<尝试编号>/<序号>-<规范化文件名>`，规范化只保留字母、数字、`.`、`_`、`-`。
- 复制后重新读取计算 SHA-256 与大小；二进制证据 `nature: raw`、`classification: confidential`、`redaction: unredacted`。
- 标准输出与标准错误合并为 `log` 证据：脱敏后写入，`nature: derived`、`classification: internal`、`redaction: redacted`。
- POSIX 上目录 `0700`、文件 `0600`；Windows 上依赖用户目录的默认 ACL（未验证）。

### D8. 脱敏

规则（核心层纯函数）：`--secret-env NAME` 声明的环境变量值（长度不少于 4）按原文替换；`Authorization:` 与 `Cookie:`/`Set-Cookie:` 头的值；`Bearer <token>`；`password|passwd|pwd|token|secret|api[_-]?key` 后跟 `=` 或 `:` 的值。替换为 `[REDACTED]`。应用于日志证据、错误信息和断言实际值。局限：无法识别未声明的、格式不固定的敏感数据；截图等二进制证据不做脱敏，以密级控制。

### D9. 执行安全

- 环境：`--base-url` 必须是 http(s)；`--env`（默认 `local`）或主机名中按标签匹配 `prod|production|prd` 时拒绝。没有提供"强制访问生产"的参数。
- 审核：正式运行要求选中用例、门禁策略的快照状态为 `approved`；探索运行包含未批准用例时需要 `--allow-unreviewed`。
- 进程：子进程以独立进程组启动（POSIX `detached`），超时或收到信号时先 SIGTERM 整个进程组，5 秒后 SIGKILL；Windows 使用 `taskkill /T /F`（未验证）。
- 环境变量：子进程继承当前环境，另加 `TESTOPS_BASE_URL`、`TESTOPS_RUN_ID`、`TESTOPS_REPORTER_OUTPUT`。不把环境变量写入运行目录。
- 不做的事（如实记录）：不拦截浏览器请求，不限制脚本访问文件系统和网络，不做静态分析。AI 生成脚本的隔离方案评估：静态检查只能发现明显的危险调用，绕过容易，不能作为安全边界；独立进程已实现但不是隔离；容器或虚拟机是可行的隔离方式，本机没有容器运行时，留到后续 Change，在那之前以"未批准的 AI 用例不能进入正式运行、探索运行需显式允许"作为控制。

### D10. 运行清单 Schema 扩展

`TestRun` 新增可选 `execution`：`{ engine: { name, version }, scripts: [{ path, digest, size }], retries, timeoutMs }`。可选新增字段是兼容变更（09 号规范），`schemaVersion` 保持 1。

### D11. 校验增强

- `AssetScan` 增加可选的 `inspectArtifact(path)`，由文件系统适配器实现：不跟随符号链接，`realpath` 必须位于运行目录内，流式计算 SHA-256。核心层只比较结果。
- `checkFormalBasis` 先找路径位于该运行目录 `snapshot/` 下的副本，找到即只用它。
- 核心层导出 `indexAssets(scan)`，返回报告与有效文档列表，供 `run` 取得资产内容和摘要；`validateAssets` 改为调用它，行为不变。

### D12. CLI 契约

```
testops run <assets-dir> --playwright-config <file> --base-url <url>
  [--env <id>] [--purpose exploratory|formal] [--gate <gate-id>] [--case <tc-id>]...
  [--project <name>]... [--runs-dir <dir>] [--retries <0-3>] [--timeout <seconds>]
  [--build-version <v>] [--build-revision <rev>] [--secret-env <NAME>]... [--allow-unreviewed] [--json]
```

`--json` 输出 `reportVersion: 1`，字段见 spec。重试上限 3：更多重试会掩盖不稳定（03 号规范）。

### D13. 依赖

不新增依赖。Reporter 只使用 `@playwright/test` 的类型（开发依赖），运行时从用户项目加载 Playwright。最低支持的 Playwright 版本：1.65（只验证了 1.65.2）。

## Risks / Trade-offs

- [用户配置是 TypeScript 或使用自定义 Reporter] → 包装配置覆盖 Reporter；`.ts` 配置的导入依赖 Playwright 自身的加载器，本 Change 只验证 `.mjs`。
- [断言的预期与实际是近似值] → 在 spec 与文档中说明；原始错误与 Trace 作为证据保留。
- [证据体积大] → 本 Change 不设上限，记录为技术债务。
- [脱敏漏掉未知格式] → 二进制证据一律机密；文本只做已知规则；文档如实说明。

## Migration Plan

已有运行目录若只有证据元数据而没有文件，新版 `validate` 会报错：补上文件或删除元数据。CHANGELOG 标 **BREAKING**。回滚：还原本 Change 的提交。

## Open Questions

无阻塞问题。
