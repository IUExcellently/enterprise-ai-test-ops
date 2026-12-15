# AI TestOps

AI 原生、可独立运行的企业级自动化测试基础设施。AI 负责需求分析、测试规划、用例与脚本生成、缺陷分析和调度；测试执行、断言、证据采集、统计和质量门禁由确定性程序负责。

## 当前状态

**v0.1 预发布开发中，尚未发布。** 核心 CLI 已实现资产校验、可信 Playwright 脚本执行、证据、质量门禁、报告与候选缺陷，以及初始化、诊断和专用前缀安装生命周期。四种宿主可安装项目级 Skill，真实发现和实际调用的证明不同；见[兼容性与能力矩阵](https://github.com/IUExcellently/enterprise-ai-test-ops/blob/46ab91008b054e1147e5022f91ebc59364fe509f/docs/v0.1-capability-matrix.md)。

结构化提纲生成草案、追溯、合成表单计划以及交互/区域像素检查是独立切片，不代表任意需求自动执行、真实业务 SIT/UAT、整页视觉回归或代码沙箱。详见[路线图](https://github.com/IUExcellently/enterprise-ai-test-ops/blob/393b35bd29787bf15948f99c93a010595f010f97/docs/roadmap.md)。

**v0.2 源码开发中。** 固定合成 Web 表单的双视口正式运行与证据边界已复验；多页面正式链路另有独立工程替身的记录、证据及门禁实测；这不是陌生项目自主盲测结果。Alpha.4 已本地冻结，另一台 Mac 的正式浏览器验收待完成；Alpha.5 是开发版本，未正式发布。

Alpha.5 新增独立合成 HTTP 只读传输和运行时缓存策略对照，受信宿主可预置独立执行及采证许可。独立 API 正常一轮、缓存策略正常／缺失标头／恢复三轮已在本机正式验证；现有消费者入口不建立目标信任。

Alpha.5 已完成一轮合成 HTTPS 身份验证、两轮 JSON 单行正式只读验收。具体 Linux 浏览器宿主仍需实际隔离环境验收。

### Alpha.5：消费者入口

```bash
testops product-review worker --probe --json
testops product-review resource-task --json
testops product-review api-lab rooms normal --synthetic-only --json
testops product-review api-dataset ./dataset.csv --format csv --json
testops product-review openapi ./openapi.yaml --format yaml --source demo --json
testops product-review defensive-design ./inventory.json --json
testops product-review uat-preview ./uat.json --json
testops regression-impact <base完整提交> <target完整提交> ./mapping.json --json
```

这些入口只诊断、导入待审草案或读回材料。工作器诊断子进程不启动浏览器，不是受保护 Linux 工作器验收；OpenAPI 导入不联网、不触发 API 测试；安全样本只做离线核对；UAT 草案不表示用户签收。正式 UI 联合组合仍为 **0/15**。当轮工程验证及正式运行边界见源码仓库的 `docs/alpha5-product-runtime-checkpoint.md`。api-lab 只使用自建固定回环服务、仅 GET，不会分发正式任务或生成证据。

已独立批准的固定回环只读 API 可由受信宿主登记后使用 `testops reviewed-runtime health|submit|status <本机私有接入文件>` 提交和查询。普通消费者不提供审核根，也不能指定网址、方法或执行器。正式会议室正常对照已完成一次；故障、恢复和通用目标并未由此放行。

已验证的课程目录无需修改回环执行器内的业务分支，由宿主审核登记字节及相符的原生用例后使用同一消费者。它仍只支持受控本机合成 GET，不意味着通用 HTTPS、实际认证或业务写入。

### macOS 专用 Chrome 工程入口

安装后可运行 `testops browser doctor --json` 和 `testops browser devices --json`。专用测试窗口只使用本机 CDP，支持配置项目隔离、复用同一 Chrome / MCP、程序化设备回读以及本机 V2 只读断言。首次业务登录仍由用户在专用窗口手动完成；不启用正式执行或证据路径。设备默认建议 iPhone 6s 与 iPhone 6 Plus；可复制的用法及范围见[包内 Web SIT Skill](skills/testops-web-sit/SKILL.md)。

`product-review api-dataset` 的待审输出现在可含 `readWorkflowProjection`。只有 `for-review` 才提供最多 32 行的独立只读 JSON；按 `json` 字符串原样保存以便复核摘要，使用 `rowMap` 回查原表物理行。它不携带独立业务断言、方法、目标或执行许可。

## 第一次安装：把这段话交给你的 AI

> 在我授权的本地项目接入 AI TestOps。先检测 Node ≥22.12、npm、宿主和已有配置。使用我确认来源的候选包和独立渠道给出的 SHA-256；没有可信包或摘要就停下，不猜 npm 包名或下载地址。核对摘要后在项目外的新专用前缀用 npm 安装（禁用安装脚本，不安装全局工具），直接调用前缀里的 testops 确认版本。先预演 setup，把写入清单给我；我同意后再用同一项目、宿主和 profile 执行 --apply。若预演冲突保留原文件，不覆盖。仅在我选择 Web 并许可后，检查项目自己的 Playwright 和对应浏览器，用可信合成页面实际运行；区分 CLI 可用、宿主已发现、浏览器实跑和业务验收，不把未执行当通过。

使用本地 tarball 时需要 npm 能访问批准的依赖镜像或已经具备缓存。安装失败优先改用另一个专用空前缀，保留原项目，不清理全局配置。无需开发仓库即可按[包内 Skill 与完整输入示例](skills/testops-web-sit/SKILL.md)生成待审草案。下文标注仓库的开发示例仅适用于源码工作树；架构和审查资料的 HTTPS 链接指向固定历史快照。

## 校验测试资产
```bash
testops validate <path> [--json]
```
- `<path>` 是文件时，只做解析、Schema 和文档内规则检查，引用不检查。
- `<path>` 是目录时，把该目录视为完整的引用范围，另做引用完整性检查（悬空引用、版本缺失、摘要不一致、循环引用等）。
- 命令只读，不修改、不格式化任何文件，不访问网络，不需要 AI 模型。
- 退出码：`0` 没有错误（可以有警告），`1` 存在错误或超过资源上限，`2` 用法错误（含路径不存在）。
- `--json` 时标准输出只有一个 JSON 对象（`reportVersion: 1`）。
仅在源码工作树中可以用开发夹具试运行（夹具不随包装入）：
```bash
node bin/testops.js validate src/core/assets/__fixtures__/valid
```

## 执行测试

```bash
testops run <assets-dir> --playwright-config <file> --base-url <url> [--json]
```

- 先校验资产目录，检查用例与 Playwright 测试的映射，全部通过后才创建运行目录 `<assets-dir>/runs/<run-id>/`（可用 `--runs-dir` 指定）。
- Playwright 测试用标签 `@<测试用例 ID>` 声明它实现的用例，例如 `test('正常登录', { tag: '@tc-auth-001' }, ...)`；每个 Playwright 项目是一个配置。
- Playwright 从 `--playwright-config` 所在项目中解析，AI TestOps 不自带 Playwright 和浏览器。该项目需要 `npm install --save-dev @playwright/test` 和 `npx playwright install chromium`。
- 运行目录包含运行快照（固定版本的用例、验收标准、需求、门禁策略原样副本）、运行清单、执行记录和证据。截图、Trace 等证据标为机密、未脱敏；文本日志按规则脱敏。`--secret-env NAME` 显式传递测试所需环境变量并尝试从文本中遮盖其值；非基础运行环境的其他变量默认不传递。不要传入非测试凭证或命令注入型环境选项。
- 退出码 `0` 只表示自动化测试全部通过，不代表质量门禁通过或业务验收通过。

**安全边界：** 被执行的脚本是你项目中的代码。它们在独立子进程中运行、有整体超时（`--timeout`，默认 1800 秒），超时后整个进程组被终止；生产环境标识（`prod`、`production`、`prd`）会被拒绝。但这不是代码沙箱，不限制脚本访问网络和文件系统，只应执行你信任的脚本。正式运行（`--purpose formal`）只执行已批准的用例；执行未批准的用例需要 `--allow-unreviewed`。设计见 [docs/adr/0009-playwright-execution-architecture.md](https://github.com/IUExcellently/enterprise-ai-test-ops/blob/393b35bd29787bf15948f99c93a010595f010f97/docs/adr/0009-playwright-execution-architecture.md)。

在本仓库中对示例应用执行一次（需要已安装 Chromium）：

```bash
node examples/demo-target-app/server/main.mjs --port 4199 --control-token local-demo-token-0001 &
DEMO_CONTROL_TOKEN=local-demo-token-0001 node bin/testops.js run examples/demo-target-app/testops \
  --playwright-config examples/demo-target-app/playwright.config.mjs --base-url http://127.0.0.1:4199 \
  --allow-unreviewed --secret-env DEMO_CONTROL_TOKEN --runs-dir /tmp/testops-runs
```

## 初始化与环境诊断

```bash
testops init /absolute/path/to/project --dry-run --json
testops init /absolute/path/to/project
testops doctor --project /absolute/path/to/project --profile core
testops doctor --project /absolute/path/to/project --profile web --json
```

使用已存在、没有链接别名的真实项目路径；初始化只创建 `.testops/` 中的清单、指引和目录，不覆盖冲突文件或改项目包配置。诊断只读，不安装、不启动浏览器；浏览器未实测时 Web 检查会明确返回未知，不能视为可运行。

## 项目接入
```bash
testops setup --project /absolute/path/to/project --tool codex --profile core --json
testops setup --project /absolute/path/to/project --tool codex --profile core --apply --json
```
默认只读。确认后 `--apply` 仅初始化项目并安装所选 Skill，不安装依赖、不启动浏览器、不修改全局配置。需要检查 Web 清单时改为 `--profile web`；详情见[接入与发布手册](https://github.com/IUExcellently/enterprise-ai-test-ops/blob/393b35bd29787bf15948f99c93a010595f010f97/docs/v0.1-release.md)。

## 项目级测试工作流

```bash
testops skills install --tool codex --project /absolute/path/to/project --dry-run
testops skills install --tool codex --project /absolute/path/to/project
testops skills status --tool codex --project /absolute/path/to/project
testops skills uninstall --tool codex --project /absolute/path/to/project --dry-run
testops trace /absolute/path/to/project/.testops/assets --json
testops draft ./outline.json --out /absolute/path/to/project/.testops/review-draft --dry-run --json
```

项目级安装可选 `codex`、`claude`、`kiro` 或 `qoder`。重复安装幂等；除非能用安装收据证明是未改动的旧版，否则不会覆盖不同内容。卸载预演后显式 `--apply`，只移除本工具管理且未改动的文件。对无摘要且内容与当前版本不同的历史收据，用原安装版本核对后处理，不会自动接管。Qoder 1.0.46 在 macOS ARM64 的 alpha.2 独立项目中已真实主动调用 Skill 并执行可信合成测试。Codex、Claude Code 记录到真实原生发现，Kiro 仅验证项目落盘。其他宿主属于适配预览，不继承 Qoder 的端到端结果。`trace` 只读列出需求、验收标准和用例的版本、审核、自动化声明及缺口；不能证明用例已运行。已有可信测试脚本可跟随 Skill 对接用例。只有原始需求时起草用例并保留需确认的预期；未经审核的生成脚本不得自动执行。

`draft` 接受由 AI 或人整理的受限 JSON 提纲（[示例](skills/testops-web-sit/SKILL.md)）。移除 `--dry-run` 才写入：父目录须已存在，目标目录须不存在。Windows 下草案提交使用系统 PowerShell 的无覆盖目录移动。输出始终为待审草案，不生成可执行脚本或审批，并保留缺少用例的验收项。原始需求的语义提炼由 AI 或人完成，CLI 不直接调用模型。

## 从已有表格导入待审用例（v0.2 源码切片）

\`\`\`bash
testops import-cases ./cases.csv --mapping ./mapping.json --json
testops import-cases ./cases.xlsx --mapping ./mapping.json --out ./case-draft --apply
testops validate ./case-draft/assets --json
\`\`\`

默认只预览。用映射显式选定表头、Sheet 和行，应用仅创建新的草案目录；原始预期和范围记录分开保留。没有自动批准、生成脚本或正式运行。CSV 不需要 Python；受限 XLSX 需要本机可信 Python 3.8+。不支持公式计算、宏和外部链接，具有歧义的合并格拒绝推断。源码工作树的合成示例位于 examples/spreadsheet-market。

### 多工作表待审导入（Alpha.5 开发）
```bash
testops import-cases ./cases.xlsx --batch-mapping ./batch.json --json
testops import-cases ./cases.xlsx --batch-mapping ./batch.json --out ./batch-draft --apply
```
批次映射是 `{"version":1,"mappings":[...]}`，每项为现有完整单表映射，同一来源标识、每张 Sheet 一项。CSV 也可用此入口选择多行。输出有 `batch-manifest.json`、各表独立来源清单和待审资产。未映射的整张表单独登记，不混入已选表的排除行；任一映射无效不会发布一部分。此入口不批准、不运行、不汇总正式结果。

Alpha.5 还提供只读预审 `testops table-batch-preflight ./batch-review.json --json`。它按原工作簿和映射重算各 Sheet 清单，核对顺序、依赖、逐项排除及执行预算；不授权、不启动浏览器、不创建 Run。批次描述使用 `version: 1`、`batchId`、`mapping`（原始批次映射的相对路径）、`deadlineMs`（绝对毫秒时间戳）、`maxCases`、`maxUnits`、`cases`。每项填同目录单用例 `input` 描述的文件名、只引用更早用例 ID 的 `dependsOn`、`timeoutMs` 及 1 起始的 `excludedExpectedLines`（仅可排除未映射原预期行；无则填空数组）。

开发中的受信宿主已接通固定本机合成选中场景的串行 Core、账本、RunStore 和批次 CSV／分表 XLSX。不把源码工程联验当作已安装包公开执行：普通安装只公开预审，通用 Web／API、多真实角色、回归及外部验收尚未接入批次。

### 已安装 CLI：表格 Core 审核交接

```bash
testops table-core-preflight ./input.json --json
```

`input.json` 只接收 `version: 1`、`assets`、`runsDir`、`source`、`manifest`、`caseId`、`gateId`、`target`、`fixtureDigests` 和 `allowedAssets`。四个路径相对于描述文件所在目录：分别指向含用例和门禁的资产目录、已存在的独立运行目录、原表和导入生成的 `import-manifest.json`。目标仅接受 `http://127.0.0.1:<端口>/`。三项夹具摘要依正常／故障／恢复排序（`sha256:<64 位小写十六进制>`）；`allowedAssets` 是带 `path` 和 `sha256`（64 位小写十六进制）的根页面 `/` 及 `/assets/index-*.js`、`/assets/index-*.css` 静态资源清单。

预检当前仅适用于“北风助手选中即停”固定合成样例。成功只表示离线材料可组装为待审范围；夹具和页面资源的声明摘要并未与实际服务核对。命令不打开浏览器、不访问目标、不落盘、不接收或授予执行权限；正式运行仍须受信宿主独立核验及人工授权。

### 固定合成表格的消费者正式入口（Alpha.4）

已安装命令 `testops table-core-consumer` 可以准备待审用例，并在独立签名授权下复用正式 Core 执行和门禁。仅首轮受信 macOS 部署、固定本机合成场景；准备、审核、执行和报告步骤见[随包试用手册](contracts/table-consumer.md)。不支持真实企业地址或外部脚本。

## 项目探索与黑盒待审（Alpha.5 开发）

`testops ui-fidelity-lab` 可在固定离线 Chrome 采集与比较已独立签审的合成 UI 参考，输出 PC、平板和移动三种 CSS 视口的工程差异、候选缺陷和 JSON、HTML、CSV、XLSX；默认不截图，不写正式门禁。课程和预约的 V6 声明式能力及只读托管/对账入口见[随包契约](contracts/project-explorer.md)。

由受信托管方以前台方式预注册固定合成任务后，安装包消费者可用 `testops reviewed-runtime health|submit|status <托管方提供的私有接入凭据.json>` 查询与提交。普通 CLI 不启动服务、不创建审批身份、不装后台服务，只支持同机同 UID 工程合成环境。若提交结果未知，不重发；由操作者独立核对原生 Run、许可账本和受理记录。


可用 `testops joint-report` 独立签署两个既有报告的联合查看；不生成联合正式门禁。需验证自有回环时用 `project-explore owned-http-lab --synthetic-only`；不接受真实网址。

- `testops project-explore owned-resource-lab --synthetic-only --json`：只验证独立 Node 中介取回自有回环 HTML、CSS、JavaScript、JSON，浏览器不启动，不验证实际 Chrome HTTP。
- `testops reviewed-batch host-readiness <托管配置> <独立摘要> <独立批次公钥> <批号>`：仅检查受信托管配置是否满足登记前置条件，不启动服务、不派发或授予权限。
- `testops ui-fidelity-lab static-bundle <私有目录绝对路径> <清单文件> --digest <独立摘要>`：只核对静态资产摘要、路径、数量和容量；不加载或渲染任何原始文件。有限无属性 HTML 可转为惰性参考草案，不自动审核。
- `ai-testops/ui-reference/formal-preflight` 只核验 UI 参考、用例与数值采集计划。内部原生执行需独立运行及采证许可；现在先核验同一受保护工作器能建立空白页面，才消费许可并创建运行。本机保留双层防护时建页失败，既有中止记录不改；未产生正式 UI 指标或联合通过。
- `testops project-explore synthetic-page-diagnosis --synthetic-only` 提供固定受保护 Chrome 的阶段诊断，默认不启动；只有专用环境开关启用时才探测空白页，不记录网页内容或原始进程日志。
- `testops project-explore owned-browser-handoff --synthetic-only` 验证向固定合成浏览器交付本机资源，失败不退回弱模式。`owned-file-policy --synthetic-only` 只验证两个人工测试文件的系统读取策略，不证明浏览器隔离。
- 固定无网合成执行器支持已审核 V6 目录的会议室验证与 V7 工单菜单、Tab 及详情。它不是运行任意页面或生产系统的入口。

受信托管方登记并启动固定合成批次后，安装用户可用 `testops reviewed-batch health|submit|status|report <私有接入凭据.json>` 查询、提交一次并报告。新 V5 人员搜索以实际输入文本、结果数量、有序名单分别断言，沿用原生证据与门禁。提交断开不重试；消费者不能注册任务或提供目标。见[随包契约](contracts/project-explorer.md)。

已有受信合成批次投影可用 `testops reviewed-batch-report <快照.json> --digest <独立摘要> --format html|csv|xlsx` 转换，其中 XLSX 需要 `--out <新文件>`。这不是运行入口，不重开账本，不签名。批次内部派发仍需要受信宿主。


`testops project-explore browser-capability --json` 只读核对本机合成浏览器组件，不启动 Chrome、不联网；组件可读也不改变浏览器直连和生产运行的阻断。

固定合成路线另有两个隔离的工程切片：独立 stdio MCP 只选择当前观察到的原生选项；有序 V3 计划能将两步选择和四项必要断言交给内部 Playwright Core。该运行必须核对实际构件并消费独立合成许可，结果使用原生 RunStore、逐断言证据和门禁。消费者只可调用已由托管方登记的固定任务或批次，不能直接调用执行器，也不能用于任意 URL。Chrome 对此合成应用不发 HTTP 请求；真实域名、生产账户、外部模型和真实业务验收仍未开放。


`loopback-lab --synthetic-only` 可验证工具自建的合成回环 HTTP 取件和禁 IP Chrome 实际观察；可保存状态图交给待审测试设计。多条必要断言可独立审签，并在阶段 E 绑定同一计划。没有开通浏览器直连目标或正式执行。

只读观察范围可离线验签，多条已验签预期可合并为同一新版用例草案。阶段 E 目前仅预检只读可见性计划：复核原计划字节、范围和用例，不授予执行或采证。本地 HTTP 和真实域名网关仍未开放。

业务预期可以独立版本化和离线验签，确认预期并不批准运行测试。macOS 的固定动态实验用真实 Chrome 事件观察合成表单联动；真实业务目标仍仅支持离线审核材料。

`testops-project-explorer` 可以在宿主里按自然语言发起只读分析。已实现有界源码索引、域名/API 零请求预审、结构化业务地图、待审用例和批量范围草案。没有源码也能开始；当前行为不会自动变成业务预期。用法与输入见[随包项目探索指南](contracts/project-explorer.md)。新增离线意图路由、同 URL 状态图和检查点，以及由独立人工持钥的离线范围验签。动态 Chrome 新增业务无关的结构观察器和最小操作桥，目前只连接受信的内存合成站。普通 CLI 不打开真实域名，不开放正式执行或采证许可。 在 macOS，可另启一次性的合成浏览器服务以接入 MCP，验证原生折叠项与后续链接，并将已观察的状态转换形成待审设计。另有固定合成表单入口用于实际观察原生选择、条件字段及必填状态；用法见同一指南。

## 声明式合成表单测试

```bash
testops plan ./plan.json --preview --json
testops plan ./plan.json --approved-sha256 <人工审核所得摘要> --json
```

计划只能使用有限的功能动作和断言，不能携带 JS、系统命令、认证或外部链接。默认运行内置合成表单；也可显式指定实现[合成表单协议](https://github.com/IUExcellently/enterprise-ai-test-ops/blob/393b35bd29787bf15948f99c93a010595f010f97/openspec/changes/add-ai-case-generation-and-traceability/design.md)的 `--target http://127.0.0.1:端口/路径`。预演不连接目标，更换目标或步骤须重新审阅。它不适用于任意 Vue/React 站点，也不替代正式 SIT、人工批准或门禁报告。

## 质量门禁与报告

对已有运行目录（包含运行快照、执行记录及证据）执行：

```bash
testops gate <run-dir> --json
testops report <run-dir> --format markdown
testops report <run-dir> --format html > report.html
testops report <run-dir> --format junit > report.xml
testops report <run-dir> --format json > report.json
```

门禁和报告会重新核验运行目录，从同一份快照计算结论。运行中断、未审核的探索运行、未固定生效策略或无法核验的证据不可作为正式放行依据；无法确认的缺陷台账不能视为零缺陷。门禁退出码：`0` 放行、`1` 阻断或数据无效、`2` 用法错误。报告把有效的阻断结果照常写到标准输出，生成成功返回 `0`，输入无效返回 `1`。JSON 输出含 `reportVersion`。

### 从正式运行回填 Excel

\`\`\`bash
testops report <run-dir> --format xlsx --table-manifest <原导入清单> --out <新文件.xlsx>
\`\`\`

也可使用 --format csv 输出到标准输出。仅接受与正式运行绑定的原导入清单；XLSX 要求在运行目录之外独占创建，不覆盖原表或已有结果。结果按浏览器配置分行，业务断言、采证和正式门禁的状态彼此独立。写出 XLSX 不调用 Office，也不把输入内容当公式执行。

启用了未关闭缺陷规则时，在创建运行时显式传入 `testops run ... --defect-ledger ./approved-ledger.json`。文件须来自你授权的本地审核流程；工具不会自动下载台账或替人审核。格式示例（只用于说明，不表示实际审核）：

```json
{
  "schemaVersion": 1,
  "version": 1,
  "project": "demo-target-app",
  "source": "local-reviewed-register",
  "asOf": "2026-12-10T01:00:00Z",
  "complete": true,
  "review": {
    "status": "approved",
    "approval": {
      "by": {"type": "human", "id": "example-reviewer"},
      "at": "2026-12-10T01:15:00Z",
      "scope": "single"
    }
  },
  "defects": []
}
```

`asOf` 不晚于审核时间，审核时间不晚于运行开始时间。对于非空台账，记录仅含 `id`（`def-` 加 26 位小写 ULID）、`status`、`severity`；`closed`、`rejected`、`duplicate` 不计为未关闭。已审核且声明完整的空台账不同于没有台账。门禁只核对本次运行保存的台账和摘要，不查询当前目录补写历史。摘要验证内容是否一致，不认证填写人的身份；请只信任来自授权流程的台账文件。

报告将自动化执行、质量门禁和人工验收分别呈现。候选缺陷基于实际执行，不等于已确认的业务缺陷。原始机密证据不会嵌入报告；如需查看，使用受控的运行目录。

## 人工例外记录核验

用 `testops exception <run-dir> --digest --json` 获取不可变运行绑定摘要。经授权的人应按[协议](https://github.com/IUExcellently/enterprise-ai-test-ops/blob/393b35bd29787bf15948f99c93a010595f010f97/openspec/changes/archive/2026-12-10-add-quality-gate-and-reports/design.md)在独立流程审签。用以下命令核验身份与签名：

```bash
testops exception <run-dir> --record <review.json> --signature <signature.base64> --public-key <trusted.pem> --reviewer <trusted-id> --json
```

返回可审计回执，但不会改写历史证据、自动门禁或人工验收。不能用任意签名自报审核身份；受信公钥和审核人映射由组织的独立配置管理。

## 专用前缀安装生命周期

```bash
testops lifecycle status --prefix <existing-dedicated-dir> --json
testops lifecycle install --prefix <existing-empty-dir> --artifact <trusted.tgz> --sha256 <sha256> --cache <prewarmed-npm-cache> --json
```

写入动作默认预演；确认后显式加 `--apply`。首次安装必须用独立空目录；更新和修复使用可信本地包及固定 SHA-256，回滚重新核对版本，卸载保留用户改过的版本文件。不修改真实用户的全局 npm 配置。Windows 的一般 CLI 能力与专用前缀生命周期分开验收；后者在 Windows 依赖官方便携 Node 附带的 npm 和系统 tar，未经实测的平台不作支持承诺。

## 环境要求

- Node.js 22.12.0 或更高版本
- Git

## 安装（当前阶段）

现有公开源码基线按提交固定（`0.1.0-alpha.2` 固定 Git 源码安装，不是远程预构建 tarball）。使用专用目录，避免改动全局 npm 安装：

```bash
npm install --prefix ./testops-tools --ignore-scripts 'git+https://github.com/IUExcellently/enterprise-ai-test-ops.git#99c69b6a0f806809069a85d53e01b45bf3fe7b82'
./testops-tools/node_modules/.bin/testops --version
```

Windows PowerShell 可调用对应的 `testops.cmd`。普通预构建版本包、制品摘要、兼容性和放行记录见[发布手册](https://github.com/IUExcellently/enterprise-ai-test-ops/blob/393b35bd29787bf15948f99c93a010595f010f97/docs/v0.1-release.md)。新制品只有获得授权后才会通过正式渠道分发。运行时依赖需要 npm registry 或批准的镜像；企业内网镜像和完全离线交付不属于 v0.1。

### v0.2 开发预览：审核交接、证据预算与布局检查

已复核的合成预约 API 原稿在正式 TestOps 入口完成正常、库存故障、恢复三轮，门禁依次通过、阻断、通过。它只证明一个合成用例，尚不代表通用 API、未知 Web 站点或企业 SIT/UAT 的正式支持。

实验命令：先用 \`testops api-plan rooms.json --preview\` 查看同一 IPv4 环回目标的静态 GET 范围和精确原始字节摘要。操作者核对实际计划和合成服务后，可以用 \`--approved-sha256 <摘要>\` 执行。输出是低敏的 HTTP/断言观测，不是正式运行或质量门禁。不支持真实系统、凭证、数据写入、重定向或任意代码。

编辑器或计划生成器可使用 [v1 计划 Schema](contracts/api-plan.schema.json)，安装包子路径为 `ai-testops/contracts/api-plan.schema.json`。Schema 通过只表示结构符合契约，不代表执行批准；原始字节限制、重复键、步骤 ID 唯一性及精确审核仍由 CLI 判断。

需要正式记录时，在合成项目中安装 `@playwright/test`，准备已批准的 API 用例及质量门禁，创建一个资产目录之外的运行目录。使用同一份已人工审核的计划及原始摘要：

```sh
testops run ./assets --declarative-api-plan rooms.json --approved-sha256 <摘要> \
  --purpose formal --case tc-rooms --gate gate-sit --runs-dir ./test-runs --timeout 30 --json
testops gate <实际运行目录> --json
```

API Plan v1 和只读 Web 预审已收敛为稳定的各自边界。用 `testops web-plan-review <plan.json> --target <合成地址> --viewport 375x900 --viewport 1280x900` 可核对页面、操作和拟采证据，不产生授权、截图或运行记录。

该入口只运行内置合成 GET 模板，不接受 Playwright 配置、外部脚本或凭证。它保留正式记录、低敏证据和回归线索；`run` 退出码本身不等于门禁通过。

在独立合成项目中，先保留需求原文及生成草案。用 `testops review-bundle review.json --json` 取得绑定需求、用例、目标与文件摘要的只读回执。它不是执行授权；脚本模式只能声明待人工核对的操作，不执行脚本，也不输出文件正文。受限计划批准与本命令的交接摘要不能互换。

如需中断后继续，在同一合成目录用 `testops task-snapshot prepare --json` 独占写入待审检查点，之后用 `testops task-snapshot resume --json` 重算原始需求、草案及范围的摘要。原文变化或已存快照不一致会拒绝恢复；恢复只提供待审上下文，不批准或执行。

`ai-testops/playwright/ui-layout` 提供页面根横向溢出探针：整页超宽、内部滚动区与垂直布局分别判断；裁剪或采样不稳定标为不可判定。当前证据限于合成 Chromium 双视口，不是全量视觉检测或真机验收。 同一入口的 `measureSingleLineClipping(locator)` 可检查符合条件的单行 CSS 裁剪或省略号；嵌套、隐藏、字体未稳定等场景不判为正常，返回 `inconclusive`。

可信运行限制单件证据及本轮实际入库字节（累计 512 MiB）。证据无法入库时保留已登记的事实和合格附件，记录缺件，不通过严格门禁。它不限制 Playwright 正在生成的原件，也不预留跨进程磁盘容量。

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

- 项目规范：[docs/standards/](https://github.com/IUExcellently/enterprise-ai-test-ops/tree/393b35bd29787bf15948f99c93a010595f010f97/docs/standards)
- 架构决策：[docs/adr/](https://github.com/IUExcellently/enterprise-ai-test-ops/tree/393b35bd29787bf15948f99c93a010595f010f97/docs/adr)
- 路线图：[docs/roadmap.md](https://github.com/IUExcellently/enterprise-ai-test-ops/blob/393b35bd29787bf15948f99c93a010595f010f97/docs/roadmap.md)
- AI 工具协作约定：[AGENTS.md](https://github.com/IUExcellently/enterprise-ai-test-ops/blob/393b35bd29787bf15948f99c93a010595f010f97/AGENTS.md)

## 许可证

[Apache-2.0](LICENSE)
