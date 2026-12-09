# Design
## Context
动机见 proposal.md。影响方案的现状与约束：
- `src/core` 目前为空；`package.json` 没有运行时依赖，`yaml` 只是开发依赖（`scripts/lib/governance.mjs` 在用）。
- 渠道 A（ADR-0003）把 `dist/` 入库，`npm run check:dist` 要求 `dist/` 与重新构建逐字节一致；构建只用锁定版本的 `tsc`。
- 现有 `verify:install` 在 registry 不可达、空缓存的隔离环境里安装，并断言安装目录中没有 `node_modules`。引入运行时依赖后这两条断言都不再成立，必须改造。
- 包清单检查要求 `exports` 中的每个入口都真实存在，因此不能用 `./schemas/*` 这类通配入口。
- 05 号规范已经定下 7 种测试状态、执行记录的最少字段、证据的 SHA-256 与不可变目录、ID 字符集（小写字母、数字、连字符）、时间格式（ISO 8601 带时区）。本设计在这些约束内细化，不另起炉灶。
- 技术核实（2026-12，npm registry 实查，本机 Node 22.18.0、npm 10.9.3）：
  | 包 | 版本 | 许可证 | 依赖 | 说明 |
  |---|---|---|---|---|
  | `ajv` | 8.20.0 | MIT | fast-deep-equal、fast-uri（BSD-3-Clause）、json-schema-traverse、require-from-string | 2026-04 仍在发版；提供 `ajv/dist/2020` 入口支持 Draft 2020-12 |
  | `ajv-formats` | 3.0.1 | MIT | 以 `ajv` 为 peer | ajv 官方维护；`date-time` 的 full 模式要求带时区 |
  | `yaml` | 2.9.1 | ISC | 无 | 2026-09 仍在发版；支持 YAML 1.2、重复键检测、关闭别名解析 |
  | `json-schema-to-typescript` | 16.0.0 | MIT | prettier、lodash 等 | 只作开发依赖 |
  原型验证结论：`Ajv2020` 可在 ESM/NodeNext 下具名导入；`ajv-formats` 需要取 `default`；ajv 在没有配置 `loadSchema` 时遇到远程 `$ref` 直接编译失败，不会联网；`yaml` 对重复键报 `DUPLICATE_KEY`，`toJS({ maxAliasCount: 0 })` 会拒绝别名与合并键，未知标签只给警告（因此需要自行拒绝），10 万层嵌套能在 0.2 秒内解析完而不崩溃；npm 在预置了运行时依赖的缓存上用 `--offline` 可以完成 Git 地址安装。
## Goals / Non-Goals
**Goals:**
- 7 类资产的 Schema 是唯一契约来源，TypeScript 类型、运行时校验和第三方工具都从同一份 Schema 得到。
- 校验结果确定：同样的文件集合在任何机器上得到同样的问题列表、顺序和退出码。
- 每个校验能力都在核心层可被直接调用，CLI 只做参数、输出和退出码。
- 安全约束都有真实的负向测试。
**Non-Goals:**
- 不实现执行引擎、重试调度、证据写入与哈希计算、脱敏、质量门禁求值、报告生成、例外放行记录。
- 不实现资产历史仓库、迁移命令、索引或数据库；只定义它们要遵守的契约。
- 不提供 JS 库的公开 API（`exports` 只新增 Schema 文件）。核心库在仓库内可独立调用，对外公开等到有真实使用方再决定。
- 不提供 `testops init`、模板生成和配置文件；推荐目录只写进文档和规范。
- 不声明企业内网、离线、Windows、Linux 安装已验证。
## Decisions
### D1. 契约来源：JSON Schema 文件 → 生成 TS 类型和内嵌 Schema 模块
- `schemas/*.schema.json` 是唯一事实来源，随包发布，并在 `exports` 中逐个列出（`ai-testops/schemas/test-case.schema.json`）。
- `npm run gen:assets` 从 Schema 生成两个文件，提交入库：`src/core/assets/generated/types.ts`（json-schema-to-typescript）和 `src/core/assets/generated/schemas.ts`（Schema 对象原样内嵌）。核心层通过内嵌模块拿到 Schema，不需要在运行时读文件，也不需要 JSON import attributes（Node 22 上会打印实验性警告，污染 CLI 输出）。
- 一致性：单元测试在内存中重新生成两份文件并与入库版本逐字节比较，不一致就失败，提示运行 `npm run gen:assets`。另有测试比较内嵌 Schema 与 `schemas/` 文件内容一致。
- 生成器只理解结构（对象、枚举、const、数组、oneOf、`$ref`）。生成前先去掉 `if/then`、`not`、`dependentRequired` 和只含 `required` 的 `anyOf`，否则生成器会把它们误译成重复的交叉类型或索引签名；"按某字段取值选择另一字段 Schema"的 `if/then` 链（门禁规则按 `type` 选择 `params`）展开成可辨识联合类型。其余条件约束不会进入类型，只靠运行时校验保证。这是有意的取舍：类型略宽于 Schema，但不会比 Schema 更严或冲突。
- 备选：以 zod 定义再导出 JSON Schema。放弃理由：契约会落在 TS 代码里，第三方需要先跑本项目代码才能拿到 Schema；zod 导出的 2020-12 方言与条件约束支持不完整。备选：手写 TS 类型并写一致性测试。放弃理由：仍然是两套契约，用户明确不接受。
### D2. Schema 标识与版本
- 每个 Schema 的 `$id` 为 URN：`urn:ai-testops:schema:<name>:<schemaVersion>`，例如 `urn:ai-testops:schema:test-case:1`。选 URN 而不是 https 地址，是为了从标识上就不可能被当成可下载地址；第三方可通过包内文件或 `$id` 映射本地解析。
- 每个资产文档都有 `schemaVersion`（正整数，当前为 `1`）和 `kind`。`kind + schemaVersion` 唯一确定所用 Schema。读到不认识的 `schemaVersion` 时报 `schema-version-unsupported`，不尝试猜测或降级，也不丢字段。
- 0.x 阶段任何不兼容变更都把对应 Schema 的版本加一并在 CHANGELOG 标 **BREAKING**；兼容规则见 09 号规范。
- Ajv 配置：`strict: true`（但关闭 `strictRequired`：它会把 `if/then` 中按条件追加的 `required` 误报为未定义属性，而这是 2020-12 的标准写法）、`allErrors: true`、`coerceTypes: false`、`useDefaults: false`、`removeAdditional: false`、不配置 `loadSchema`；所有对象 `additionalProperties: false`；只注册 `date-time`（full 模式）和 `uri` 两种 format，Schema 使用未注册的 format 会在编译时失败。
- 备选：语义化版本字符串 `1.2.0`。放弃理由：文档里只需要判断"能不能读"，整数更简单；兼容性的细节由 CHANGELOG 和迁移命令承担。
### D3. 文档种类：7 类资产、8 种文档
| 资产类别 | `kind` | ID 前缀 | 性质 | 有 `version` | 有 `review` |
|---|---|---|---|---|---|
| 需求 | `Requirement` | `req-` | 规范类 | 是 | 是 |
| 验收标准 | `AcceptanceCriterion` | `ac-` | 规范类 | 是 | 是 |
| 测试用例 | `TestCase` | `tc-` | 规范类 | 是 | 是 |
| 质量门禁策略 | `QualityGatePolicy` | `gate-` | 规范类 | 是 | 是 |
| 执行记录 | `TestRun` | `run-` | 事实记录 | 否 | 否 |
| 执行记录 | `ExecutionRecord` | `exe-` | 事实记录 | 否 | 否 |
| 证据 | `Evidence` | `ev-` | 事实记录 | 否 | 否 |
| 缺陷 | `Defect` | `def-` | 有生命周期 | 是 | 否（有自己的 `status`） |
- 执行记录拆成 `TestRun`（一次运行的清单）和 `ExecutionRecord`（一条用例在一个配置下的一次执行，内含全部尝试、步骤、断言），原因：并行执行时每个 worker 只写自己的执行文件，不争用同一个运行文件；运行清单可以先写出计划范围，未登记执行的计划项才能被统计为 Not Run。
- 层级关系：

```
TestRun (run-*)                    一次完整测试运行：环境、配置矩阵、计划范围、基线版本
  +-- ExecutionRecord (exe-*)      用例 x 配置（浏览器/设备）的一次执行，最终状态
        +-- attempts[n]            第 n 次尝试（n 从 1 连续递增），每次尝试的状态
              +-- steps[]          步骤，可对应用例中的步骤 ID
                    +-- assertions[]  断言：预期、实际、是否通过
Evidence (ev-*) --> run（必填）、execution / attempt / step / assertion（可选，逐级收窄）
```
- 备选：一次运行一个大文件，里面放全部执行。放弃理由：并行写冲突，单文件过大，增量修改困难。备选：尝试也独立成文件。放弃理由：一条执行的尝试通常不超过几次，拆开只增加文件数，没有并行收益。
### D4. ID 规则
- 字符集：只允许小写字母、数字和连字符；以类型前缀加 `-` 开头；不允许连续连字符或以连字符结尾；总长 3 到 64 个字符。大小写敏感，大写一律非法，因此不存在"仅大小写不同"的两个 ID。
- 规范类资产（`req-`、`ac-`、`tc-`、`gate-`）：人工或 AI 起名，例如 `req-login`、`ac-login-001`。ID 创建后不可变；改标题、改文件名、移动目录都不改 ID。改 ID 等于删除旧资产并新建，旧 ID 不得被复用到不同内容上（复用会被历史运行的摘要校验发现）。
- 程序生成的记录（`run-`、`exe-`、`ev-`、`def-`）：前缀加 26 位小写 Crockford Base32 ULID，例如 `run-01jf3k8z9q4w7m2n5p6r8t0v1x`。ULID 的前 48 位是毫秒时间戳，可按字典序排序；后 80 位随机，多个进程并行生成时冲突概率可忽略；同一进程内同一毫秒单调递增。文件名直接用 ID，跨平台安全。
- 缺陷用生成式 ID 而不是人可读 ID，因为缺陷常由程序或 AI 批量产生，人可读 ID 在并行时容易撞名；缺陷的业务编号（如外部缺陷系统的 key）放在 `links` 里。
- 唯一性作用域：一个资产集合（一个项目的资产根目录）。不同 `kind` 之间也不能共用 ID（前缀本身就保证了这一点）。
- 冲突处理：校验时发现同一 ID 被两个不同 `kind` 或两个不同记录使用，报 `duplicate-id`；生成器不做全局查重，靠 ULID 的随机位保证。
- 核心层提供 ID 校验和 ULID 生成函数（时钟与随机源可注入），供后续执行、缺陷相关 Change 直接使用。
- 备选：UUIDv7。放弃理由：36 个字符且含 4 个固定连字符，不如 ULID 短；两者都能排序，选一种即可。备选：时间戳加随机后缀。放弃理由：需要自己定义编码和排序规则，ULID 已有公开规范。
### D5. 版本、结构化引用与内容摘要
- `version`：规范类资产与缺陷的内容修订号，从 1 开始的正整数。资产内容（除 `review` 外的任何字段）变化必须加一；只有审核状态变化（例如批准）不加版本。
- `contentDigest`：对文档去掉 `review` 字段后做规范化 JSON（键按 Unicode 码点排序、无多余空白，等同于 RFC 8785 在本 Schema 允许的数据类型上的结果），再取 SHA-256，写成 `sha256:<64 位十六进制>`。YAML 与 JSON 两种写法内容相同时摘要相同。
- 引用对象 `{ id, version?, digest? }`，不允许其他字段：
  - 规范类资产之间（AC→需求、用例→AC、需求→父需求）可以只写 `id`，表示引用当前最新版本；也可以写死 `version`。
  - 运行清单和执行记录对规范类资产的引用必须写 `id + version + digest`（"固定引用"），固定的是执行时真实使用的内容。
- 同一资产的多个版本可以同时存在于集合中（例如运行目录里的快照副本、`history/` 下的归档）。校验规则：
  | 情况 | 结果 |
  |---|---|
  | 同一 `id`、不同 `version` | 合法，最大版本为当前版本 |
  | 同一 `id + version` 出现多次，摘要相同 | 合法，视为同一内容的副本 |
  | 同一 `id + version` 出现多次，摘要不同 | 错误 `version-conflict`（改了内容却没加版本） |
  | 同一 `id` 被不同 `kind` 使用，或事实记录 ID 重复 | 错误 `duplicate-id` |
- 历史可恢复的契约：固定引用指向的 `id + version` 必须能在集合中找到内容（当前文件或快照副本），找不到报错 `reference-version-missing`，不静默通过。后续执行 Change 必须在运行开始时把固定引用的资产原样复制到 `runs/<run-id>/snapshot/`，这样即使用例以后升级，历史运行仍能被校验和解释。本 Change 只定义并校验这个契约，不实现复制。
- 备选：只依赖 Git 历史恢复旧版本。放弃理由：未提交的修改会丢失，校验器也需要调用 Git，违背"文件即事实"。备选：内容哈希代替版本号。放弃理由：人无法从哈希判断先后，引用也不直观；这里两者并用，版本号给人看，摘要给程序校验。
### D6. 来源、审核与事实记录
- 规范类资产都有 `origin`：`method`（`manual` / `ai-generated` / `imported`）、`createdBy`（参与者）、`createdAt`，可选 `importedFrom` 外部链接。参与者 `actor` 为 `{ type: human | ai | program, id, name?, tool?, model? }`。
- 规范类资产都有 `review.status`：`draft`、`in-review`、`approved`、`rejected`、`deprecated`。状态为 `approved` 时必须有 `review.approval`，其中 `by.type` 必须是 `human`（Schema 用 `const` 限死），并记录 `at` 和 `scope`（`single` 或 `batch` 加 `batchId`）。`batch` 让一个人一次批准一批 AI 生成的用例，而不必逐条介入。
- AI 不能批准任何规范类资产：Schema 层面批准人只能是 `human`。校验器还检查批准人 `id` 不得等于 AI 创建者的 `id`。需要说明的局限：文件里的"批准人"是一条声明，校验器无法证明它真的出自那个人；身份认证（签名、Git 提交者核对）留给后续 Change，本 Change 在文档中如实说明。
- 事实记录（`TestRun`、`ExecutionRecord`、`Evidence`）没有审核状态，改为记录 `recordedBy`（谁写的这条记录）和时间。它们的可信度来自确定性程序写入、证据摘要和不可覆盖的目录（后续 Change 实现），而不是人工批准。失败的执行和证据无论是否被人看过，都必须参与统计。
- 缺陷有自己的 `status`：`open`、`confirmed`、`in-progress`、`fixed`、`verified`、`closed`、`rejected`、`duplicate`。`duplicate` 必须有 `duplicateOf`；`verified` 必须有 `verification`（指向复测的执行记录）。缺陷中的 `analysis` 条目记录分析者、内容、置信度和 `confirmed`；`confirmed: true` 只允许 `human` 参与者，AI 的根因推测只能以未确认的分析存在。
- 正式与探索：`TestRun.purpose` 为 `formal` 或 `exploratory`。正式运行必须固定质量门禁策略版本；固定的规范类资产当时不是 `approved` 时，校验报警告 `formal-run-unapproved-basis`。是否据此拒绝放行由门禁 Change 决定。探索运行可以使用草稿用例。
- 备选：所有资产统一 draft/approved。放弃理由：用户明确否定；执行记录逐条批准既不现实，也会让未批准的失败被排除在统计外。
### D7. 测试状态的分层语义
| 状态 | 尝试 | 执行（最终） | 含义与要求 |
|---|---|---|---|
| Passed | 可用 | 可用 | 至少有一条断言且全部通过；首次尝试即通过或重试前没有失败 |
| Failed | 可用 | 可用 | 至少有一条断言未通过（被测对象不符合预期） |
| Error | 可用 | 可用 | 测试本身或执行设施出错（脚本异常、超时、浏览器崩溃），必须有 `error` 描述；不代表被测对象有缺陷 |
| Blocked | 可用 | 可用 | 前置条件不满足而无法开始（环境不可用、依赖用例失败、账号缺失），必须有原因 |
| Skipped | 可用 | 可用 | 按规则主动不执行（条件跳过、不适用的配置），必须有原因 |
| Not Run | 不可用 | 可用 | 计划了但没有任何尝试，必须有原因；运行清单里有计划却没有执行记录的项，统计时也按 Not Run 计 |
| Flaky | 不可用 | 可用 | 由程序推导：最后一次尝试 Passed，且之前至少有一次 Failed 或 Error |
- 推导规则（校验器检查执行记录声明的 `status` 与推导结果一致，不一致报 `status-inconsistent`）：
  - 没有尝试：最终状态只能是 Not Run、Blocked 或 Skipped。
  - 有尝试：最后一次尝试为 Passed 且之前出现过 Failed 或 Error，结果为 Flaky；否则结果等于最后一次尝试的状态。之前的 Blocked 不构成 Flaky，因为它说明的是环境而不是测试不稳定。
  - 尝试编号必须从 1 连续递增；后一次尝试不得覆盖前一次，失败尝试的步骤、断言和证据一并保留。
- 统计口径（供报告与门禁 Change 遵守）：统计单位是"用例 x 配置"的执行；同一用例在 Chromium、Firefox、WebKit 或不同设备上分别计数；只有 Passed 计为通过；Flaky 单独计数，不计为通过；Not Run、Blocked、Skipped 都单独计数并列出原因。
- 运行没有测试状态，只有生命周期 `state`：`running`、`completed`、`aborted`。`completed` 与 `aborted` 必须有 `finishedAt`，`aborted` 必须有原因。运行结果由执行记录汇总得出，不在运行清单里冗余保存。
- 步骤和断言：步骤 `status` 使用除 Flaky 外的 6 种状态；断言为 `{ id, description, expected, actual, passed }`，`expected` 和 `actual` 是文本。
- 证据下限：05 号规范要求不同测试类型有最低证据要求。本 Change 只在 Schema 中提供证据类型与关联字段；"UI 用例的 Passed/Failed 执行必须有截图"这类下限由门禁 Change 的 `required-evidence` 规则判定。
### D8. 证据模型边界
- 字段：`id`、`run`（必填）、`execution`、`attempt`、`step`、`assertion`（可选，逐级收窄，填了下级必须填上级）、`type`（screenshot、video、trace、log、network、dom-snapshot、report、other）、`nature`（`raw` 原始采集、`derived` 程序加工、`ai-generated` AI 生成，用来把 AI 分析和原始证据分开）、`createdAt`、`recordedBy`、`location.path`、`mediaType`、`size`、`digest`、`redaction`（`not-required` / `redacted` / `unredacted` / `pending`）、`classification`（`public` / `internal` / `confidential` / `restricted`）、可选 `retainUntil`。
- `location.path` 是相对运行目录的路径，必须以 `artifacts/` 开头，每段只含 `[A-Za-z0-9._-]` 且不以 `.` 开头，因此绝对路径、盘符、反斜杠、`..` 和隐藏文件在 Schema 层就会被拒绝。
- 校验器只检查元数据与引用，不读取证据文件、不计算摘要；`digest` 是否与文件一致由证据 Change 实现。交叉检查：证据的 `execution` 必须属于同一个 `run`；`attempt` 编号必须存在于该执行；`step` 必须存在于该尝试；`classification` 为 `public` 时 `redaction` 不能是 `unredacted` 或 `pending`。
### D9. 文件组织与发现
- 推荐目录（可放在任意位置，`validate` 直接指向它）：

```
testops/
  requirements/            req-*.yaml
  acceptance-criteria/     ac-*.yaml
  test-cases/              tc-*.yaml
  quality-gates/           gate-*.yaml
  defects/                 def-*.yaml
  history/                 可选：规范类资产的归档版本 <id>@<version>.yaml
  runs/<run-id>/
    <run-id>.json          TestRun
    executions/exe-*.json  ExecutionRecord（每个 worker 只写自己的文件）
    evidence/ev-*.json     Evidence 元数据
    snapshot/<id>@<version>.yaml   固定引用的资产副本（后续 Change 写入）
    artifacts/             证据文件本身（截图、trace 等），不参与资产发现
```
- 资产种类以文件内的 `kind` 为准，不依赖目录名；目录只是约定，用户可自定义。
- 发现规则：递归扫描 `.yaml`、`.yml`、`.json`；跳过以 `.` 开头的目录、`node_modules` 和名为 `artifacts` 的目录；不跟随符号链接（报 `symlink-skipped` 警告）。被扫描到的每个文件都必须是合法资产文档，不存在"看起来不像就忽略"的情况，避免拼错的资产被静默跳过。
- 文件名约定为 `<id>.<扩展名>` 或 `<id>@<version>.<扩展名>`，不符合时报警告 `file-name-mismatch`，不影响通过。
- 扫描按路径的码点顺序进行，结果与文件系统返回顺序无关。规模上限见 D10；当前实现每次全量扫描，按 ADR-0004 的重新评估条件，数据量到需要索引时再引入可重建的索引。
- 一个资产一个文件，多个智能体并行修改不同资产不会产生 Git 冲突；同一资产的并发修改由 Git 冲突暴露，校验器通过 `version-conflict` 发现"改了内容没加版本"。
- 备选：按目录名决定种类。放弃理由：用户自定义目录时容易出错，且移动文件会改变语义。
### D10. 安全解析与资源限制
| 威胁 | 处理 | 问题代码 |
|---|---|---|
| 非 UTF-8、BOM 之外的编码 | 严格 UTF-8 解码，失败即拒绝；允许并去掉开头的 BOM | `parse-encoding` |
| 语法错误 | 只输出错误类型与行列号，不回显源文本 | `parse-syntax` |
| 多文档 YAML（`---`） | 拒绝，一个文件一个资产 | `parse-multiple-documents` |
| 别名、锚点、合并键 `<<` | 拒绝（防"十亿笑声"放大与隐式继承） | `parse-alias-forbidden`、`parse-merge-key-forbidden` |
| 显式标签（`!!js/function`、`!custom` 等） | 拒绝任何显式标签 | `parse-tag-forbidden` |
| 重复键（YAML 与 JSON） | 拒绝。JSON 也走同一解析器，避免 `JSON.parse` 静默取最后一个值 | `parse-duplicate-key` |
| `__proto__`、`constructor`、`prototype` 键 | 在任意层级拒绝，防原型污染 | `parse-dangerous-key` |
| 超大文件 | 单文件上限 1 MiB，读取前用文件大小判断 | `limit-file-size` |
| 深层嵌套 | 嵌套上限 64 层 | `limit-depth` |
| 扫描放大 | 单次最多 10000 个文件、累计 64 MiB、目录深度 32 层，超过即停止并报错，结果不通过 | `limit-files`、`limit-total-size`、`limit-directory-depth` |
| 符号链接逃逸 | 不跟随任何符号链接；用户直接传入的目标路径先解析真实路径 | `symlink-skipped` |
| 远程 Schema、外部 URL | 不配置远程加载；资产中的 URL 只做格式检查，从不访问 | - |
| 资产中的命令、脚本、表达式 | 只当作文本；没有任何求值路径 | - |
| 错误输出泄露 | 不回显字段值；路径一律相对于目标目录；控制字符转义后再输出 | - |
- 实测 `yaml` 在嵌套约上千层时会捕获栈溢出并报告 `RESOURCE_EXHAUSTION`，不会崩溃；这类输入统一报告为 `limit-depth`，不再附带连带的语法错误。上限以内的深度由迭代遍历 AST 检查，不使用递归。
- YAML 采用 1.2 core schema，因此 `yes`、`on`、`2026-12-09` 不会被转成布尔值或日期，日期字符串交给 Schema 的 `date-time` 校验。
- 上限是代码常量，本 Change 不提供配置入口；需要调整时由后续 CLI Change 增加参数，且不得低于防护目的。
### D11. 校验分层与问题模型
```
文件字节 --> [安全解析] --> unknown --> [Schema 校验] --> 类型化文档 --> [文档内规则] --> [集合规则]
            parse-* / limit-*           schema-*                       状态推导、编号连续、     引用、重复、循环、
                                                                       步骤 ID 唯一等           运行范围、项目边界
```
- JSON Schema 只管结构、字段、枚举、格式、条件必填（如 `approved` 必须有 `approval`）；跨字段推导（状态一致性、尝试编号）和跨文件关系（引用、重复、循环）全部在核心层确定性代码中实现。
- 问题对象：`{ severity: error | warning | info, code, file, pointer?, assetId?, message }`。`pointer` 是 JSON Pointer。只有 `error` 使结果不通过。问题按 文件、指针、代码 排序。
- 集合规则清单：`duplicate-id`、`version-conflict`、`reference-dangling`、`reference-version-missing`、`reference-digest-mismatch`、`reference-kind-mismatch`、`reference-cycle`（需求 `parent` 链、缺陷 `duplicateOf` 链，自引用也算）、`reference-inconsistent`（证据与执行不属于同一运行等）、`execution-not-planned`（执行的用例版本或配置不在运行计划中）、`execution-duplicate`（同一运行中同一用例与配置有多条执行记录）、`execution-missing`（已完成的运行中计划项没有执行记录，警告，统计按 Not Run）、`project-mismatch`、`formal-run-unapproved-basis`（警告）、`external-link-not-checked`（信息）。
- 跨项目边界：文档可选声明 `project`，同一集合中声明了不同 `project` 报 `project-mismatch`；引用对象没有项目字段，因此结构上无法指向其他项目；对其他项目或外部系统的关联只能写成 `links`，不解析，计入"外部引用未校验"。
- 单文件模式只做前三层（解析、Schema、文档内规则），引用一律不检查，报告中 `references.checked` 为 `false` 并给出未检查的引用数量。目录模式把该目录视为完整的引用范围，范围内找不到的引用就是悬空引用。
### D12. `testops validate` 命令
- 语法：`testops validate <path> [--json]`。`<path>` 为文件进入单文件模式，为目录进入集合模式。
- 退出码：`0` 没有错误（可以有警告）；`1` 存在错误或触发规模上限；`2` 用法错误（缺少路径、多余参数、未知选项、路径不存在、单文件扩展名不是 `.yaml/.yml/.json`）。
- `--json` 输出（`reportVersion: 1`，属于公开契约）：

```json
{
  "reportVersion": 1,
  "tool": { "name": "ai-testops", "version": "0.0.0" },
  "target": { "path": "testops", "mode": "collection" },
  "ok": false,
  "summary": { "files": 12, "documents": 12, "validDocuments": 11, "byKind": { "TestCase": 3 }, "errors": 1, "warnings": 0, "infos": 2 },
  "references": { "checked": true, "total": 20, "resolved": 19, "unresolved": 1, "notChecked": 0, "external": 2 },
  "issues": [{ "severity": "error", "code": "reference-dangling", "file": "test-cases/tc-login-001.yaml", "pointer": "/covers/0", "assetId": "tc-login-001", "message": "..." }]
}
```
- 问题对象可带 `line`、`column`（解析错误的位置）。单文件模式下 `references.checked` 为 `false`，`notChecked` 等于引用总数。
- `--json` 时标准输出只有这一个 JSON；用法错误仍写标准错误并以 2 退出。人类可读模式把问题逐行写到标准输出，最后一行是汇总。
- 实现：在现有 `runCli` 中加一个子命令分发，`validate` 的参数解析与输出格式化放在 `src/interfaces/cli/validate.ts`，不引入 CLI 框架。完整的子命令体系、全局选项、配置文件由 `add-cli-and-install-lifecycle` 建设，届时可以把本命令迁入新框架，但输出结构和退出码保持不变。
### D13. 模块划分与分层影响
```
src/interfaces/cli/validate.ts        参数、输出、退出码
        |                    \
        v                     v
src/adapters/fs-asset-source/   实现核心层定义的 AssetSource 端口：目录遍历、lstat、读取字节、规模上限
        |
        v
src/core/assets/                 解析、Schema 校验、文档内规则、集合规则、ID、摘要、状态推导
        |
        v
src/shared/                      不变
```
- 核心层不做文件 I/O：它接收"相对路径 + 字节"的条目列表，或者通过端口按需读取。文件系统实现放在 `src/adapters/fs-asset-source/`，因为 ADR-0004 已经预留"存储适配器"，而 `src/integrations` 是外部平台。`src/adapters/README.md` 相应更新为"执行与存储适配器"。
- 核心层使用 `node:crypto` 计算 SHA-256。Node 是项目锁定的运行时（ADR-0001），不属于"具体工具或平台"；`ajv`、`yaml` 是核心层的运行时依赖，这是本 Change 的有意决定，记入 ADR-0007。
- 分层规则本身不变，`npm run check:boundaries` 继续生效。
### D14. 运行时依赖与安装验证
- `dependencies` 精确锁定 `ajv`、`ajv-formats`、`yaml` 的版本，`check:package` 新增规则：运行时依赖必须是精确版本号。传递依赖（ajv 的 4 个小包）在 Git 安装时由 npm 按范围解析，`package-lock.json` 对安装方不生效；这是已知的可复现性缺口，由渠道 D（`add-enterprise-and-offline-distribution`）用 `npm-shrinkwrap.json` 或预打包解决，本 Change 在安装验证证据中记录实际装上的版本。
- `verify:install` 改造：
  1. 从 `package-lock.json` 读出运行时依赖闭包（非 `dev` 的包及版本）。
  2. 用 `npm cache add <name>@<version>` 把它们下载到一个预置缓存，这是整个验证中唯一的网络访问，只读取公开包。
  3. 每个安装场景复制一份预置缓存，用 `--offline` 安装（npm 保证离线模式不发网络请求）。安装成功本身就证明不需要开发依赖：缓存里没有它们，离线模式也拿不到。
  4. 安装目录中的 `node_modules` 必须恰好是运行时依赖闭包，不能出现任何开发依赖。
  5. 冒烟增加：`testops validate` 对合法样例退出 0、对非法样例退出 1、`--json` 输出可解析；安装目录中的每个 Schema 文件可解析且 `$id` 正确。
- 网络不可用时，预置缓存步骤失败，所有安装场景明确报失败，不跳过、不降级为"通过"。
- 备选：用打包器把 `ajv`、`yaml` 打进 `dist/`，保持安装完全不需要 registry。放弃理由：源码与产物的导入路径不再一致，需要新增打包器和第三方许可证声明流程，`check:dist` 的逐字节比较也会覆盖第三方代码；这些更适合在渠道 D 统一设计。备选：本地起一个假 registry。放弃理由：多写一套服务代码，验证收益与离线缓存相同。
### D15. 新增 ADR
- ADR-0007：资产契约采用 JSON Schema 2020-12，运行时使用 Ajv 与 yaml，首次引入运行时依赖及其安装影响。
- ADR-0008：资产标识、版本与引用（ID 规则、ULID、`version` 与内容摘要、固定引用、快照契约）。
这两项都会长期约束后续 Change，因此写成 ADR，而不只留在本设计中。
## Risks / Trade-offs
- [首次引入运行时依赖，Git 安装需要 registry 或镜像] → 依赖只有 7 个小包、全部为宽松许可证；安装验证在离线预置缓存上真实执行；企业内网与离线方案留给渠道 D，文档中明确"未声明支持"。
- [传递依赖版本在安装方浮动] → 直接依赖精确锁定；安装证据记录实际版本；渠道 D 处理完整锁定。
- [`if/then` 约束不进入生成的类型，类型比 Schema 宽] → 所有外部输入都必须经过运行时校验才能得到类型化文档，类型只用于已校验的数据。
- [批准人字段可被伪造] → 文档如实说明这是声明而非认证；Schema 和校验器至少拦住 AI 以自身名义批准；身份认证留待后续。
- [运行时编译 Schema 有启动开销] → 8 个 Schema 一次编译，CLI 单次运行可接受；如果成为瓶颈，再评估 Ajv 的预编译方案。
- [每次全量扫描，资产很多时变慢] → 设了 10000 文件上限并在报告中给出明确错误；按 ADR-0004 的条件引入索引。
- [快照契约在本 Change 只校验不写入] → 执行 Change 必须实现快照写入，否则历史运行会因 `reference-version-missing` 失败；这一点写进 spec，后续 Change 无法绕开。
- [Schema 0.x 期间仍可能调整] → 每次不兼容调整都提升对应 `schemaVersion` 并在 CHANGELOG 标 **BREAKING**。
## Migration Plan
- 现有用户没有任何资产文件，不需要数据迁移。
- `yaml` 从开发依赖移到运行时依赖，对开发流程无影响。
- 回滚：撤销本 Change 的提交即可；回滚后 `validate` 命令和 `schemas/` 消失，安装重新回到零运行时依赖。
## Open Questions
- Schema 的 `$id` 是否需要同时提供一个可浏览的 https 镜像地址给编辑器使用。不影响本次契约，可在文档或 Skill Change 中决定。
