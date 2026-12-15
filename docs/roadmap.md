# 产品路线图

[源码与运行时结构驱动专项](alpha5-efficient-test-planning.md)：显式清单、结构提示 v2、独立预约链路和只读预审交接；正式外部环境与逐步 AI 对照待验。

专用 Linux 宿主、受限 Web/UI 工程接线、本机合成 HTTPS 和外部 JSON 见 [Alpha.5 本轮接续](alpha5-https-browser-host-checkpoint.md)。

独立合成 HTTP 正常一轮、缓存防御三轮已完成本机正式只读验收；浏览器工作器已有宿主派发及采集实现，未实证隔离。详见 [本轮接续记录](alpha5-independent-http-checkpoint.md)。

第三课程业务已由数据登记进入正式本机只读 HTTP；验收及边界见源码仓库 `docs/alpha5-registered-catalog-checkpoint.md`。

固定正式只读 API 矩阵已完成 6/6；边界和本轮结果见 `docs/alpha5-formal-api-matrix-checkpoint.md`。

首次已安装消费者合成只读 API 正式运行和 63 项接续见源码仓库 `docs/alpha5-native-api-consumer-checkpoint.md`。

五主线本轮验证边界、消费者入口及 24 项接续情况见 `docs/alpha5-product-runtime-checkpoint.md`。

本路线图由 OpenSpec 驱动。表格中的"状态"必须与 OpenSpec 实际状态一致，由 `npm run check:governance` 检查：`in-progress` 表示 `openspec/changes/<name>/` 存在，`archived` 表示已归档，`planned` 表示尚未创建。

只有状态为 `archived` 且验证记录齐全的 Change 才代表已交付的能力。

## Change 列表

| Change | 状态 | 依赖 | 目标版本 | 说明 |
|---|---|---|---|---|
| add-efficient-test-planning | in-progress | add-project-explorer-workflow, add-declarative-web-execution, add-ai-test-benchmark | v0.2 | 结构提示、独立预期、确定性执行、增量规划及性能对照 |
| add-controlled-api-workflow | in-progress | add-project-explorer-workflow | v0.2 | 复用 API Plan 与原生资产，分离离线导入、设计和实际执行 |
| add-portable-browser-worker | in-progress | add-isolated-chrome-exploration | v0.2 | 运行平台与托管者解耦，区分工程替身与通过隔离验收的工作器；已提供 macOS 安装版浏览器工程命令、设备实测和只读 V2 批次，见[专用 Chrome 调试会话](chrome-devtools-local-session.md)；正式链与业务登录验收未开放 |
| establish-project-foundation | archived | - | v0.1 | 项目级规范、ADR、路线图、工程基线、最小 CLI、Git 安装冒烟验证 |
| define-core-test-asset-model | archived | establish-project-foundation | v0.1 | 需求、验收标准、用例、执行记录、证据、缺陷、门禁策略的 Schema 与稳定 ID |
| add-demo-target-app | archived | establish-project-foundation | v0.1 | 示例企业应用与可开关的预埋缺陷、已知缺陷清单、基准自检 |
| add-playwright-execution-and-evidence | archived | define-core-test-asset-model, add-demo-target-app | v0.1 | Playwright 执行适配器、自定义 Reporter、不可变证据目录与脱敏 |
| add-quality-gate-and-reports | archived | add-playwright-execution-and-evidence | v0.1 | 确定性门禁、例外放行记录、HTML/Markdown/JSON/JUnit 报告、基于真实失败执行记录的最小缺陷报告 |
| add-cli-and-install-lifecycle | archived | add-quality-gate-and-reports | v0.1 | 完整 CLI 契约与安装、升级、修复、诊断、卸载、回滚 |
| add-agent-skills-and-tool-adapters | archived | add-cli-and-install-lifecycle | v0.1 | Qoder 为 alpha.2 首个自然语言端到端实证；Codex、Claude Code、Kiro 按兼容层级保留 |
| prepare-v0-1-versioned-distribution | in-progress | add-cli-and-install-lifecycle | v0.1 | 固定提交、本地预构建包、SHA-256、依赖许可和发布凭证；授权渠道验同一包 |
| plan-safe-project-setup | in-progress | add-agent-skills-and-tool-adapters, prepare-v0-1-versioned-distribution | v0.1 | 最小接入路径与预演设计，不默认装浏览器、不改配置 |
| harden-trusted-execution-integrity | archived | add-playwright-execution-and-evidence, add-quality-gate-and-reports | v0.1 | 全局执行异常不能放行；显式版本快照、凭证边界和中断清理 |
| validate-additional-host-workflows | planned | add-agent-skills-and-tool-adapters | 后续按宿主 | 把其他宿主的适配预览升级为真实新会话端到端支持；需相应模型授权 |
| run-v0-1-rc-pilot | in-progress | add-agent-skills-and-tool-adapters, prepare-v0-1-versioned-distribution, harden-trusted-execution-integrity | v0.1 | 在独立于本仓库的测试应用上做 RC 试点：干净环境安装、初始化、执行、证据、缺陷报告、门禁、修复后回归、用户配置不被破坏 |
| add-ai-case-generation-and-traceability | in-progress | add-agent-skills-and-tool-adapters | v0.2 | 需求到用例和脚本的生成、草稿审核、追溯查询 |
| add-declarative-api-plans | archived | add-ai-case-generation-and-traceability, harden-trusted-execution-integrity | v0.2 | 受限合成 GET v1、独立安装与 Qoder 新会话生成及三轮正式门禁 |
| add-web-plan-review | archived | add-ai-case-generation-and-traceability | v0.2 | Web 离线预审，固定页面、视口及拟采证；不授权或执行 |
| add-declarative-web-execution | in-progress | add-web-plan-review, harden-trusted-execution-integrity | v0.2 | 固定合成表单双视口真实复验通过，证据 P0 关闭；正式候选仍未验收 |
| add-web-scenario-blind-pilot | in-progress | add-declarative-web-execution, add-visual-and-responsive-testing | v0.2 | 陌生合成应用及多页面正式链路已用独立工程替身验证；真实宿主生成及四组盲测仍待验收 |
| unify-strict-evidence-admission | in-progress | add-evidence-lifecycle, add-spreadsheet-case-intake | v0.2 | 严格执行筛选、源头采证、视口闭包及分阶段迁移 |
| add-spreadsheet-case-intake | in-progress | define-core-test-asset-model, add-ai-case-generation-and-traceability | v0.2 | Excel/CSV 映射与原文追溯，授权范围与原表分离；Alpha.4 同包安装回滚已验证，安装后正式浏览器及另机待验 |
| add-table-batch-workflow | in-progress | add-spreadsheet-case-intake | v0.2+ | 多 Sheet 待审资产、串行状态及独立门禁与回填 |
| add-isolated-chrome-exploration | in-progress | add-agent-skills-and-tool-adapters | v0.2 | 专用浏览器、可核验视口、探索素材与正式执行权限分离 |
| add-trusted-spa-workflow | planned | add-spreadsheet-case-intake, add-isolated-chrome-exploration, harden-trusted-execution-integrity | v0.2+ | 可信现代 SPA，选中即停；正常、故障、恢复正式对照 |
| add-ui-reference-baseline | in-progress | add-visual-and-responsive-testing, add-isolated-chrome-exploration | v0.2+ | 固定静态参考版本与同状态渲染条件，分清需求与设计冲突 |
| add-defensive-check-planning | planned | add-spreadsheet-case-intake, add-quality-gate-and-reports | v0.2+ | 授权代码防护评审、常规边界及补充检查，按独立事实分类 |
| add-defect-triage-and-regression | in-progress | add-ai-case-generation-and-traceability | v0.2 | AI 缺陷分析、失败分类、有限次复现、智能去重、基于变更的回归范围（v0.1 的最小缺陷报告不在此处） |
| add-visual-and-responsive-testing | in-progress | add-playwright-execution-and-evidence | v0.2 | 视觉回归、响应式布局检查、设备与浏览器矩阵 |
| add-evidence-lifecycle | in-progress | add-playwright-execution-and-evidence | v0.2 / 企业试点前 | 容量、保留、归档、锁定和授权清理；已验证本地保护侧车，尚非受信企业锁账本 |
| validate-isolated-generated-execution | planned | harden-trusted-execution-integrity, add-evidence-lifecycle | v0.2+ / 不可信执行前 | 经过实际验证的隔离；不提前开放任意脚本 |
| add-ai-test-benchmark | in-progress | add-demo-target-app, add-ai-case-generation-and-traceability | v0.2 | 人工与 AI 路径分开，隐藏缺陷答案与固定指标分母 |
| add-enterprise-test-pilot | planned | run-v0-1-rc-pilot, add-evidence-lifecycle, harden-trusted-execution-integrity | v0.2+ | 经授权非生产 SIT/UAT，另验身份、数据、网络、终端与证据管理 |
| add-figma-design-fidelity | planned | add-visual-and-responsive-testing | v0.3 | Figma 节点与页面元素、计算样式的比对 |
| add-uat-workflow-and-manual-signoff | in-progress | add-ai-case-generation-and-traceability | v0.2 | UAT 手工验收流程与签收核验；真实用户外验独立 |
| add-multica-and-notification-integrations | planned | add-defect-triage-and-regression | v0.3 | Multica 任务与缺陷同步、飞书通知、CI 模板 |
| add-mobile-device-testing | planned | add-visual-and-responsive-testing | v0.4 | Appium 接入、模拟器与真机测试 |
| add-enterprise-and-offline-distribution | planned | add-cli-and-install-lifecycle | v0.4 | 企业内网与离线分发（含运行时依赖、浏览器、系统依赖）和企业制品策略，不阻塞 v0.1 普通预构建包 |

后续 Change 的名称和拆分会在进入时根据实际情况调整，调整后同步更新本表。

## 版本完成定义

### v0.1：最小可用闭环


冻结的 alpha.2 制品来自 `99c69b6a0f806809069a85d53e01b45bf3fe7b82`。后续仅更新核验文档，不重打同版本不同字节，也不混入 v0.2 自主生成开发。Qoder 已在该版的 macOS arm64 独立新会话完成已有可信测试的自然语言闭环，另有安装升级/卸载记录；其他宿主逐项标级，不继承端到端结论。

在示例应用上真实跑通以下流程，并保存验证证据：

1. 通过实际 HTTPS 或授权制品渠道安装最终版本包，记录 Git 提交、包 SHA-256 与依赖清单；`testops doctor` 和浏览器实际冒烟分别记录。现有固定 Git 安装只能证明现有提交的渠道。
2. 至少一个真实宿主在独立新会话识别并调用 Skill 完成测试流程；只有安装或发现、需要显式指定子代理、尚未登录的宿主分别记录，不宣称完整支持。
3. 用结构化用例驱动 Playwright 脚本执行，每条用例都有执行记录和证据。
4. 预埋缺陷被发现，生成含复现步骤、预期、实际和证据的缺陷报告。
5. 质量门禁拦截不满足规则的结果；修复后重新执行，门禁通过。
6. 不依赖任何 AI 模型时，执行、报告、门禁仍可独立运行。
7. 在 macOS、Linux、Windows 上，以 Node.js 22 与 24 运行统一验证与安装验证，有真实执行记录（远程 CI 或等效的真实环境）；没有证据的平台不声明支持。
8. `run-v0-1-rc-pilot` 在独立于本仓库的测试应用对同一制品完成检查，包括升级/回滚和配置保护；版本变更后重验。
9. 不可信脚本不得直接执行；异常全局退出、测试资产契约失配或证据无法核验时不得放行。正式远程发布需要单独授权。

上述条件及 P0/P1 缺陷阻塞 RC 放行。草案、追溯、受限计划和视觉切片可随预发布包验证，但完整 v0.2 Change、未申请支持的宿主及企业网络不阻塞 v0.1；企业数据试点必须先通过证据和执行边界审查。

第 4 条的缺陷报告指最小缺陷报告：由确定性程序根据真实失败的执行记录生成，记录关联需求与用例、环境、执行版本、前置条件、复现步骤、预期、实际、失败状态、证据和初步分类；未做重复复现或根因确认时如实标注。AI 缺陷分析、智能去重、自动复现和回归范围分析属于 v0.2。

### v0.2 至 v0.4

v0.2 主目标为宿主驱动的“原始需求 → 审核 → 真实执行 → 证据、缺陷、回归和报告”闭环。[按用户任务验收](v0.2-product-sequencing.md)，不按命令或模块数量验收。企业真实试点必须先具备授权身份、数据和证据治理；未实测的能力不前置为已交付。

Alpha.5 批次主线先在固定合成 Core 验证签名、账本、原生运行和整表门禁，再扩展普通安装的独立信任根、异常进程对账和可审核的通用 Web 步骤；随后接多角色、API 多步骤与回归。Chrome 宿主真实接入、另一台 Mac、其他设备及企业业务统一按[外部验收台账](deferred-acceptance.md)后置。

## 已知问题与技术债务

- TypeScript 锁定在 6.0.x：`typescript-eslint` 8.75 尚不支持 TypeScript 7。升级条件是其 peer 依赖范围覆盖 7.x。
- 安装与发现：仓库自带项目适配，不依赖第三方 `skills` CLI。Codex、Claude Code 和 Qoder 有历史真实发现证据，Kiro 发现待登录；逐级见[能力矩阵](v0.1-capability-matrix.md)。
- 远程工作流尚无已核对的 CI 运行记录。R3 在真实 macOS arm64、Debian x86_64、Windows 11 ARM64 上分别覆盖 Node 22/24，浏览器实跑与条件跳过见试点记录；不能沿用为新版本候选证据。
- npm 10 在 `npm install -g git+<地址>` 时不会为 `prepare` 安装开发依赖（本机复现，见 ADR-0003）。当前通过渠道 A（`dist/` 入库）解决，普通预构建包在 `prepare-v0-1-versioned-distribution` 实现。
- 渠道 A 当前只验证了"无需编译""无需开发依赖"两种场景；"企业内网""完全离线"两种场景在引入运行时依赖和浏览器后需要重新设计，尚未声明支持。
- 历史无 SSH 的 HTTPS 验证基于环回服务和预热缓存；当前远程基线和最终版本包的冷安装必须分别记录。
- Alpha.4 加入锁定的 Playwright Core 后有 8 个运行时依赖包，Git 安装需要访问 npm registry 或镜像。Git 安装时 `package-lock.json` 对安装方不生效，直接依赖已精确锁定，但 `ajv` 的 4 个传递依赖按版本范围解析；在 `add-enterprise-and-offline-distribution` 中用 `npm-shrinkwrap.json` 或预打包处理（ADR-0007）。
- 资产中的批准记录是文件里的声明，不等同于身份认证；常规资产审批不是身份认证（ADR-0008）；独立人工例外已支持受信公钥核验，不替代资产审核。
- 示例应用测试资产由 AI 编写，审核状态为 `in-review`，需要人类维护者批准后才能作为正式运行的依据；在此之前只能用于探索性运行。
- 执行隔离：`testops run` 在独立进程组中执行、有整体超时，但不是代码沙箱，不拦截浏览器请求、不限制脚本访问网络和文件系统。容器或虚拟机隔离需要容器运行时，本机没有，尚未实现（ADR-0009）。
- `testops run` 只验证了 Playwright 1.65.2、`.mjs` 配置；macOS 已实测 Chromium、Firefox、WebKit 的交互遮挡对照。TypeScript 配置和真实移动设备仍须专门验证。
- 证据没有完整容量与保留治理；`add-evidence-lifecycle` 在真实企业试点之前完成，不通过删除失败证据减小体积。

Alpha.5 的项目探索先交付源码或黑盒并行入口、结构化业务地图和来源区分、用例草案与批量范围审核。下一阶段先接独立受信宿主的观察和签署交接，再接可靠的通用重复执行；真实宿主 MCP、现场设备和企业环境后置。

### 域名驱动探索接续

离线分流、同 URL 状态图与恢复、范围独立审签在既有探索 Change 增量交付。合成动态 Chrome 与静态模式互不替换。下一步优先验证新会话的真实宿主 Skill 选择与具备执行层约束的 Chrome MCP 通路；未满足时仅限受控合成或人工交接。真实登录、跨域依赖与通用正式批次仍须分别准入。

通用操作桥优先保留受信内存模式；真实联机对代理、入口身份、连接目标和浏览器权限的强制校验先于任何扩权。下一步在受控合成范围内验证真实宿主会话和 MCP 中介是否覆盖全部权限，再分别推进独立业务预期、脚本准入和确定性批次。

独立合成浏览器服务先在 macOS 验证私有 IPC、系统 IP 隔离、运行回收与只读 MCP 接入。跨宿主正式验收与扩动作要分别完成；功能用例仍按来源、人工预期、独立执行审批和确定性运行分阶段。

通用交互先完成静态可信合成文档的原生折叠和动态出现的导航，再逐类验证输入、联动和自定义组件，未验证的动作保持关闭。目标范围预览先于真实网络运行；后续在合成环境单独验证强制出口和签准，而不是给合成服务开放网络。

原生表单先验证纯合成选项切换、显隐及原生必填，再独立验证动态组件与可信输入；随后为实际经审核的业务规则增加版本和执行交接。未向 MCP 开放真实填写。

### Alpha.5 通用动态探索后续
将已隔离的固定动态合成事件、独立业务预期、离线目标待审分开收敛。下一步优先把已审核预期和观察锚点接到原生逐步待审设计，再验证受限 MCP。目标传输须独立证明网络范围可执行约束，在此之前不启用真实本地 HTTP 或企业地址。

### A/B/C 跨主线离线交接
目标观察验签、多预期合并、阶段 E 预检分属独立权限。后续先为最小可见性计划接独立 E 审批、一次性运行许可与运维隔离，再联调固定合成 HTTP 和执行反馈。未经安全边界独立验证不启用通用动态网络。

### A/B/C 合成运行工程增量
实际回环取件只交付经核验字节给隔离浏览器，下一步需要独立验证直接 HTTP 出口隔离和会话授权。B/C 同一版计划已衔接独立审核；后续需验证受信执行器和正式一次消费，才能接入 RunStore。


### A/B/C 同资产工程闭环接续
先用固定合成交接方式的真实 Chrome 观测、同一原生用例和同一版 V3 计划完成原生运行；按证据、实际断言、报告及门禁独立核验。后续沿用当前记录模型接串行批次及中断对账；生产签名、独立账户和浏览器联机出口不借用合成许可。

同一合成 Core 已开始复用原批次账本。下一步为受信宿主增加可复核批次结果导出和崩溃后原生 ID 人工对账；跨设备调度、长期运行账户及真实业务环境继续独立验收。

四用例合成批次优先于通用真实域名；以原生运行和对账产物作为 HTML、CSV、XLSX 同源。公开消费者先只读，下一步分别推进独立账户的正式派发与未知中断、跨平台隔离。

下一顺序：先把人员精确列表断言接 V5、既有语义与独立 E，再完成截断进程后受保护账本、原生 Run 和手动决策的一致对账。真实 HTTP 出口、独立运行账户和通用厂商身份后置，不能借同 UID 演示外推。

### Alpha.5 本轮收敛顺序

先核对同一人员搜索来源、V5 原生用例和实际计划，验证受信登记、普通消费者和正式合成门禁；其后收敛中断对账、独立账户部署前置条件及高保真参考接口。复杂表单与基础下钻只推进固定合成能力。全面菜单、自定义控件和浏览器直接 HTTP 隔离不属于本轮。

### 通用内核与高保真测试接续

优先复用原生控件与受限 V6 计划，把真正有数据的固定合成两个业务和两个 UI 视口接通；保持真实目标、跨 UID 正式服务、活动 Chrome 进程树接管和 Figma OAuth 后置。UI 比较仍是工程态，待独立正式采证和门禁契约验收后再接生产侧执行。

### 多级控件、HTTP 与 UI 的下一道门槛

已出现的隔离缺口不通过降低 Chrome 沙箱补齐。后续先验证可信中介与浏览器的端到端协议和强制文件边界；合成 UI 工程对照另行建设独立正式准入和原生 Run 证据，不借联合查看替代。


### Alpha.5 同源联合优先级

优先完成固定合成页面的 UI 准入、严格证据消费、实际原生闭环和同源门禁接线，保留浏览器强制网络和文件隔离独立阻塞。 见[本轮交付及验收边界](alpha5-joint-admission-checkpoint.md)。


### Alpha.5 原生 UI 的当前关键阻塞

正式数值入库链路已接；实际被保护浏览器建页失败，需要同等或更严格的可用浏览器运行环境，不复制失败配置凑矩阵。 见[本轮实证](alpha5-native-ui-joint-checkpoint.md)。


### Alpha.5 分离业务矩阵与双侧正式验收

人员 V6 的明确视口和场景属于业务验收；替代工作器验收后，再推进 UI 正常／故障／恢复和同源配对。 见[平台诊断与本轮实际结果](alpha5-protected-browser-checkpoint.md)。
