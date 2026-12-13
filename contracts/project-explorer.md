# 项目探索：输入、成果与人工审核

## 从一句话开始

在当前项目完成工具安装后，可对受支持的宿主说：“只读分析当前项目，给我待审核的测试用例，暂不访问或执行。”若只有域名，可以说：“先为这个域名准备黑盒探索范围，不自动打开页面，不发送或保存。”宿主负责语义理解；TestOps 在本地生成索引、校验草案和保存成果，不要求独立模型服务或 API Key。

```bash
testops skills install --tool qoder --project . --skill testops-project-explorer
testops project-explore index . --save --json
testops project-explore blackbox-plan example.invalid --save --json
testops project-explore api-plan https://example.invalid/api --openapi ./openapi.json --json
```

Codex、Claude Code、Qoder、Kiro 的项目级路径独立处理。同名自定义文件不会覆盖，未选择探索 Skill 时不替换原 Web SIT Skill。真实宿主的新会话发现和自动调用仍待验收；Multica、Dots 及其他宿主没有已验收安装适配。

## 校验结构化草案

这是由宿主产出、由用户复查的示例 JSON；下列摘要是假值，不代表真实需求文件：

```json
{
  "version": 1,
  "sourceId": "DOC-1",
  "sources": [{
    "id": "requirements-note", "kind": "requirement", "locator": "docs/requirements.md:12",
    "digest": "sha256:0000000000000000000000000000000000000000000000000000000000000000"
  }],
  "features": [{"id": "market", "module": "专家市场", "title": "浏览目录", "sourceIds": ["requirements-note"]}],
  "claims": [{
    "id": "catalog-visible", "featureId": "market", "subject": "目录可见",
    "statement": "打开市场后显示目录", "sourceId": "requirements-note"
  }],
  "cases": [{
    "id": "browse-market", "featureId": "market", "title": "从侧栏查看目录",
    "testType": "ui", "category": "functional", "priority": "high",
    "steps": [{"id": "open-market", "action": "从侧栏打开市场", "claimId": "catalog-visible"}]
  }]
}
```

```bash
testops project-explore prepare ./project-draft.json --basis <可选的已保存索引或页面地图摘要> --save --json
testops project-explore show <草案摘要> --json
testops project-explore export <草案摘要> --format xlsx --out project-review.xlsx
testops project-explore delta <上次索引摘要> --project . --json
```

生成草案时会另附 14 类防御性待审清单：未找到依据时标记未知，不发起安全探测，也不证明漏洞或防护有效。

本地成果位于 `.testops/explorer`，不覆盖原始资料。导出可选 `json|outline|csv|xlsx|md`，`outline` 输出既有 `testops draft` 的 JSON 输入；所有格式写到私有 `exports`；不应将含业务内容的成果、日常资料或身份凭证提交到 Git。用例状态永远是待审，引用声明、字节匹配、“已生成用例”和“通过测试”含义不同。观测、推断与来源冲突不自动生成权威业务期待。

## 批量范围审核

`scope <草案摘要> <选择JSON> --save` 生成阶段 D 的待签材料。选择的 `includedCases` 和 `excludedCases` 必须构成完整、互斥的用例集；`roles`、`targets` 只填逻辑标识，不填账号秘密。必填键还包括 `operations`、`forbiddenOperations`、`stopConditions`、`evidence`、`maxOperations`、`maxDurationMs`。例如可以允许 `observe`、`navigate`、`search`、`filter`、`select`，明确停止于 `before-submit`。发送、提交、审批和主动安全探测不在此阶段允许范围。

受信宿主可以独立验证 Ed25519 并绑定下一阶段计划与脚本摘要。项目 JSON 不可指定公钥。签过的 D 阶段不是脚本准入、正式执行或采证授权；本版 CLI 不提供任意正式运行或通用宿主自动浏览。

## 黑盒及服务限定

只给 URL 或域名就可以生成目标待审材料，不要求源码。内部工程适配只观察当地合成应用中逐页授权、同源、页面可见且预先确定无副作用的链接，不搜隐藏路径、不点按钮、不填登录、不调用猜测接口。未访问部分不计通过。页面地图能以 `page-import <计划JSON> <地图JSON> --save` 复核结构与预算，导入依然不证明采集真实或已经授权。只给 API 地址而没有明确接口契约时，输出未知，不发送请求。

## 从只有域名到可审核材料

| 用户意图或材料 | 路由 | 本步输出 |
|---|---|---|
| 查域名归属、摘要网页、只贴网址 | 不触发 | 不访问网站 |
| 测试网址、了解系统有哪些业务功能 | 黑盒 | 零请求入口预审；不要求源码和完整路由 |
| 源码或部分源码 | 源码或局部源码 | 在指定目录索引，未提供的模块保持未知 |
| 接口文档、Excel 用例、设计基准 | API、用例或设计 | 使用实际提供的材料，不猜接口或设计 |
| 同时给源码、文档等资料 | 混合 | 分开记录来源，不消解原资料冲突 |

`testops project-explore route "根据域名生成待审用例" --inputs url --json` 是本地确定性分流示例；输入类别可组合，不能代替授权。请用不含网址中的机密参数、身份凭证或账号的简短任务描述。无来源的模糊描述可能需要澄清；分流规则不等于真实宿主模型已主动选择 Skill。受支持的安装方式也不代表任一客户端的全部浏览器操作有可执行的授权边界。

**如何判断产出：** 同一个 URL 中选中的 Tab、Drawer、Dialog 和角色可能不同，不能只按 URL 计数。返还已发现的业务路径、未覆盖与权限阻塞范围，以及逐步预期的来源。“能选中专家”与“成功发送对话”是两个不同验收事项。当前 UI 看到的规则是观测，不是已确认需求；导入状态图与恢复检查点均不构成独立采证、人工签署或正式通过。未有原生宿主新会话或真实 MCP 接入实证时，明确标记待验收。

### 状态图与续接

`state-import <JSON> --save` 接收 `{version:1,targetId,maxStates,maxSteps,observations,actions}`，或已规范化的 `{digest,checkpoint}`。观测只接受 `routeId`、`roleId`、`viewportId` 与 `regions`、`facets`、`controls` 逻辑标识；不提交页面源码、DOM、表单值、凭证或可直接运行的脚本。最多 64 个状态、128 条转换；动作按观察顺序关联，下标一致。不同的标签、弹窗或选择状态由 `facets` 表达；不得把随机业务 ID 和时间当状态。导入只能核对结构和摘要，来源仍未验真。

`state-resume <成果摘要>` 只回读已知检查点。新观察经适用的批准另行取得后，`state-append <旧成果摘要> <JSON> --save` 可追加 `{action,observation}` 到新摘要，旧材料不改；不自动开浏览器、不重放、不恢复授权。用例草案里可用 `kind: "observation"`、`locator: "state:sha256:<状态ID>"` 和状态图成果摘要定位其依据，再以 `prepare --basis <成果摘要>` 核查对应节点；依旧是待确认特征而非正式预期。

### 与独立人工审签者交接

1. 用 `scope-signing <保存的范围摘要> <审签元数据JSON>` 导出人工核对文本、`message` 和签名输入 `signingBytesBase64`。元数据只包含 `reviewerId`、`issuedAtMs`、`expiresAtMs`、`nonce`（32 位小写十六进制），时间为 Unix 毫秒，最长 24 小时。
2. 由独立持有 Ed25519 私钥的审核者核对材料并签署：按 Base64 解码 `signingBytesBase64` 后对原始字节签名；回执为 `message` 的字段加 `signature`（不带填充的 Base64URL）。不要把私钥交给 AI、项目或此 CLI。
3. `scope-check <保存的范围摘要> <回执JSON> --reviewer <ID> --public-key <公钥PEM>` 只验证对指定公钥的签名。使用由审核者通过可信渠道单独提供的公钥；通过不等于建立生产信任，不写正式审批记录，不确认业务预期。
4. `scope-handoff` 在同样参数上加 `--plan <待审清单JSON>`。清单绑定 `packetDigest`、`scopeDigest`、`planDigest`、`scriptDigest`，以及 `caseIds`、`roles`、`targets`、`operations`、`evidence`、`stopConditions`、`maxOperations`、`maxDurationMs`；可缩小已签范围，不可越界或移除停止条件。本步不核实实际计划/脚本文件字节，不生成执行或采证许可。

### 通用结构观察与业务地图

通用适配器当前仅供受信工程宿主使用，合成资源在内存中交付，项目和模型不能配置它去访问真实域名。它从实际 DOM 识别原生元素和部分 ARIA 语义，不要求开发者准备定位 ID。结构信息不包括表单当前值；允许显示的短名称由独立可信配置限定。会话绑定当前观测、控件、预算和时效；更改观测后不得重放候选。真实动作只允许在合成资源中跟随符合条件的可见普通链接，不执行通用业务按钮、填表、提交、任意脚本或网络请求。读取的是结构，不是完整页面可访问性合规证明。

`business-map <状态图摘要> <业务归类JSON> [--save]` 输入为 `{version:1, features:[{moduleId,featureId,anchors:[{stateId,controlId}]}]}`。控件必须存在于所引用的具体状态，地图给出草案可用的来源锚点。此流程保留未映射的状态，覆盖分母、业务含义及期待仍需人工确认；既不是验收也不证明已发现完整系统。

### 两项离线交接检查

- `chrome-bridge-preflight <锁定JSON> <能力清单JSON> --mcp-proposal <JSON> --archive <本地包>` 核对独立版本和 SHA-512 锁定值，以及声明的中介工具面。清单为 `{version:1,exposure:"mediated",tools:["observe_structure","inspect_control","propose_navigation"]}`，这三个是受控接口预期名称，不是官方 Chrome DevTools MCP 原生名称。通过仅代表等待运行验证；不安装、不启动、不连接，不认定宿主隔离。不能使用项目自行提供的锁定值替代审核者独立获取的锁定值。
- `scope-check-files` 使用 `scope-handoff` 的参数，并加 `--plan-file <文件> --script-file <文件>`。两个文件单独读取并重新计算原始字节的 SHA-256（每份非空、最多 1 MiB）；不匹配则拒绝。匹配时仍是阶段 E 待审，不执行或解析脚本语义。更换文件及声明摘要会生成新的待审绑定，不继承独立脚本批准。

### Qoder 原生接线：本机合成实验

`testops project-explore qoder-lab-config --json` 只输出一个项目临时配置，不改现有 Qoder 配置、启动浏览器或调用模型。只在隔离临时目录与新会话里使用。此工程专用 MCP 仅支持 stdio 的 `observe_structure`（固定合成页、有界结构）、`inspect_control`（读取当前结构中一个控件）和 `propose_navigation`（仅尝试当前可见的受控合成链接）。不存在 URL、Shell、文件、脚本、发送、表单业务写入入口，不接真实域名。浏览器仅在第一次实际观察调用时启动，连接关闭或超时回收，不承接旧会话。

Qoder CLI 1.0.46 的工程预验：空白 HOME、项目级 Skill 安装、隔离配置、macOS 禁网，`skills list` 可以发现 Skill；用 `mcp add-json --scope local` 仅向临时项目登记合成桥，原生 `mcp list` 可以握手显示 Connected。该管理命令并不证明真实模型选择了 Skill 或已调用业务工具。独立 stdio 客户端的本机 Chrome 工程实跑与真实模型验收分开。

真实模型验收须额外批准：新会话，不显式指定 Skill、不传项目资料、不启用通用 Shell 或其他 MCP。只发合成任务和固定小型合成页的结构；以宿主独立的 Skill 启用事件（若有）及 MCP 工具实际回执为证据。模型自述不算自动选中。没有权限、登录或可验证事件时，分别记录未验，不重试或放开工具面。

### 独立浏览器服务（macOS 合成试验）

在宿主沙箱**之外**另开终端运行 `testops project-explore browser-lab-start --synthetic-only --json`。服务在前台运行，输出一次性清单路径，不永久运行、不改系统配置、不安装开机任务。用 `browser-lab-status <清单路径>` 核验清单有效期和文件边界；命令不会连接，不能据此判断服务正在线。用 `qoder-lab-config --lab-session <清单路径>` 获取宿主的单服务配置；宿主子进程只运行普通客户端。这个配置不包含认证令牌，只指向本机私有文件。默认无此参数的旧配置保留给独立离线测试，不应在已受限的真实宿主里用来替代隔离。

单实例、同账户私有目录与单次随机凭证，最长两分钟；握手之后真正的 MCP 业务仍需看到有效响应。管理诊断也会消费该一次性会话；另开新服务才能重新连接。客户端结束、超时或 Ctrl-C 终止服务。浏览器工作器需要 Chrome 自身的本机 Unix 套接字启动，但 OS 策略拒绝 IP 套接字，合成资源也不透传网络。此测试不承诺同 UID 对抗、防任意文件访问的 OS 沙箱或所有异常退出的子孙进程隔离。宿主若禁止本机 IPC，保持阻断，不改系统设置。

`observation-drafts <保存的状态图摘要> <归类JSON> [--save]` 复用业务地图输入，按确切状态/控件生成可见性待审草案，包含页面、角色、视口和来源。可见性期待仍为未知，未运行、未批准，不将结构导入当独立采证。要安排执行，继续使用现有的范围审签和文件字节核对；草案输出不是正式执行输入。

### 合成交互与测试设计

独立合成实验的 `propose_disclosure` 只接受当前会话、目标、状态、观测代次和控件 ID，动作仅 `expand-disclosure` 或 `collapse-disclosure`。它只针对受信静态合成夹具中的原生 `details/summary`，关闭页面脚本，实际核验控件和前后状态再登记。展开出现的入口需在新观察重新选择，并受原有资源范围约束。不能提交选择器、自由点击、输入或调用任意脚本。

公开合成语义由受信静态夹具明确逐元素标注，并和其可见内容核对。普通页面仍使用允许词表，不开放原始正文、表单值或用户信息。没有为真实站点建立可靠的敏感信息过滤、实时交互或采集授权。

用 `interaction-drafts <保存的状态图摘要> <归类JSON> [--save]` 对确有锚点的导航、展开、收起、检查准备待审设计。每条保留动作和前后状态；未观察到的功能不补造，业务预期仍未知，不能自动作为正式执行计划。导入状态图不证明真实采集。原有 `observation-drafts` 继续提供基础可见性草案。

`target-preview <目标配置JSON>` 只接受 `{version:1,entry,assetOrigins,apiOrigins,maxRequests,maxResponseBytes}`。输出规范化目标和范围摘要，不解析 DNS、不导航、也不批准访问。真实目标的出口、重定向和连接身份约束尚未完成；不可用合成服务冒充目标站或绕开限制。

### 固定合成表单

`testops project-explore form-lab <delivery-method|training-format> --synthetic-only --json` 用独立 Chrome 观察两个固定合成场景。只在固定单选控件选定允许的合成选项，回读关联字段的实际显示与浏览器可见必填状态，然后恢复占位项。页面资源只在内存提供，无提交表单、脚本或真实数据；普通项目、用户 URL、通用填写、自定义控件与脚本动作不支持。这里的离线是浏览器上下文隔离和内存路由，不新增生产网络沙箱。

可加 `--save` 保存完成后的匿名状态图，再按具体控件和状态交接 `interaction-drafts`。差异是合成观察，不是正确业务预期，不产生正式通过或执行许可。未发生的字段行为不得作为真实证据。MCP 尚不提供通用表单动作。

### 动态合成实验、独立预期与目标待审
- `dynamic-lab workshop|dispatch --synthetic-only`：仅运行安装包内固定合成文档，使用实际浏览器标准选择事件观察状态。没有 MCP 自动代选、远程目标、用户输入、提交或正式测试。不保存观察；Chrome 的临时文件在退出时回收。该路径不提供任意页面脚本或完整沙箱。
- `expectation-prepare <状态图成果摘要> <材料.json> --save`：材料仅含 `grouping` 和 `input`。沿用交互草案的归类规则；`input` 包含 `expectationId`、`projectId`、`caseId`、`moduleId`、`featureId`、`edgeIndex`、`inference`。来源图经核验，但导入观察不等于实测证据。
- `expectation-signing <独立预期成果摘要> <材料.json>`：材料仅含 `history`、`decision`、`reviewerId`、`issuedAtMs`、`expiresAtMs`、`nonce`，返回审阅文本与签名字节，不读取私钥。首次审核的历史为空数组。决策含 `action`、`text`、`sourceRef`；动作可取 `confirm|modify|reject|defer|requirement|characterize`，引用需求必须提供其 SHA-256 摘要（不验证原文，也不等同于确认预期）。独立审核者签署返回的字节，以 base64url 写入 `receipt.signature`，历史为按顺序排列的 `{decision,receipt}` 数组。
- `expectation-check <独立预期成果摘要> <历史.json> --reviewer <ID> --public-key <PEM> [--head <外部独立保存的摘要>]`：按操作者独立取得的外部公钥验签，不建立生产信任。未给可信链头时，只证明提交的链有效，不证明它是最新历史。当前版本要求整条签署链仍在有效窗内；不支持跨审核身份轮换。业务预期确认与范围、计划准入、执行和采证明确定义为不同权限；待审决策不能进入门禁。
- `target-review <材料.json>`：含 `version`、`target`（原目标预审配置）、`projectId`、`sessionId`、`roleId`、`validFrom`、`validUntil`、`maxTotalBytes`、`maxDurationMs`。时间使用 UTC ISO 毫秒格式。输出绑定材料，并不代表授权；传输保持关闭。

### 将独立预期绑定到一个原生用例步骤
1. 用 `prepare ... --basis <状态图摘要> --save` 产生原生草案。该步骤的声明必须引用相同状态图和该观察动作的起始状态。
2. 用 `expectation-prepare <状态图摘要> <材料.json> --packet <草案摘要> --step <步骤ID> --save` 锁定已有草案。签署前核对显示的原生用例、版本、步骤和操作。旧版不带步骤定位的签署不得转用。
3. 独立审核人签署，并从独立渠道取得其公钥及当前版本链头。用 `expectation-bind <预期摘要> <历史.json> --packet <草案摘要> --head <独立链头> --reviewer <ID> --public-key <PEM> [--save]` 重新验签并生成 `assertion-draft-view`。

投影只替换这一步的预期，原始草案和观察不变，其他步骤不自动确认。它是带来源的独立草案视图，不会修改或登记正式用例，不能作为执行输入。保存的是当时的核验快照；回读不重新验签，不保证签名现在仍有效。CLI 无法验证操作者如何取得公钥和链头，也不建立生产信任根。

### 三主线的离线接口
- A：`target-observation-signing <目标审核JSON> <签署材料JSON>`。沿用 `target-review` 的原始输入；签署材料含 `policy`（`maxPages/maxStates/maxOperations`）、`reviewerId/issuedAtMs/expiresAtMs/nonce`。`target-observation-check <目标审核JSON> <回执材料JSON> --reviewer <ID> --public-key <PEM>` 核对 `{policy,receipt}`，仅公开结构观察。签名时段须在目标提议窗口内且不超过 15 分钟。回执未消费，连接仍关闭。
- B：`expectation-merge <草案摘要> <合并JSON> --expectations-digest <独立摘要> --reviewer <ID> --public-key <PEM> [--save]`。清单为 `{version:1,items:[{expectationArtifactId,head,history}]}`，公钥与含链头清单的 SHA-256 原始字节摘要从独立审核方获取，并通过 CLI 单独输入；不能对不受信清单即时自算后当作认可。当前 CLI 每批用一把预期审核公钥；多步骤只合并同一原稿、用例和基础版本。精确重复不增覆盖，各条来源保留；同一步无法区分的冲突需人工解决。结果仍是独立草案，保留未确认的步骤。
- C：`stage-e-preflight <范围摘要> <D回执JSON> --reviewer <ID> --public-key <PEM> --expectations <合并JSON> --expectations-digest <独立摘要> --expectation-reviewer <ID> --expectation-key <PEM> --plan-file <文件> --plan-digest <摘要>`。从原包及原回执现场重验 B，不消费保存的草案视图；从另一独立公钥复核 D，检查实际计划文件的 `sha256:` 原始字节摘要。仅识别单个用例的有界可见性声明，语义是否等同于业务文本仍需人工复核，没有执行器或证据路径。范围回执、合并摘要、计划摘要都不能替代 E 审批或正式运行授权。

### 合成传输工程入口、多断言及独立 E 审核
- `loopback-lab --synthetic-only [--save]` 无用户目标参数。仅本进程在它自己创建的临时 127.0.0.1 服务上实际取件一次，校对固定字节后关闭服务；禁 IP Chrome 渲染已校验内容、执行固定合成原生选择并测量视口。保存的是带各自来源的合成工程状态图，可用已有 `interaction-drafts` 读取，不保存 HTML 或正式证据。
- 计划版本 2 沿用用例、范围、视口、预算、停止条件等字段，`assertions` 为 `{id,stepId,kind:'visible'|'required',label,expected:boolean}` 列表。只进行预检，不据此假设定位已存在或文本等价。
- `assertion-semantics-signing <草案摘要> <材料JSON>` 和 `assertion-semantics-check <草案摘要> <回执JSON>` 需要与原计划相同的 `--plan-file`，以及 `--expectations`、`--expectations-digest`、`--expectation-reviewer`、`--expectation-key`。材料含 `mapping/reviewerId/issuedAtMs/expiresAtMs/nonce`；`mapping` 为 `{version:1,steps:[{stepId,expectationId,assertions:[{id,kind,label,expected,rationale}],uncovered:[]}]}`。验签材料是 `{mapping,receipt}`，显式指定审核者公钥。未覆盖的业务部分不得被误作完整自动化覆盖。
- `stage-e-signing`、`stage-e-check` 复用 `stage-e-preflight` 的全部参数，另加 `--semantics <语义回执JSON> --semantic-reviewer <ID> --semantic-key <PEM> --e-review <JSON> --e-reviewer <ID> --e-key <PEM>`。E 材料包含 `executorDigest/issuedAtMs/expiresAtMs/nonce`，回验加 `signature`。D、B 语义、E 使用独立身份和公钥；验证时重新读取计划字节。执行器摘要仅为送审输入，并非验过实际执行器字节。
- 单机许可消费仅为受限工程内部测试，不派发运行。合法 E 回执不可当作正式运行许可或采证许可。通用目标网关、可信 nonce 消费部署、浏览器实际网络放行、正式批次与门禁不在该入口。


### 有序声明式计划的内部工程接线
V3 增加 `operations`，每步为 `{stepId, kind:'select-option', label, fromOption, option}`；动作顺序必须与原生用例一致且每步均有必要断言。预算同时计算操作和断言。V1/V2 保持旧契约。此工程闭环仅内置可信固定合成页面、一个角色和一个视口；证据只批准逐断言结构化数据，不采截图、Trace、Video、DOM 或网络正文。E 审批本身不发运行权，仍须独立合成运行许可。没有公开目标访问或正式执行命令。

`project-explore browser-capability` 不接受 URL、用户配置或采集策略；只报告组件与已知阻断。V3 签署入口返回逐步审核视图，签署字节不变；审核视图没有任何运行权。固定合成批次使用内部受信监督器，不向普通宿主开放凭签名自行派发。

V4 保留有序原生选择，增加布尔 `enabled` 断言；旧 V3 不能使用该新断言。固定合成 MCP 可显式启用 `--synthetic-session-only`，使用当前票据执行最多三步。报告转换入口只接符合契约的可信本地投影和独立摘要，转换成功不构成门禁放行或执行批准。

合成人员候选模式显式使用 `--synthetic-personnel-only`，只允许从当前职能观测中选择已登记固定检索或清空；不支持任意输入。普通 CLI `reviewed-runtime` 只接托管方预登记的本机可信合成任务。只有已有私有连接凭据且托管方持独立批准，才可提交；连接凭据不能增加任务或签批。只读 `inspect` 不清锁、不授予恢复和重放。

### 固定合成人员 V5 与批准批次消费

`testops project-explore unified-lab-config --json` 只生成本机独立 stdio MCP 配置，不启动进程、不调用模型。统一模式仅允许内置配送、培训、人员目录和工单夹具；当前观察和受控候选工具为 `observe_candidates`、`choose_candidate`。

人员计划 V5 仅适用于软件包固定的离线合成人员目录。输入限当前候选绑定的合成值，清空是明确的已审动作；报告分别保存字符串、数量和有序名单，不能用列表可见替代。与既有版本一样，设计草案不授予运行。托管方必须独立核对原生用例、业务预期、语义、范围、阶段 E、实际执行器及一次性许可。

普通安装用户只接收托管方发放的私有凭据，不接收签名私钥或目标数据。凭据不得提交、共享或打印。

```sh
testops reviewed-batch health ./private-endpoint.json
testops reviewed-batch submit ./private-endpoint.json
testops reviewed-batch status ./private-endpoint.json
testops reviewed-batch report ./private-endpoint.json --out ./approved-result.json
testops reviewed-batch-report ./approved-result.json --digest '<独立核实的报告摘要>' --format xlsx --out ./approved-result.xlsx
```

`submit` 只确认已接收，不表示成功或通过；断开后不可重试，只查询服务状态或请托管方独立对账。正式报告仍来自原生结果以及批次账本，未派发、显式排除、不明或受阻不得标为通过。`deployment-check <服务目录> <声明的客户端 UID>` 仅检查目录和声明用户身份，并保持生产部署阻断。它不建立独立信任根、不创建系统账户、不改权限或注册服务。浏览器直接 HTTP、任意脚本、真实企业目标和宿主模型联机不在本入口范围内。

### UI 高保真参考（只读公共契约）

安装包子路径 `ai-testops/ui-reference/fidelity` 提供 `digestUiFidelityReference`、`uiFidelityReviewBytes` 和 `compareUiFidelity`。`ui-fidelity-reference/v1` 保留 Figma、静态文档、参考截图、人工核准页面、组件规范五类来源及原件摘要；审核独立签名覆盖参考版本、上下文、目标映射、比较单位和容差。未来适配器只接收已提供的原件字节，此入口不包含联网抓取、OAuth 或基准覆写。正式证据仍由原生系统对账，调用方须独立持有参考/运行/证据摘要、公钥，以及该运行原始结构化观测。比较结果附原件及证据引用，不等于采集成功或正式门禁；草案、上下文漂移、目标映射不清或数据缺失不能作为通过依据。

#### 托管方与中断恢复

托管程式在私有 POSIX 目录内调用受信注册接口。注册签名绑定批次身份、账本目录、原生资产及配置的摘要、独立运行许可、用例依赖、预算和期限；运行重新校验，消费者 socket 无注册方法。托管程式由操作者启动、停止，不会创建系统服务。登记在同一账本中不覆盖；持有接入凭据不能自选审批公钥、待测地址或计划。

强制退出后分开检查托管登记、接收标记、既有账本链头、一次性许可消耗、派发边界及原生证据。通过外部固定的托管审核公钥核验注册胶囊，不从项目文件接受新的信任根；历史证据不足仍不可判定。可证实已结束的运行才可经另一审核身份补写独立人工结论，既不补造账本事件也不重放。仅证明服务 PID 已不存在不足以证明它以前的所有后代进程都已退出。

部署预检只为独立账户准备：待部署端要有独立服务 UID、审核根来源、私有账本、受保护的执行器和受控进程启停，客户端仅有提交和只读权限。现有同 UID 工程 socket 不是跨账户传输方案；永久启停、系统权限、升级和卸载的独立部署均未验收。

### 固定合成高保真工程入口与 V6

`testops ui-fidelity-lab prepare <desktop|mobile> --reviewer <审核人>` 在内置参考上读回几何和计算样式，输出参考摘要和待签原文。审核者独立审阅详情，使用独立 Ed25519 密钥签署 `signingBytesBase64` 解码所得原文。文件仅含 `version:1`、`referenceDigest`、`reviewer` 和规范 Base64 `signature`；公钥另由受信操作者提供。用 `testops ui-fidelity-lab compare normal desktop --approval <文件> --public-key <独立公钥.pem>` 对比。模式还可为 `fault` 或 `recovery`；`--format json|html|csv|xlsx` 可输出，XLSX 必须配 `--out <新文件>`。通过返回 0，差异、不可判定或验签拒绝返回 1，参数错误返回 2。

未适用截图采证授权时不加 `--pixels`。获准后，准备与比较都显式指定 `--pixels`；此基准与未开启像素的参考不通用。内存中比较固定组件、相同剪裁和渲染条件；仅输出差异像素数、摘要及矩形，不落盘图片、差异图或生产证据。工程通过不是正式 RunStore 或生产门禁，不自动更新参考。

`figma-draft <本地节点.json> --digest <独立 sha256:摘要> --file-key <标识> --node-id <节点> --revision <版本>` 解析本地 Figma 文件节点的有限结构。保留源摘要、父子节点、框、布局、样式数值和未解析变量字段；既不访问 Figma 也不自动建立页面元素映射。

V6 声明式操作只接受流经独立 B/D/E 审核、且处于内置能力表的原生控件、测试值、前置状态和必要断言。当前课程和会议室预约复用同一受信处理器。历史人员 V5 审批保留原协议，不能通过改写版本或换目标迁移许可。

`testops reviewed-batch host-preflight <私有托管配置> <独立给定摘要>` 只读核对。实际前台托管 SDK 仍需由可信适配者传入独立审核链重建的进程内对象；没有消费者注册入口。人工报告命令 `reviewed-batch reconciliation-report <定位文件> <批次公钥> <补登公钥>` 仅重验已经签署的补登，不触发执行。

### 三类视口、受信托管和联合报告

- 工程 UI 增加 `tablet`（768×1024），和 `desktop`（1440×900）、`mobile`（390×844）均记录实际 CSS 尺寸。像素只在适用授权下使用 `--pixels`；报告仅保留差异数、裁剪内边界和摘要，不留图片或差异图。新的映射及上下文须重新核准。
- `ui-fidelity-lab static-draft <无脚本清单.json> <视口> --digest <独立 sha256:摘要>` 把有限组件清单编译为惰性文档，再在独立禁 IP 浏览器读取真实布局。它不是任意 HTML/CSS/JS 工程加载器，不接受外部图片、字体或脚本。结果只是未映射草案。
- `ui-fidelity-lab figma-draft … --context <本地渲染上下文.json>` 可把有限可比较设计属性转成同一参考契约的草案。未解析变量、未知坐标关系、图像和无可比规则节点不强行转成精确 CSS。
- `ai-testops/reviewed-host` 提供可信宿主前台 SDK、私有消费者、配置快照选取和只读交接，不能从普通 JSON 恢复已消耗或未批准的运行。需要独立批准链重建的活对象。 `reviewed-batch handoff-report <定位文件> <批次公钥> [补登公钥]` 只读呈现已有原报告和可信补登记；无需、也不允许重放。

`joint-report prepare <业务批次快照> <UI工程报告> --native-digest <摘要> --ui-digest <摘要> --reviewer <独立审核人>` 生成严格固定两个输入的待签原文。 `render` 使用相同输入，加 `--public-key <独立公钥> --signature <Base64>` 和输出格式，验证后只读生成 JSON、HTML、CSV 或 XLSX。公开显示既有业务门禁、独立 UI 工程差异与候选缺陷；不证明同一目标、同一 Run，不产生联合正式门禁或执行授权。
