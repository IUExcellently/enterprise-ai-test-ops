# ADR-0007: 资产契约采用 JSON Schema 2020-12，运行时使用 Ajv 与 yaml
- 状态：Accepted
- 日期：2026-12-09
## 背景
测试资产（需求、验收标准、用例、执行记录、证据、缺陷、门禁策略）需要一份公开、稳定、可被第三方工具直接使用的数据契约，并且在读写时严格校验（05 号规范）。项目此前没有任何运行时依赖，Git 安装完全不需要访问 npm registry。自研 YAML 解析器和 JSON Schema 校验器既费时又容易留下安全缺口。
## 决策
- `schemas/*.schema.json`（JSON Schema Draft 2020-12）是资产格式的唯一事实来源，随包发布并在 `exports` 中逐个列出。`$id` 使用 `urn:ai-testops:schema:<名称>:<schemaVersion>`，不使用可下载地址。
- TypeScript 类型和核心层使用的内嵌 Schema 模块由 `npm run gen:assets` 从 Schema 生成并入库，单元测试检查生成结果与入库内容逐字节一致。
- 运行时依赖：`ajv` 8.20.0（MIT）、`ajv-formats` 3.0.1（MIT）、`yaml` 2.9.1（ISC），在 `dependencies` 中精确锁定；传递依赖为 `fast-deep-equal`、`fast-uri`（BSD-3-Clause）、`json-schema-traverse`、`require-from-string`，共 7 个包。
- Ajv 以严格模式运行（关闭 `strictRequired`），报告全部错误，不做类型转换、不删字段、不填默认值，不配置远程 Schema 加载；只注册 `date-time`（要求时区）与 `uri` 两种 format。
- Git 安装与 tarball 安装由 npm 自动安装上述运行时依赖，仍不编译、不安装开发依赖。安装验证在只预置了运行时依赖闭包的隔离缓存上以 `--offline` 安装。
## 备选方案
- 用 zod 定义模型再导出 JSON Schema：TS 体验更好，但契约会落在代码里，第三方需要先运行本项目代码才能拿到 Schema，条件约束的导出也不完整。
- 手写解析与校验、保持零运行时依赖：安装最简单，但要重复实现成熟能力，format、重复键、别名等安全细节容易遗漏。
- 用打包器把依赖打进 `dist/`，保持安装完全不访问 registry：源码与产物的导入路径不再一致，需要打包器和第三方许可证声明流程，`check:dist` 也会覆盖第三方代码；留给正式渠道 D 统一设计。
## 取舍与后果
- 好处：契约公开、可被任何 JSON Schema 工具使用；校验能力成熟；类型与 Schema 不会长期漂移。
- 代价：Git 安装需要能访问 npm registry 或企业镜像来获取 7 个运行时依赖；Git 安装时 `package-lock.json` 对安装方不生效，传递依赖按版本范围解析。
- 限制：生成的类型不包含 `if/then` 条件约束，类型略宽于 Schema；所有外部输入必须经过运行时校验。
- 重新评估条件：实现渠道 D（`add-enterprise-and-offline-distribution`）时决定是否用 `npm-shrinkwrap.json` 或预打包锁定传递依赖；Ajv 运行时编译成为启动瓶颈时评估预编译。
