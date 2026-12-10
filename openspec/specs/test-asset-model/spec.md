# test-asset-model Specification

## Purpose
定义需求、验收标准、测试用例、质量门禁策略、执行记录、证据、缺陷 7 类核心测试资产的公开数据契约，包括标识、版本、引用、来源与审核、运行与执行结构和测试状态语义，供执行、证据、门禁、AI 生成和缺陷管理等能力共同遵守。

## Requirements

### Requirement: 公开 Schema 契约
产品 SHALL 为每种资产文档提供一个 JSON Schema（Draft 2020-12）文件，并随安装包一起分发，第三方程序 MUST 能在不运行本产品代码、不访问网络的情况下直接使用这些文件。每个 Schema MUST 有稳定的 `$id`，格式为 `urn:ai-testops:schema:<名称>:<schemaVersion>`。Schema 之间的 `$ref` MUST 只指向随包分发的 Schema，MUST NOT 指向任何网络地址。产品内部使用的数据类型和校验规则 MUST 全部来自这些 Schema 文件，不得另外维护一套独立的契约。
#### Scenario: 安装后读取 Schema
- **WHEN** 用户安装产品后，从安装目录读取全部 Schema 文件
- **THEN** 每种资产文档都有一个可解析的 Schema 文件，其 `$id` 符合上述格式，且所有 `$ref` 都能在这些文件内解析
#### Scenario: 契约与内部类型不一致
- **WHEN** 有人修改了 Schema 文件却没有重新生成内部类型
- **THEN** 项目的统一验证失败，并提示重新生成

### Requirement: 资产文档种类与公共字段
每个资产文件 SHALL 只包含一个资产文档。每个文档 MUST 包含 `schemaVersion`（正整数）、`kind` 和 `id`。`kind` MUST 是以下之一：`Requirement`、`AcceptanceCriterion`、`TestCase`、`QualityGatePolicy`、`TestRun`、`ExecutionRecord`、`Evidence`、`Defect`，其中 `TestRun` 与 `ExecutionRecord` 共同构成"执行记录"资产。文档 MUST NOT 包含 Schema 未定义的字段。读取到不支持的 `schemaVersion` 时 MUST 报告错误，MUST NOT 猜测格式或丢弃字段后继续。
#### Scenario: 未知种类
- **WHEN** 一个文档的 `kind` 为 `TestPlan`
- **THEN** 校验报告该文档种类不受支持，结果为不通过
#### Scenario: 不支持的格式版本
- **WHEN** 一个 `TestCase` 文档的 `schemaVersion` 为 `2`
- **THEN** 校验报告该格式版本不受支持，结果为不通过
#### Scenario: 未定义的字段
- **WHEN** 一个文档包含 Schema 中没有的字段
- **THEN** 校验报告该字段不被允许，结果为不通过

### Requirement: 资产 ID 规则
资产 ID SHALL 只由小写字母、数字和连字符组成，以该种类的前缀开头（`req-`、`ac-`、`tc-`、`gate-`、`run-`、`exe-`、`ev-`、`def-`），不含连续连字符，不以连字符结尾，长度 MUST NOT 超过 64 个字符。需求、验收标准、测试用例、质量门禁策略的 ID 由使用者命名，创建后 MUST NOT 因标题、文件名或目录变化而改变。测试运行、执行记录、证据和缺陷的 ID MUST 由前缀加 26 位小写 ULID 构成，同一进程连续生成的 ID MUST 按生成先后严格递增排序。ID 在一个资产集合内 MUST 唯一。
#### Scenario: 大写字母
- **WHEN** 一个需求的 ID 为 `req-Login`
- **THEN** 校验报告 ID 不合法
#### Scenario: 前缀与种类不符
- **WHEN** 一个 `TestCase` 文档的 ID 为 `req-login`
- **THEN** 校验报告 ID 不合法
#### Scenario: 生成式 ID
- **WHEN** 程序为执行记录连续生成 1000 个 ID
- **THEN** 每个 ID 都以 `exe-` 开头、后接 26 位小写 Crockford Base32 字符，互不相同，且按字符串排序的结果与生成顺序一致

### Requirement: 内容版本与内容摘要
需求、验收标准、测试用例、质量门禁策略和缺陷 SHALL 带有从 1 开始的整数 `version`。除审核信息外的任何内容变化 MUST 使用新的 `version`；只变更审核信息时 MUST NOT 要求新的版本。每个带版本的文档 SHALL 有确定的内容摘要：对去掉审核信息后的文档做规范化 JSON 序列化后取 SHA-256，写作 `sha256:<64 位小写十六进制>`。同一内容用 YAML 或 JSON 书写时摘要 MUST 相同。
#### Scenario: 只改审核状态
- **WHEN** 一个测试用例从 `draft` 改为 `approved`，其余内容不变
- **THEN** 它的内容摘要不变
#### Scenario: YAML 与 JSON 等价
- **WHEN** 同一测试用例分别以 YAML 和 JSON 书写
- **THEN** 两者的内容摘要相同
#### Scenario: 改了内容没有加版本
- **WHEN** 集合中有两个 `tc-login-001` 第 2 版的文档，内容不同
- **THEN** 校验报告版本冲突，结果为不通过
#### Scenario: 同一版本的副本
- **WHEN** 集合中有两个 `tc-login-001` 第 2 版的文档，内容摘要相同（例如一份是运行快照）
- **THEN** 校验不报告错误

### Requirement: 结构化引用
资产之间的引用 SHALL 采用结构化对象，只含 `id`、可选的 `version` 和可选的 `digest`，由下游资产指向上游资产，MUST NOT 要求在上游资产中反向登记。规范类资产之间的引用可以只写 `id`，表示引用当前最新版本。测试运行和执行记录对需求、验收标准、测试用例、质量门禁策略的引用 MUST 同时写明 `id`、`version` 和 `digest`（固定引用）。
#### Scenario: 执行记录缺少用例版本
- **WHEN** 一条执行记录引用测试用例时只写了 `id`
- **THEN** 校验报告该引用缺少 `version` 和 `digest`，结果为不通过
#### Scenario: 验收标准只引用需求 ID
- **WHEN** 一个验收标准以 `{ id: req-login }` 引用需求
- **THEN** 校验把该引用解析为 `req-login` 的最新版本

### Requirement: 历史版本可解析
测试运行和执行记录中的每个固定引用 SHALL 能在资产集合中找到对应 `id` 与 `version` 的文档内容，且其内容摘要 MUST 与引用中的 `digest` 一致。后续的执行能力 MUST 在运行开始时把固定引用的资产原样保存为运行快照，使用例或需求升级后历史运行仍可解析。找不到对应版本的内容时 MUST 报告错误，MUST NOT 视为通过。
#### Scenario: 用例升级后有快照
- **WHEN** `tc-login-001` 已升级到第 3 版，历史运行固定引用第 2 版，且运行快照中保存了第 2 版
- **THEN** 该固定引用解析成功，历史运行的含义不变
#### Scenario: 用例升级后没有快照
- **WHEN** `tc-login-001` 已升级到第 3 版，历史运行固定引用第 2 版，集合中找不到第 2 版
- **THEN** 校验报告引用的版本不存在，结果为不通过
#### Scenario: 历史内容被改动
- **WHEN** 固定引用指向的版本存在，但其内容摘要与引用中的 `digest` 不同
- **THEN** 校验报告摘要不一致，结果为不通过

### Requirement: 规范类资产的来源与审核
需求、验收标准、测试用例和质量门禁策略 SHALL 记录来源（人工编写、AI 生成或导入，创建者和创建时间）和审核状态（`draft`、`in-review`、`approved`、`rejected`、`deprecated`）。状态为 `approved` 时 MUST 有批准记录，批准人 MUST 是人类参与者，MUST 记录批准时间和批准范围（单个或批次）；由 AI 创建的资产 MUST NOT 被同一 AI 参与者批准。AI 生成的草稿可以用于探索性运行，但 MUST NOT 作为正式运行的通过依据。批准记录是文件中的声明，产品文档 MUST 说明它不等同于身份认证。
#### Scenario: 批准状态缺少批准记录
- **WHEN** 一个测试用例的审核状态为 `approved` 但没有批准记录
- **THEN** 校验报告缺少批准记录，结果为不通过
#### Scenario: AI 批准
- **WHEN** 一个验收标准的批准人类型为 `ai`
- **THEN** 校验报告批准人必须是人类，结果为不通过
#### Scenario: 批次批准
- **WHEN** 一批 AI 生成的测试用例由同一个人类参与者以同一批次号批准
- **THEN** 每个用例的批准记录都合法

### Requirement: 事实记录不走人工批准
测试运行、执行记录和证据 SHALL 只记录写入者、时间和客观执行事实，MUST NOT 带有审核状态。失败、出错、阻塞、未执行的执行记录及其证据 MUST 参与统计，不得因为没有经过人工审核而被排除。
#### Scenario: 执行记录带审核字段
- **WHEN** 一条执行记录包含审核状态字段
- **THEN** 校验报告该字段不被允许

### Requirement: 缺陷生命周期
缺陷 SHALL 有状态 `open`、`confirmed`、`in-progress`、`fixed`、`verified`、`closed`、`rejected`、`duplicate` 之一，并记录严重程度、报告者、复现步骤、预期、实际，以及可选的关联执行记录、证据、测试用例和需求。状态为 `duplicate` 时 MUST 指明重复的缺陷；状态为 `verified` 时 MUST 指明复测所用的执行记录。缺陷的分析条目 MUST 标明分析者，只有人类参与者 MAY 把分析标为已确认，AI 的根因推测 MUST 保持未确认。
#### Scenario: 重复缺陷未指明对象
- **WHEN** 一个缺陷的状态为 `duplicate` 但没有指明重复的缺陷
- **THEN** 校验报告缺少字段，结果为不通过
#### Scenario: AI 确认根因
- **WHEN** 一个缺陷的分析条目由 `ai` 参与者给出且标为已确认
- **THEN** 校验报告只有人类可以确认分析，结果为不通过

### Requirement: 运行、执行、尝试与步骤
一次测试运行 SHALL 由一个运行清单描述，包含运行目的（正式或探索）、生命周期状态（`running`、`completed`、`aborted`）、环境、配置矩阵（浏览器、操作系统、设备、视口）、计划范围（用例固定引用及适用的配置）和触发方式。每条执行记录 SHALL 对应一个运行中的一个用例在一个配置下的执行，包含按 1 开始连续编号的尝试；每次尝试包含步骤，步骤包含断言（描述、预期、实际、是否通过）。后续尝试 MUST NOT 覆盖之前的尝试。正式运行 MUST 固定当时生效的质量门禁策略版本，并 MAY 固定需求和验收标准版本。运行清单 MAY 记录执行信息：执行引擎名称与版本、被执行脚本文件的相对路径与 SHA-256、重试次数；该字段为可选，不改变格式版本，没有该字段的已有运行清单仍然合法。
#### Scenario: 多浏览器独立执行
- **WHEN** 同一用例在一次运行中分别以 Chromium 和 WebKit 配置执行
- **THEN** 产生两条可分别识别和统计的执行记录
#### Scenario: 尝试编号不连续
- **WHEN** 一条执行记录的尝试编号为 1、3
- **THEN** 校验报告尝试编号必须从 1 连续递增，结果为不通过
#### Scenario: 正式运行未固定门禁策略
- **WHEN** 一个运行的目的为正式，但没有固定质量门禁策略
- **THEN** 校验报告缺少字段，结果为不通过
#### Scenario: 记录执行信息
- **WHEN** 一个运行清单记录了执行引擎 `playwright` 1.65.2、两个脚本文件的摘要和重试次数 1
- **THEN** 校验通过；去掉该字段的同一运行清单同样通过

### Requirement: 测试状态语义
产品 SHALL 使用 7 种测试状态：Passed、Failed、Error、Blocked、Skipped、Not Run、Flaky，只有 Passed 计为通过。尝试 MUST 只使用 Passed、Failed、Error、Blocked、Skipped；执行记录的最终状态可使用全部 7 种，且 MUST 与以下推导结果一致：没有尝试时只能是 Not Run、Blocked 或 Skipped；最后一次尝试为 Passed 且之前至少有一次 Failed 或 Error 时为 Flaky；其余情况等于最后一次尝试的状态。Passed 的尝试 MUST 至少有一条断言且全部通过；Failed 的尝试 MUST 至少有一条未通过的断言；Error 的尝试 MUST 有错误描述；Blocked、Skipped 的尝试以及 Blocked、Skipped、Not Run、Error 的执行 MUST 写明原因。统计 SHALL 以"用例 x 配置"的执行为单位；Flaky、Not Run、Blocked、Skipped、Error MUST 各自单独计数，MUST NOT 计入通过；运行计划中没有执行记录的项 MUST 按 Not Run 统计。
#### Scenario: 重试后通过
- **WHEN** 一条执行记录的第 1 次尝试为 Failed、第 2 次尝试为 Passed，最终状态写为 Flaky
- **THEN** 校验通过，第 1 次尝试的步骤与断言仍保留在记录中
#### Scenario: 重试后通过却写成 Passed
- **WHEN** 同样的尝试序列，最终状态写为 Passed
- **THEN** 校验报告最终状态与推导结果 Flaky 不一致，结果为不通过
#### Scenario: 跳过没有原因
- **WHEN** 一条执行记录的最终状态为 Skipped 但没有写原因
- **THEN** 校验报告缺少原因，结果为不通过
#### Scenario: 没有断言的通过
- **WHEN** 一次尝试的状态为 Passed，但没有任何断言
- **THEN** 校验报告通过的尝试必须有断言，结果为不通过
#### Scenario: 没有尝试却写成失败
- **WHEN** 一条执行记录没有任何尝试，最终状态写为 Failed
- **THEN** 校验报告状态不一致，结果为不通过

### Requirement: 证据元数据
证据 SHALL 以元数据文档描述，包含所属运行，以及可选、逐级收窄的执行记录、尝试编号、步骤和断言；还包含证据类型、性质（原始采集、程序加工、AI 生成）、创建时间、写入者、相对运行目录的文件位置、媒体类型、字节大小、SHA-256 摘要、脱敏状态和密级。文件位置 MUST 以 `artifacts/` 开头，MUST NOT 是绝对路径，MUST NOT 包含 `..`、反斜杠或以 `.` 开头的路径段。密级为公开的证据 MUST NOT 处于未脱敏或待脱敏状态。证据文件的写入、摘要计算和脱敏不属于本能力。
#### Scenario: 路径穿越
- **WHEN** 一条证据的文件位置为 `artifacts/../../etc/passwd`
- **THEN** 校验报告文件位置不合法，结果为不通过
#### Scenario: 绝对路径
- **WHEN** 一条证据的文件位置为 `/tmp/a.png`
- **THEN** 校验报告文件位置不合法，结果为不通过
#### Scenario: 指定步骤却未指定尝试
- **WHEN** 一条证据写了步骤但没有写尝试编号
- **THEN** 校验报告缺少字段，结果为不通过
#### Scenario: 公开的未脱敏证据
- **WHEN** 一条证据的密级为公开、脱敏状态为未脱敏
- **THEN** 校验报告该组合不允许，结果为不通过

### Requirement: 质量门禁策略结构
质量门禁策略 SHALL 由一组规则组成，每条规则有策略内唯一的 ID、规则类型和阻断级别（阻断或警告）。规则类型 MUST 是已定义的类型之一：关键用例必须通过、需求覆盖、状态数量上限、无未关闭缺陷、必需证据。未知的规则类型或参数 MUST 使校验失败。规则的求值不属于本能力。
#### Scenario: 未知规则类型
- **WHEN** 一个门禁策略包含类型为 `pass-rate` 的规则
- **THEN** 校验报告规则类型不受支持，结果为不通过
#### Scenario: 规则 ID 重复
- **WHEN** 一个门禁策略中有两条规则的 ID 相同
- **THEN** 校验报告规则 ID 重复，结果为不通过

### Requirement: 推荐的文件组织
产品 SHALL 文档化一种推荐的资产目录结构：每个资产一个文件，文件名为 `<id>` 或 `<id>@<version>` 加 `.yaml`、`.yml` 或 `.json` 扩展名，运行相关文件放在按运行 ID 划分的目录中，证据文件本身放在运行目录下的 `artifacts/` 中。资产种类 MUST 由文档中的 `kind` 决定，MUST NOT 由所在目录决定。文件名不符合约定时 MUST 报告警告，但不影响通过。
#### Scenario: 自定义目录
- **WHEN** 用户把测试用例放在自定义目录 `my-cases/` 中
- **THEN** 校验按文档中的 `kind` 识别它们
#### Scenario: 文件名与 ID 不符
- **WHEN** ID 为 `tc-login-001` 的用例保存在 `login.yaml` 中
- **THEN** 校验报告文件名不符合约定的警告，结果仍可通过
