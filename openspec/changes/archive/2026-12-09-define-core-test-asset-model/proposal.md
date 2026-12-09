# Proposal
## Why
后续的执行、证据、门禁、AI 用例生成和缺陷管理都要读写需求、用例、执行记录等测试资产，但项目目前还没有任何数据契约：没有 Schema、没有稳定 ID 规则、没有版本与引用语义，也没有校验手段。先把这层数据底座定下来，后续 Change 才能在同一套契约上并行推进，而不是各自发明格式再返工。
## What Changes
- 新增 7 类核心资产的公开 JSON Schema（Draft 2020-12）：需求、验收标准、测试用例、质量门禁策略、执行记录、证据、缺陷。执行记录拆成"测试运行清单"和"用例执行记录"两种文档，以区分一次运行与一条用例在某个配置下的执行，并在执行记录内部表达尝试（重试）、步骤和断言。
- Schema 文件随包发布，作为唯一事实来源；TypeScript 类型由 Schema 自动生成，并有一致性检查防止两者漂移。
- 定义资产 ID 规则：规范类资产使用人可读、带类型前缀、创建后不可变的 ID；运行、执行、证据、缺陷使用带类型前缀的 ULID，兼顾唯一、并行安全和按时间排序。
- 定义版本语义：`schemaVersion` 表示格式版本，`version` 表示资产内容的整数修订号；引用采用结构化的 `{ id, version, digest }`，运行清单固定当时生效的需求、验收标准、用例和门禁策略版本及内容摘要，后续修改不改变历史记录的含义。
- 定义资产来源与审核：规范类资产有草稿、审核、批准等状态，批准人必须是人；执行记录和证据只记录客观事实和完整性信息，不走人工批准；缺陷有自己的处理生命周期；AI 的分析结论与事实分开标注。
- 定义 7 种测试状态在尝试、执行、运行各层的适用范围、推导规则和统计口径，包括重试后通过判为 Flaky、Blocked 与 Error 的区别、Skipped 与 Not Run 必须写明原因。
- 新增核心校验能力：安全解析 YAML/JSON（拒绝别名、合并键、自定义标签、重复键、危险属性，限制大小、深度和扫描数量，不跟随符号链接，不访问网络），Schema 校验（严格模式、format 真实生效、不做类型转换、不填默认值），以及资产集合的引用完整性检查（重复 ID、重复或冲突的版本定义、悬空引用、版本不存在、类型不匹配、非法关系、循环引用、跨项目引用）。
- 新增命令 `testops validate <path> [--json]`：作为核心校验能力的薄封装，只读，区分单文件校验与目录（资产集合）校验，输出人类可读或 JSON 结果，退出码 `0` 通过、`1` 校验不通过、`2` 用法错误。本 Change 不实现 `init`、`install`、`doctor` 等其他命令。
- 首次引入运行时依赖 `ajv`、`ajv-formats`、`yaml`（均精确锁定版本），并更新安装验证：Git 安装和 tarball 安装会自动安装运行时依赖，但仍不编译、不安装开发依赖；验证改为在预置了运行时依赖的隔离缓存中离线安装。
- 新增开发依赖 `json-schema-to-typescript`，只用于从 Schema 生成类型，不随产品分发。
## Capabilities
### New Capabilities
- `test-asset-model`: 7 类核心资产的数据契约，包括公开 Schema 的标识与版本、资产 ID 规则、内容版本与结构化引用、来源与审核语义、运行/执行/尝试/步骤的结构、测试状态语义和推荐的文件组织方式。
- `asset-validation`: 资产文件的安全解析、Schema 校验、单文件与资产集合校验、引用完整性检查，以及 `testops validate` 命令的输出与退出码契约。
### Modified Capabilities
- `engineering-baseline`: "预构建产物可直接安装"改为允许并验证运行时依赖的自动安装（不编译、不装开发依赖不变）；"安装清单不触发安装时构建"增加运行时依赖必须使用精确版本号的规则。
## Impact
- 新增 `schemas/`（随包发布）、`src/core/assets/`、`src/adapters/fs-asset-source/`、`src/interfaces/cli/` 下的 validate 命令、类型生成脚本，以及对应测试和测试夹具。
- 修改 `package.json`（运行时依赖、`files`、`exports` 暴露 Schema）、`package-lock.json`、`scripts/verify-install.mjs` 与安装验证辅助脚本、`scripts/lib/package-check.mjs`、`README.md`、`CHANGELOG.md`、`docs/roadmap.md`、`src/adapters/README.md`。新增 ADR-0007（运行时依赖与 Schema 契约）。
- 公开契约变化：新增 CLI 子命令 `validate` 及其 `--json` 输出结构；新增随包发布的 Schema 文件。不改变已有命令和退出码的含义。
- 不涉及数据库、外部服务、真实业务数据或凭证；验证过程中需要从公网 npm registry 下载运行时依赖来预置隔离缓存，这是唯一的网络访问，只读取公开包。
- 新增运行时依赖及许可证：`ajv` 8.20.0（MIT）、`ajv-formats` 3.0.1（MIT）、`yaml` 2.9.1（ISC，从开发依赖移到运行时依赖）；传递依赖 `fast-deep-equal`（MIT）、`fast-uri`（BSD-3-Clause）、`json-schema-traverse`（MIT）、`require-from-string`（MIT）。
- 对三项原则的影响：
  - 独立运行：无影响，校验不需要 AI 模型、网络或外部服务。
  - 零侵入：`validate` 只读取用户显式指定的路径，不写入、不格式化、不修复任何文件。
  - 安装体验：Git 安装从"完全不需要 registry"变为"需要 registry 或镜像来获取 7 个运行时依赖包"，仍然不编译、不安装开发依赖。企业内网和离线安装仍未声明支持，在 `add-enterprise-and-offline-distribution` 中处理。
