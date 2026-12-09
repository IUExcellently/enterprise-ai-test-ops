# project-governance Specification

## Purpose
为 AI TestOps 提供长期有效、可被自动检查的项目级规范、架构决策记录和产品路线图，使任何人或 AI 工具在新会话中都能依据同一套约束继续推进项目。

## Requirements

### Requirement: 项目级规范覆盖必需主题

仓库 SHALL 提供项目级规范文档，且规范 MUST 覆盖以下主题：项目愿景、产品范围、架构原则、开发规范、测试规范、安全规范、证据规范、数据规范、API 规范、Skill 开发规范、Agent 协作规范、安装与分发规范、版本管理规范、扩展开发规范、文档规范、质量门禁、禁止事项。每个主题 MUST 能通过固定的标识被定位到具体文档章节。

#### Scenario: 全部主题齐备

- **WHEN** 维护者运行规范完整性检查，且所有必需主题都能定位到非空章节
- **THEN** 检查以退出码 0 结束，并输出已检查的主题数量

#### Scenario: 缺少某个主题

- **WHEN** 维护者运行规范完整性检查，且"证据规范"主题对应的章节不存在或为空
- **THEN** 检查以非零退出码结束，并在输出中指明缺失的主题标识和预期所在文件

### Requirement: 架构决策记录格式统一

每条架构决策记录（ADR）SHALL 具备唯一编号、标题、状态、日期、背景、决策、备选方案、取舍与后果。状态 MUST 取自 `Proposed`、`Accepted`、`Superseded`、`Deprecated` 之一。状态为 `Superseded` 的 ADR MUST 指明替代它的 ADR 编号，且该编号对应的 ADR MUST 存在。

#### Scenario: ADR 字段完整

- **WHEN** 规范完整性检查扫描到一条包含全部必需章节且状态合法的 ADR
- **THEN** 该 ADR 被判定为合格

#### Scenario: 被替代的 ADR 缺少后继

- **WHEN** 某条 ADR 状态为 `Superseded`，但未指明替代编号或指明的编号不存在
- **THEN** 检查以非零退出码结束，并指明该 ADR 的编号和问题

#### Scenario: ADR 编号重复

- **WHEN** 两条 ADR 使用了相同编号
- **THEN** 检查以非零退出码结束，并列出冲突的文件

### Requirement: 首批架构决策被记录

仓库 SHALL 在本能力交付时包含状态为 `Accepted` 的 ADR，至少覆盖以下决策：运行时与语言、代码包结构与分层、分发方式、测试资产与证据的存储方式、Web 执行引擎选型、第三方依赖许可证策略。每条 ADR MUST 记录至少一个被放弃的备选方案及放弃理由。

#### Scenario: 首批决策可查

- **WHEN** 维护者查找"分发方式"的决策
- **THEN** 能找到一条状态为 `Accepted` 的 ADR，其中写明所选方案、至少一个备选方案和取舍理由

### Requirement: 产品路线图与 OpenSpec 状态一致

仓库 SHALL 提供产品路线图，列出计划中的 Change、它们之间的依赖关系，以及每个版本可实际验证的完成定义。路线图中每个 Change MUST 标注状态 `planned`、`in-progress` 或 `archived` 之一。标注为 `archived` 的 Change MUST 在 OpenSpec 归档目录中存在；标注为 `in-progress` 的 Change MUST 在 OpenSpec 活动变更中存在。路线图 MUST NOT 将未经验证的能力描述为已可用。

#### Scenario: 路线图状态与实际一致

- **WHEN** 路线图把某个 Change 标为 `in-progress`，且该 Change 存在于 OpenSpec 活动变更列表中
- **THEN** 规范完整性检查对该条目判定为一致

#### Scenario: 路线图声称已归档但实际未归档

- **WHEN** 路线图把某个 Change 标为 `archived`，但 OpenSpec 归档目录中不存在该 Change
- **THEN** 检查以非零退出码结束，并指明该 Change 名称和实际状态

### Requirement: OpenSpec 项目上下文指向项目规范

`openspec/config.yaml` SHALL 包含 `context` 字段，用于向生成 OpenSpec 产出物的 AI 提供精简的项目背景，并指向完整规范文档的位置。`context` 的 UTF-8 字节长度 MUST NOT 超过 51,200 字节。`config.yaml` SHALL 为 proposal、specs、design、tasks 产出物提供项目特定规则。

#### Scenario: 上下文长度超限

- **WHEN** `context` 字段的 UTF-8 字节长度超过 51,200
- **THEN** 规范完整性检查以非零退出码结束，并输出实际字节数和上限

#### Scenario: 上下文引用的规范文件不存在

- **WHEN** `context` 中引用的某个规范文件路径在仓库中不存在
- **THEN** 检查以非零退出码结束，并列出失效的路径

### Requirement: 面向 AI 开发工具的统一入口

仓库根目录 SHALL 提供一个面向 AI 开发工具的说明文件，内容 MUST 包含：语言约定、禁止事项摘要、统一验证命令、OpenSpec 工作流入口和完整规范文档的位置。该文件 MUST NOT 复制完整规范正文，只做摘要和链接，以避免两处内容不一致。

#### Scenario: AI 工具获取约束

- **WHEN** 一个 AI 开发工具在本仓库根目录启动并读取该说明文件
- **THEN** 它能从文件中得到统一验证命令和规范文档路径，且文件中引用的每个路径都存在

### Requirement: 规范完整性检查可独立运行

规范完整性检查 SHALL 能以单条命令独立运行，不依赖网络和任何 AI 模型。检查 SHALL 汇总报告所有发现的问题，而不是在第一个问题处停止。检查 SHALL 被纳入统一验证命令。

#### Scenario: 多处问题一次报告

- **WHEN** 仓库同时存在一个缺失主题和一条格式错误的 ADR
- **THEN** 一次检查的输出中同时列出这两个问题，退出码非零

#### Scenario: 离线运行

- **WHEN** 在断网环境中运行规范完整性检查
- **THEN** 检查正常完成，结果与联网时一致
