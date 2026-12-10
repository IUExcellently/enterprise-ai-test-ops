# Design

## Context

动机见 proposal.md。影响方案的现状与约束：

- ADR-0002 已规定示例应用放在 `examples/`，不进入发布文件，也不作为 npm workspace。`package.json` 的 `files` 是白名单，`verify:install` 已断言安装目录中没有 `examples/`。
- `eslint.config.js` 已忽略 `examples/**`；`tsconfig.json` 与 `vitest.config.ts` 当前不包含 `examples/`。
- 后续的 `add-playwright-execution-and-evidence` 需要一个可以稳定通过、可以按需失败的被测对象；`add-quality-gate-and-reports` 需要真实失败的执行记录来生成缺陷报告。
- 本机环境（2026-12-09）：macOS arm64、Node 22.18.0、npm 10.9.3；没有 Docker。`@playwright/test` 最新版本 1.65.2（Apache-2.0），依赖 `playwright` 1.65.2 → `playwright-core` 1.65.2，可选依赖 `fsevents`；它要求的 Chromium 修订版为 1255，本机缓存只有 1254，需要下载。
- 资产模型规定：批准人必须是人类。本 Change 的测试资产由 AI 编写，只能处于草稿或审核中状态，批准需要维护者完成。

基线审查的结论记录在本目录的 `baseline-review.md`，其中对后续 Change 有约束的部分已写入下面的决策和路线图。

## Goals / Non-Goals

**Goals:**

- 一个零第三方运行时依赖、启动即用的示例应用，覆盖认证、权限、校验、分页、查询、状态流转、界面状态、响应式和接口错误。
- 预埋缺陷可按 ID 精确开关，答案清单与应用实现、测试资产彼此分离，浏览器端看不到缺陷信息。
- 一条命令完成"正常通过 → 逐个缺陷失败 → 回归通过"的基准自检，输出可作为证据的检出矩阵。
- 示例应用的服务端代码与测试纳入现有类型检查、代码检查和单元测试。

**Non-Goals:**

- 不实现 AI TestOps 的执行适配器、Reporter、运行目录、证据采集和门禁；参考测试由 Playwright 自带的 Reporter 判定结果，只用于基准自检。
- 不建设持久化数据库、真实身份系统、多租户、国际化。
- 不批准测试资产（需要人类维护者）。
- 不验证 Firefox、WebKit 和真机；参考套件只在 Chromium 上执行，移动端只是视口模拟。

## Decisions

### D1. 技术架构：Node 内置 `http` 模块 + 原生 HTML/JS 页面

- 服务端只用 Node 内置模块（`node:http`、`node:crypto`、`node:fs`），ESM 的 `.mjs` 文件加 `// @ts-check`，不需要编译，`node examples/demo-target-app/server/main.mjs` 直接启动。
- 页面是一个单页应用：`public/index.html`、`public/app.js`、`public/styles.css`，用 hash 路由（`#/login`、`#/users`、`#/users/new`），不引入前端框架和打包工具。
- 数据存在进程内存，启动时由 `server/seed.mjs` 确定性生成 23 个用户（含 3 个合成登录账号和 1 个已停用账号）。
- 备选：Express + React + Vite。放弃理由：需要额外依赖和构建步骤，基准的可重复性会受依赖升级影响；本应用的价值在于可控的行为，不在于技术栈的代表性。后续如需验证框架类页面（例如组件库），作为另一个示例应用加入。
- 备选：用 Playwright 的 `page.route` 在测试内模拟后端。放弃理由：被测对象和测试混在一起，无法验证真实接口调用，也不能给后续智能体独立探索。

### D2. 缺陷注入：服务端按 ID 判断，浏览器资源在发送前按分支裁剪

- 启动参数 `--defects kd-01,kd-05` 指定开启的缺陷。启动时与 `defects/catalog.json` 比对，未知 ID 直接退出（退出码 2），不监听端口。
- 服务端缺陷：在处理函数中调用 `defects.has('kd-03')` 选择行为。服务端源码不会发送给浏览器。
- 浏览器端缺陷：`public/` 中的文件用注释标记分支：

  ```js
  /* @defect kd-07 */ 有缺陷的写法 /* @else */ 正确的写法 /* @end */
  ```

  服务启动时对每个静态文件按已开启的缺陷选出一个分支并删除全部标记，结果缓存在内存中再发送。因此浏览器拿到的是"看起来正常"的代码，不含缺陷 ID 和标记。标记不支持嵌套，格式错误（缺 `@end`、嵌套、未登记的 ID）时启动失败。
- 备选：提供 `/config.js` 告诉页面开启了哪些缺陷。放弃理由：直接把答案暴露给在浏览器里探索的智能体。
- 备选：为每个缺陷维护一份页面副本。放弃理由：副本会漂移，正常模式和缺陷模式的差异无法一眼审查。

### D3. 答案隔离

- 答案文件：`examples/demo-target-app/defects/catalog.json`。实现位置：`server/` 中的 `defects.has(...)` 与 `public/` 中的 `@defect` 标记。
- 公开材料：`examples/demo-target-app/testops/`（测试资产）和应用地址。说明文档 `README.md` 写明盲测规则：被评估的智能体只能拿到公开材料，工作目录不能是本仓库；后续评估 Change 负责导出这份材料并在独立目录中运行。
- 自动检查（单元测试）：测试资产文件和裁剪后的全部浏览器资源中不得出现 `kd-` 加数字的 ID、`@defect` 标记或清单中的缺陷标题。
- 局限：仓库是公开的，任何能读取仓库的智能体都能看到答案。隔离靠评估流程保证（独立工作目录、只提供公开材料），不是靠技术保密，`README.md` 中如实说明。

### D4. 控制面与异常控制

- 控制接口 `POST /__control/reset`，必须带请求头 `x-demo-control-token`。令牌来自 `--control-token`，未指定时启动时随机生成，写在就绪信息中。比较使用定长比较，不在日志中输出。
- 就绪信息：标准输出一行 JSON：`{"event":"ready","url":"http://127.0.0.1:<port>","controlToken":"...","defects":<数量>}`。只输出开启的缺陷数量，不输出 ID，避免编排日志泄露答案。
- 异常控制：`--latency <ms>`（每个接口响应前等待，0 到 10000）、`--unavailable-list-requests <n>`（列表接口前 n 次返回 503，重置后重新计数）。它们不在缺陷清单中。
- 端口默认 0（由系统分配），手工使用可指定 `--port`。只绑定 `127.0.0.1`。

### D5. 输入安全

- 请求体上限 64 KiB，超过返回 413 并丢弃剩余数据；JSON 解析失败返回 400；只接受 `application/json`。
- 静态文件：启动时把 `public/` 下的文件读成白名单映射，请求只能命中映射中的键，其他路径一律 404，因此不存在路径穿越。
- 页面渲染一律使用 `textContent` 和 DOM API，不拼接 HTML 字符串。
- 会话 Cookie：`HttpOnly; SameSite=Strict; Path=/`，会话 ID 为 32 字节随机数。
- 合成账号的密码写在 `server/seed.mjs`，只用于本地基准；参考测试从同一文件读取。这是有意的例外：这些值不是任何真实系统的凭证，`README.md` 中注明。

### D6. 参考测试套件

- 位置：`examples/demo-target-app/tests/*.spec.mjs`，配置 `examples/demo-target-app/playwright.config.mjs`。只用 Chromium 一个项目，`workers: 1`、`retries: 0`、`fullyParallel: false`：所有测试共享一个应用进程，靠每个测试前重置数据隔离；重试会掩盖基准中的问题，因此关闭。
- 用例映射：每个参考测试带 Playwright 标签 `@<测试用例 ID>`，例如 `test('正常登录', { tag: '@tc-auth-001' }, ...)`。这是本 Change 内部的约定；`add-playwright-execution-and-evidence` 会正式定义脚本映射契约，必要时调整这里。
- 应用地址和控制令牌通过环境变量 `DEMO_BASE_URL`、`DEMO_CONTROL_TOKEN` 传入。未设置时测试失败并提示用 `npm run verify:demo` 运行，而不是自行启动应用（保持一轮一个进程的判定口径）。
- 定位优先使用 role、label 和 `data-testid`，不使用固定等待。

### D7. 基准自检命令 `npm run verify:demo`

- 脚本 `scripts/verify-demo.mjs`，判定逻辑在 `scripts/lib/demo-benchmark.mjs`（纯函数，单元测试覆盖）。
- 每轮：启动应用进程（读取就绪信息，超时 15 秒）→ 运行 `playwright test`，使用内置 JSON Reporter 写到临时文件 → 解析每个测试的最终状态和标签 → 停止应用进程（先 SIGTERM，3 秒后 SIGKILL）。
- 轮次：正常模式 `--repeat` 次（默认 2）、每个缺陷一轮、最后正常模式一轮。可用 `--defect <id>` 只跑指定缺陷，用于调试；此时输出中注明不是完整基准。
- 判定见 spec。Playwright 的 `expected` 状态计为通过，`unexpected` 中的 `failed` 计为失败，`timedOut`、`interrupted`、`skipped` 和没有结果的测试计为"未完成"，使该轮不符。
- 先用 `playwright test --list` 检查参考测试与测试资产中的用例一一对应。
- 输出：人类可读矩阵写标准输出；`--report <file>` 写 JSON 证据，包含工具版本、Node 版本、浏览器版本、每轮明细。
- 不纳入 `npm run verify`：需要浏览器二进制，耗时约数分钟。它是本 Change 和后续执行类 Change 的专项验证。浏览器未安装时命令失败并提示 `npx playwright install chromium`。

### D8. 工程纳入方式

- `tsconfig.json` 的 `include` 增加 `examples/**/*.mjs`，排除 `examples/**/public/**`（浏览器代码使用 DOM 类型，单独由测试做语法检查）。
- `eslint.config.js` 的忽略项从 `examples/**` 改为 `examples/**/public/**`。
- `vitest.config.ts` 的 `include` 增加 `examples/**/*.test.mjs`，排除 `examples/**/tests/**`（Playwright 套件不能由 Vitest 执行）。
- 示例应用的单元测试在进程内启动服务（端口 0），用 `fetch` 验证接口行为、缺陷开关、令牌、输入安全和浏览器资源不泄露，并对每个缺陷组合裁剪出的 `app.js` 做语法检查。这些测试进入 `npm run verify`，不需要浏览器。
- 分层边界检查只扫描 `src/`，示例应用不受影响；另加一条单元测试，断言 `src/` 与 `bin/` 中没有任何文件引用 `examples/`。

### D9. 依赖

| 包 | 版本 | 许可证 | 类型 | 维护状态 |
|---|---|---|---|---|
| `@playwright/test` | 1.65.2（精确锁定） | Apache-2.0 | 开发依赖 | Microsoft 维护，2026-12 仍在发版 |

精确锁定的原因：Playwright 版本决定浏览器修订版，版本漂移会使基准结果不可比。不新增运行时依赖。

### D10. 对公开契约和分层的影响

不改变 CLI 命令、`--json` 输出、Schema、退出码和安装包内容；`src/` 不新增文件。

## Risks / Trade-offs

- [浏览器下载失败或修订版不匹配] → `verify:demo` 失败并给出安装提示，不跳过；`verification.md` 记录实际使用的浏览器版本。
- [参考套件本身不稳定，造成基准误报] → 正常模式默认重复 2 次，`retries: 0`；出现不稳定时修测试，不加重试。
- [缺陷标记写错导致正常模式也带缺陷] → 单元测试分别校验正常模式和每个缺陷模式的裁剪结果，并做语法检查。
- [答案在公开仓库中可读] → 如实写明限制，隔离由评估流程保证。
- [示例应用过于简单，不代表真实企业应用] → v0.1 RC 独立试点使用独立于本仓库的应用验证通用性。

## Migration Plan

新增内容，无迁移。回滚时删除 `examples/demo-target-app/`、`scripts/verify-demo.mjs`、相关库与测试，并还原四个配置文件和开发依赖。

## Open Questions

- 测试资产的批准需要人类维护者完成；在批准前，它们只能用于探索性运行。
