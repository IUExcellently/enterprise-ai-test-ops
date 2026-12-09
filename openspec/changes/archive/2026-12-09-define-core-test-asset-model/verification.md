# 验证记录：define-core-test-asset-model
本文件只记录真实执行过的命令和结果。没有执行或无法执行的项目单独列在"未验证项"中。
## 1. 运行环境
| 项目 | 值 |
|---|---|
| 操作系统 | macOS 27.2（darwin arm64） |
| Node.js | v22.18.0 |
| npm | 10.9.3 |
| Git | 2.50.1（Apple Git-155） |
| 日期 | 2026-12-09 |
## 2. 依赖核实（任务 1.1）
| 命令 | 结果 |
|---|---|
| `npm view ajv / ajv-formats / yaml / json-schema-to-typescript` | 最新版本分别为 8.20.0（MIT）、3.0.1（MIT）、2.9.1（ISC）、16.0.0（MIT） |
| `npm ls --omit=dev --all` | 7 个运行时包：ajv@8.20.0、ajv-formats@3.0.1、fast-deep-equal@3.1.3、fast-uri@3.1.9、json-schema-traverse@1.0.0、require-from-string@2.0.2、yaml@2.9.1 |
| `npm audit --omit=dev` | `found 0 vulnerabilities` |
| `npm run check:licenses` | `许可证检查：共 7 个生产依赖，0 个不通过。` |
## 3. 集成验证（任务 8.1）
| 命令 | 结果 |
|---|---|
| `npm run verify` | 退出码 0；typecheck、lint、test、check:boundaries、check:licenses、check:package、check:dist、check:governance 八个步骤全部通过；单元测试 17 个文件、225 个用例通过；`check:dist` 报告 dist/ 中 21 个文件与重新构建一致 |
| `node scripts/verify-install.mjs --report evidence/verify-install.json` | 退出码 0，10 个场景全部通过，详见 `evidence/verify-install.log` 和 `evidence/verify-install.json` |
| `openspec-cn validate define-core-test-asset-model --strict` | `变更 'define-core-test-asset-model' 验证通过` |
安装验证要点（摘自 `evidence/verify-install.log`）：
- 预置缓存从 `https://registry.npmjs.org/` 下载 7 个运行时依赖，这是唯一的网络访问；预置缓存中没有开发依赖。
- Git 安装、指定 Commit 安装、本地 tarball 安装、重复安装都以 `--offline` 完成；安装目录的 `node_modules` 恰好是 7 个运行时依赖；临时缓存中没有开发依赖的下载记录；最小化 `PATH` 下全局 `tsc` 不可见。
- 安装目录中 9 个 Schema 文件均可解析，`$id` 与文件名一致；安装后的 `testops validate` 对合法样例退出码 0（15 个文档），对非法样例退出码 1，输出都是可解析的 JSON。
- tarball 37 个文件，只含 `bin/`、`dist/`、`schemas/`、`LICENSE`、`README.md`、`CHANGELOG.md`、`package.json`，不含源码、测试、夹具和 OpenSpec 产出物。
- 不存在的 Git 地址、损坏的 tarball 安装失败且无残留；业务目录、用户 `.npmrc`、真实全局前缀前后一致。
## 4. 命令真实执行（任务 5.3）
| 命令 | 结果 |
|---|---|
| `node bin/testops.js validate src/core/assets/__fixtures__/valid` | 退出码 0；`校验结果：通过。模式：目录；文件 15 个，文档 15 个（有效 15 个）；错误 0，警告 0，信息 2；引用 22 个，已解析 22，未解析 0，外部链接 2 个未校验。` 耗时 0.28 秒 |
| 同一目录删除 `history/tc-login-001@1.yaml` 与运行快照中的副本后再校验 | 退出码 1；共 4 处 `reference-version-missing`：运行计划、两条执行记录和缺陷对 `tc-login-001` 第 1 版的引用 |
| `node bin/testops.js validate ./no-such-dir` | 退出码 2；标准错误输出 `错误：路径不存在或无法访问：./no-such-dir` 与用法 |
| `node bin/testops.js validate`（缺少路径） | 退出码 2；`错误：缺少要校验的路径` |
| 单文件中 `version: "1"`、时间缺时区、AI 批准、多余字段 `secretToken` | 退出码 1；4 条 `schema-violation`，输出中不含 `secretToken` 的值 |
## 5. 失败路径的真实验证
- **Schema 与生成文件漂移**：临时修改 `schemas/test-case.schema.json` 的 `description` 且不重新生成，运行 `npx vitest run scripts/lib/asset-codegen.test.mjs`，两个用例失败，失败名称中提示"修改 Schema 后需运行 npm run gen:assets"。恢复文件后 5 个用例全部通过。
- **深层嵌套**：实测 `yaml` 在约 1000 层嵌套时报告 `RESOURCE_EXHAUSTION` 而不是崩溃；10 万层嵌套的测试用例在 0.25 秒内得到 `limit-depth`。
## 6. Scenario 与测试的对应（任务 8.2）
| spec | Scenario | 对应测试或检查 |
|---|---|---|
| test-asset-model | 安装后读取 Schema | `verify-install`："安装目录中 9 个 Schema 文件均可解析"；`asset-codegen.test.mjs`："所有 $ref 都指向随包分发的 Schema" |
| test-asset-model | 契约与内部类型不一致 | `asset-codegen.test.mjs` 前两个用例；第 5 节的失败路径 |
| test-asset-model | 未知种类、不支持的格式版本、未定义的字段 | `schema.test.ts`："资产文档种类与公共字段" |
| test-asset-model | 大写字母、前缀与种类不符 | `schema.test.ts`："资产 ID 规则" |
| test-asset-model | 生成式 ID | `ids-digest.test.ts`："连续生成 1000 个" |
| test-asset-model | 只改审核状态、YAML 与 JSON 等价 | `ids-digest.test.ts`："内容摘要" |
| test-asset-model | 改了内容没有加版本、同一版本的副本 | `collection.test.ts`："集合：重复与版本" |
| test-asset-model | 执行记录缺少用例版本 | `schema.test.ts`："结构化引用" |
| test-asset-model | 验收标准只引用需求 ID | `collection.test.ts`："验收标准只引用需求 ID 时解析为最新版本" |
| test-asset-model | 用例升级后有快照、没有快照、历史内容被改动 | `collection.test.ts`："集合：引用完整性"中对应用例 |
| test-asset-model | 批准状态缺少批准记录、AI 批准 | `schema.test.ts`："来源与审核" |
| test-asset-model | 批次批准 | `document-rules.test.ts`："批次批准" |
| test-asset-model | 执行记录带审核字段、重复缺陷未指明对象、AI 确认根因 | `schema.test.ts`："事实记录与缺陷" |
| test-asset-model | 多浏览器独立执行 | `collection.test.ts`："多浏览器独立执行" |
| test-asset-model | 尝试编号不连续 | `document-rules.test.ts`："尝试编号不连续" |
| test-asset-model | 正式运行未固定门禁策略 | `schema.test.ts`："正式运行未固定门禁策略" |
| test-asset-model | 重试后通过、写成 Passed、跳过没有原因、没有断言的通过、没有尝试却写成失败 | `document-rules.test.ts`："测试状态语义"；跳过没有原因在 `schema.test.ts` |
| test-asset-model | 路径穿越、绝对路径、指定步骤未指定尝试、公开的未脱敏证据 | `schema.test.ts`："证据元数据" |
| test-asset-model | 未知规则类型、规则 ID 重复 | `schema.test.ts`："质量门禁策略结构"；`document-rules.test.ts`："门禁规则 ID 重复" |
| test-asset-model | 自定义目录、文件名与 ID 不符 | `collection.test.ts`："自定义目录""文件名与 ID 不符只报警告" |
| asset-validation | 别名放大、自定义标签、JSON 重复键、原型污染、合并键、多文档、非 UTF-8、错误信息不泄露 | `parse.test.ts`："安全解析：资产文件的安全解析" |
| asset-validation | 超大文件、过深嵌套、文件数量超限 | `parse.test.ts`："资源上限"；`scan.test.ts`："超大文件""文件数量超限" |
| asset-validation | 符号链接指向目录外、只读、拼错的资产不会被忽略 | `scan.test.ts` 对应用例 |
| asset-validation | 资产中的外部地址 | `validate.test.ts`："外部地址不会被访问""校验相关源码不引入任何网络模块"；`collection.test.ts`：外部链接计为未校验 |
| asset-validation | 字符串形式的数字、时间缺少时区、不存在的日期、多个错误 | `schema.test.ts`："严格校验" |
| asset-validation | 单文件中的引用、目录中的悬空引用 | `collection.test.ts`："单文件与集合模式" |
| asset-validation | 引用种类不符、需求循环、证据跨运行、计划外执行、计划项缺少执行记录、正式运行使用草稿用例、不同项目 | `collection.test.ts` 对应用例 |
| asset-validation | 合法目录、存在错误、路径不存在、缺少路径、输出可重复 | `validate.test.ts` 对应用例 |
| engineering-baseline | 误加 prepare 脚本、命令入口指向未发布的文件、运行时依赖使用版本范围 | `package-check.test.mjs` |
| engineering-baseline | Git 安装不需要开发依赖、指定 Commit、本地 tarball、安装后校验资产、安装后读取 Schema、重复安装、安装失败、对用户环境无侵入 | `verify-install` 的 10 个场景 |
## 7. 与设计的偏差
- Ajv 关闭了 `strictRequired`，原因见 design D2；其余严格选项全部开启。
- 生成类型前去掉条件约束，并把门禁规则的 `if/then` 链展开为可辨识联合类型，见 design D1。
- JSON 报告的 `references` 增加 `notChecked`，问题对象可带 `line`、`column`，已同步到 design D12。
## 8. 未验证项
- Windows、Linux 上的测试与安装：只在本机 macOS arm64 验证；远程 CI 未运行（原因见路线图"已知问题"）。
- npm 11 下的安装行为。
- 企业内网镜像与完全离线安装：本次只证明"预置缓存后可离线安装"，没有在只允许内网地址或断网的机器上验证，不声明支持。
- 传递依赖在 Git 安装时按版本范围解析；本次实际装上的版本见 `evidence/verify-install.json`，未来版本是否兼容未验证。
- 批准记录的真实性（身份认证）不在本 Change 范围内，未验证。
- 运行快照的写入、证据文件摘要的实际计算由后续 Change 实现，本次只校验契约。
