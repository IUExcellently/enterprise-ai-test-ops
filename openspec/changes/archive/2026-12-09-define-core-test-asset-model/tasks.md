# Tasks
## 1. 依赖与路线图
- [x] 1.1 按 design D14 把 `ajv` 8.20.0、`ajv-formats` 3.0.1、`yaml` 2.9.1 以精确版本加入 `dependencies`（`yaml` 从 `devDependencies` 移出），把 `json-schema-to-typescript` 16.0.0 加入 `devDependencies`；验证 `npm ls --omit=dev --all` 只列出 7 个运行时包，`npm run check:licenses` 通过，`npm audit --omit=dev` 无已知漏洞
- [x] 1.2 把 `docs/roadmap.md` 中本 Change 的状态改为 `in-progress`，验证 `npm run check:governance` 通过
## 2. 公开 Schema 与生成
- [x] 2.1 按 design D2 至 D8 编写 `schemas/` 下的 `common` 与 8 种文档 Schema（Draft 2020-12、URN `$id`、`additionalProperties: false`、条件必填），验证每个文件可被 Ajv 严格模式编译
- [x] 2.2 实现 `scripts/lib/asset-codegen.mjs` 与 `npm run gen:assets`，生成 `src/core/assets/generated/types.ts` 和 `schemas.ts`；编写测试：重新生成结果与入库文件逐字节一致、内嵌 Schema 与 `schemas/` 文件内容一致、所有 `$ref` 都指向随包 Schema；验证测试通过
- [x] 2.3 在 `src/core/assets/__fixtures__/` 下编写一套合法资产样例（覆盖 8 种文档、快照副本、重试后 Flaky 的执行），验证每个样例都通过 Schema 校验
## 3. 核心层：解析、Schema 校验、ID 与摘要
- [x] 3.1 实现安全解析（design D10），编写负向测试覆盖 asset-validation spec "资产文件的安全解析"的全部场景以及嵌套上限场景，验证测试通过且原型未被污染
- [x] 3.2 实现 Schema 校验封装（design D2 的 Ajv 配置），编写测试覆盖"严格的 Schema 校验"全部场景，以及 test-asset-model 中未知种类、不支持的格式版本、未定义字段、ID 不合法、引用缺少版本、批准缺少记录、AI 批准、缺陷字段、证据路径与组合、正式运行缺门禁、未知门禁规则等结构性场景；验证测试通过
- [x] 3.3 实现 ID 校验与 ULID 生成（时钟与随机源可注入）、内容摘要（design D4、D5），编写测试覆盖生成式 ID 场景、只改审核状态摘要不变、YAML 与 JSON 摘要相同；验证测试通过
## 4. 核心层：文档内规则与集合规则
- [x] 4.1 实现文档内规则：执行状态推导与一致性、尝试编号连续、断言与状态的对应、步骤 ID 唯一、门禁规则 ID 唯一、AI 创建者不得自我批准、时间先后；编写测试覆盖 test-asset-model "测试状态语义"全部场景与尝试编号、规则 ID 重复、批次批准场景；验证测试通过
- [x] 4.2 实现集合索引与引用规则（design D11 清单），编写测试覆盖 asset-validation "引用完整性检查""单文件校验与集合校验"全部场景，以及版本冲突、同版本副本、历史快照有无、摘要不一致、多浏览器独立执行、文件名不符、自定义目录场景；验证测试通过
- [x] 4.3 实现校验入口（单文件与集合两种模式、问题排序、汇总与引用统计），验证同一输入两次结果完全相同的测试通过
## 5. 文件系统适配器与 validate 命令
- [x] 5.1 实现 `src/adapters/fs-asset-source/`（目录遍历、跳过规则、不跟随符号链接、规模上限、只读），编写使用临时目录的测试覆盖"资源上限""文件系统与网络边界"全部场景；更新 `src/adapters/README.md`；验证测试通过且 `npm run check:boundaries` 通过
- [x] 5.2 实现 `src/interfaces/cli/validate.ts` 并接入 `runCli`，更新 `--help`；编写测试覆盖 "validate 命令"全部场景（含 JSON 只在标准输出、用法错误走标准错误、退出码 0/1/2）；验证测试通过
- [x] 5.3 运行 `npm run build:dist`，用 `node bin/testops.js validate` 对样例目录、非法目录、不存在路径真实执行，验证退出码与输出符合 spec
## 6. 安装与分发
- [x] 6.1 `package.json` 增加 `files` 中的 `schemas/` 和逐个列出的 `exports` 条目；`check:package` 增加"运行时依赖必须为精确版本"规则并补测试；验证 `npm run check:package` 通过且测试覆盖"运行时依赖使用版本范围"场景
- [x] 6.2 按 design D14 改造 `scripts/verify-install.mjs` 与 `scripts/lib/install-harness.mjs`：预置运行时依赖缓存、离线安装、依赖闭包断言、validate 与 Schema 冒烟；验证 `npm run verify:install` 全部场景通过，并把日志与 JSON 证据保存到本 Change 的 `evidence/`
## 7. 文档与 ADR
- [x] 7.1 新增 ADR-0007、ADR-0008（design D15），验证 `npm run check:governance` 通过
- [x] 7.2 新增 `schemas/README.md`（资产种类、ID、版本与引用、状态语义、推荐目录、批准记录不是身份认证的说明），更新 `README.md` 的 validate 用法；文档中的命令按原样执行一次，验证输出与文档一致
## 8. 集成验证与归档准备
- [x] 8.1 运行 `npm run verify`、`npm run verify:install`、`openspec-cn validate define-core-test-asset-model --strict`，全部通过
- [x] 8.2 逐条核对三个 spec 的每个 Scenario 都有对应测试或检查，结果写进 `verification.md`
- [x] 8.3 在本 Change 目录下编写 `verification.md`：运行环境、真实命令输出摘要、证据文件、未验证项（Windows、Linux、npm 11、企业内网、离线、远程 CI）
- [x] 8.4 更新 `CHANGELOG.md`（新增条目与运行时依赖说明）和 `docs/roadmap.md`（归档后状态改为 `archived`），验证 `npm run check:governance` 通过
