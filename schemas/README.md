# AI TestOps 资产 Schema
本目录是测试资产格式的唯一事实来源（JSON Schema Draft 2020-12），随安装包分发。第三方程序可以直接读取这些文件，不需要运行 AI TestOps，也不需要网络。决策依据见 `docs/adr/0007-asset-schema-and-runtime-dependencies.md` 与 `docs/adr/0008-asset-identity-versioning-and-references.md`。
## 文件与种类
| 文件 | `$id` | 文档 `kind` | 性质 |
|---|---|---|---|
| `requirement.schema.json` | `urn:ai-testops:schema:requirement:1` | `Requirement` | 规范类 |
| `acceptance-criterion.schema.json` | `urn:ai-testops:schema:acceptance-criterion:1` | `AcceptanceCriterion` | 规范类 |
| `test-case.schema.json` | `urn:ai-testops:schema:test-case:1` | `TestCase` | 规范类 |
| `quality-gate-policy.schema.json` | `urn:ai-testops:schema:quality-gate-policy:1` | `QualityGatePolicy` | 规范类 |
| `test-run.schema.json` | `urn:ai-testops:schema:test-run:1` | `TestRun` | 执行记录（事实） |
| `execution-record.schema.json` | `urn:ai-testops:schema:execution-record:1` | `ExecutionRecord` | 执行记录（事实） |
| `evidence.schema.json` | `urn:ai-testops:schema:evidence:1` | `Evidence` | 事实 |
| `defect.schema.json` | `urn:ai-testops:schema:defect:1` | `Defect` | 有生命周期 |
| `common.schema.json` | `urn:ai-testops:schema:common:1` | - | 公共定义，只被引用 |
`$id` 是 URN，不是下载地址。在其他工具中使用时，先把这些文件全部加载，再按 `$id` 解析 `$ref`。从安装包中引用：`ai-testops/schemas/test-case.schema.json`。
## 公共字段
每个文件只放一个文档，必须有 `schemaVersion`（当前为 `1`）、`kind`、`id`，不允许 Schema 之外的字段。时间一律是带时区的 RFC 3339，例如 `2026-12-09T10:00:00+08:00`。
## ID
- 只含小写字母、数字和连字符，以种类前缀开头，最长 64 个字符。
- 规范类资产由使用者命名，例如 `req-login`、`ac-login-001`、`tc-login-001`、`gate-release`，创建后不再修改。
- `run-`、`exe-`、`ev-`、`def-` 后接 26 位小写 ULID，由程序生成，例如 `run-01jf3k8z9q4w7m2n5p6r8t0v1x`。
## 版本、摘要与引用
- `version`：规范类资产与缺陷的内容修订号，从 1 开始。除 `review` 外的任何内容变化都要加一；只改审核状态不加版本。
- 内容摘要：去掉 `review` 后的规范化 JSON（键排序、无空白）的 SHA-256，写作 `sha256:<64 位十六进制>`。
- 引用：`{ id, version?, digest? }`。规范类资产之间可以只写 `id`（指向最新版本）。测试运行和执行记录引用规范类资产时必须写全 `id`、`version`、`digest`。
- 历史版本：固定引用的版本必须能在资产集合中找到。推荐把运行时使用的版本保存在 `runs/<run-id>/snapshot/<id>@<version>.yaml`，或把旧版本归档在 `history/` 中。同一 `id + version` 的多份副本内容必须完全相同。
## 来源与审核
- 规范类资产有 `origin`（`manual`、`ai-generated`、`imported`，创建者与时间）和 `review.status`（`draft`、`in-review`、`approved`、`rejected`、`deprecated`）。
- `approved` 必须有 `review.approval`，批准人 `by.type` 只能是 `human`；`scope: batch` 时必须写 `batchId`，用于一次批准一批资产。AI 创建的资产不能由同一参与者批准。
- 批准记录是文件中的声明，校验器无法证明它确实出自该人，不等同于身份认证。
- 测试运行、执行记录、证据没有审核状态，只记录写入者和时间。
- 缺陷的 `analysis` 只有人类参与者可以标为 `confirmed: true`。
## 运行、执行与状态
- `TestRun`：一次运行，含目的（`formal` / `exploratory`）、生命周期（`running` / `completed` / `aborted`）、环境、配置矩阵、计划范围和基线版本。正式运行必须固定门禁策略版本。
- `ExecutionRecord`：一个用例在一个配置下的一次执行，含按 1 开始连续编号的尝试，尝试内有步骤和断言。
- 7 种状态：Passed、Failed、Error、Blocked、Skipped、Not Run、Flaky。只有 Passed 计为通过。
  | 状态 | 用于尝试 | 用于执行 | 要求 |
  |---|---|---|---|
  | Passed | 是 | 是 | 至少一条断言且全部通过 |
  | Failed | 是 | 是 | 至少一条断言未通过 |
  | Error | 是 | 是 | 尝试必须有 `error`，执行必须有 `reason` |
  | Blocked | 是 | 是 | 必须有 `reason` |
  | Skipped | 是 | 是 | 必须有 `reason` |
  | Not Run | 否 | 是 | 没有尝试，必须有 `reason` |
  | Flaky | 否 | 是 | 最后一次尝试 Passed，之前有 Failed 或 Error |
- 执行的最终状态必须与尝试序列推导的结果一致。统计以"用例 x 配置"为单位；运行计划中没有执行记录的项按 Not Run 统计。
## 证据
`Evidence` 只描述证据文件的元数据。文件位置相对运行目录，必须以 `artifacts/` 开头，不能是绝对路径，不能含 `..`、反斜杠或以 `.` 开头的路径段。`nature` 区分原始采集（`raw`）、程序加工（`derived`）和 AI 生成（`ai-generated`）。密级为 `public` 的证据不能是未脱敏或待脱敏状态。
## 推荐目录
```
testops/
  requirements/            req-*.yaml
  acceptance-criteria/     ac-*.yaml
  test-cases/              tc-*.yaml
  quality-gates/           gate-*.yaml
  defects/                 def-*.yaml
  history/                 <id>@<version>.yaml
  runs/<run-id>/
    <run-id>.json
    executions/exe-*.json
    evidence/ev-*.json
    snapshot/<id>@<version>.yaml
    artifacts/             证据文件本身，校验时不扫描
```
种类由文件内的 `kind` 决定，目录可以自定义。文件名建议为 `<id>` 或 `<id>@<version>` 加 `.yaml`、`.yml` 或 `.json`。
