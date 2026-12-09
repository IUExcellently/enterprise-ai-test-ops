# Tasks

## 1. 工程脚手架与依赖

- [x] 1.1 新增 `package.json`（包名 `ai-testops`、版本 `0.0.0`、`type: module`、`engines.node >=22.12.0`、`bin.testops`、`files` 白名单、`typecheck`/`lint`/`test`/`verify`/`verify:install` 等脚本；原计划的 `prepare` 已按 design D4 移除），并验证 `npm pkg get engines bin files` 输出与 design D3、D4 一致
- [x] 1.2 按 design D7 安装 devDependencies 并生成 `package-lock.json`，验证 `npm ls --depth=0` 无报错且 `typescript` 版本为 6.0.x
- [x] 1.3 新增 `tsconfig.json`（严格模式、ESM、`checkJs` 覆盖 `scripts/` 与 `bin/`、输出到 `dist/`）、`.gitignore`、`.editorconfig`，验证 `npx tsc --noEmit` 在空源码下通过且 `dist/`、`node_modules/` 被 Git 忽略
- [x] 1.4 按 design D3 创建 `src/core`、`src/adapters`、`src/integrations`、`src/interfaces/cli`、`src/shared` 目录，每个目录放一个说明该层职责与依赖规则的 `README.md`，验证目录与文件存在

## 2. 代码检查、单元测试与分层边界

- [x] 2.1 新增 ESLint flat config（typescript-eslint 推荐规则 + 类型感知规则），验证 `npm run lint` 通过，且故意加入一个未使用变量时 lint 失败（验证后移除）
- [x] 2.2 新增 Vitest 配置，验证 `npm test` 能发现并运行 `src/` 与 `scripts/` 下的 `*.test.ts`/`*.test.mjs`
- [x] 2.3 新增 `.dependency-cruiser.cjs`，规则覆盖 design D3 的依赖方向与禁止循环依赖；用 `scripts/__fixtures__/` 下的违规样例编写测试，覆盖"核心层引用接入层"和"存在循环依赖"两个场景，验证测试通过且真实 `src/` 检查结果为 0 违规

## 3. 最小 CLI 骨架

- [x] 3.1 实现 `src/shared/exit-codes.ts`（0/1/2 三个退出码常量）与 `src/interfaces/cli/main.ts`（基于 `node:util` `parseArgs` 处理 `--version`、`--help`、未知命令与未知参数），并编写单元测试覆盖 spec 中"查询版本"与"未知命令"场景
- [x] 3.2 实现 `bin/testops.js`：先检查 Node 版本（低于 22.12.0 时输出当前版本与最低版本，退出码 1），再动态导入 `dist/interfaces/cli/main.js`；将版本比较写成可测试的纯函数，测试覆盖低于、等于、高于最低版本三种情况
- [x] 3.3 构建后执行 `node bin/testops.js --version`、`--help`、`foo`，验证输出与退出码分别为 版本号/0、用法/0、错误提示/2

## 4. 依赖许可证检查

- [x] 4.1 新增 `license-policy.json`（允许清单、MPL-2.0 条件、禁止系列、例外清单结构：包名、版本范围、许可证、理由、批准人）
- [x] 4.2 实现 `scripts/check-licenses.mjs`（纯函数 + 命令行入口，基于 `npm ls --all --omit=dev --json`），用夹具测试覆盖 spec 中"引入 GPL 依赖""许可证缺失""已登记的例外"三个场景，并验证对真实仓库运行时通过（当前无运行时依赖）

## 5. 项目级规范、ADR 与路线图

- [x] 5.1 按 design D10 编写 `docs/standards/` 下 13 个规范文件，覆盖 spec 要求的 17 个主题；内容依据本次调研结论与用户原始需求，只写原则与约束，验证每个主题都有非空的二级标题章节
- [x] 5.2 编写 `docs/adr/template.md` 与 ADR-0001 至 ADR-0006（对应 design D1 至 D6），每条包含编号、标题、状态 `Accepted`、日期、背景、决策、备选方案、取舍与后果，ADR-0003 写明 Git 安装需要联网的限制
- [x] 5.3 编写 `docs/roadmap.md`：固定列表格列出全部计划 Change（本 Change 为 `in-progress`，其余为 `planned`）、依赖关系、v0.1 完成定义、已知问题与技术债务（TypeScript 7 升级条件、`skills` CLI 的 Node 版本要求、远程 CI 未运行）
- [x] 5.4 更新 `openspec/config.yaml`：保留 `schema: spec-driven`，新增精简 `context`（指向规范与路线图路径）和 proposal/specs/design/tasks 的项目规则，验证 `openspec-cn instructions proposal --change establish-project-foundation --json` 输出中包含新的 context 与 rules
- [x] 5.5 编写根目录 `AGENTS.md`（语言约定、禁止事项摘要、`npm run verify`、OpenSpec 工作流入口、规范路径）和仅含 `@AGENTS.md` 的 `CLAUDE.md`，验证其中引用的路径全部存在
- [x] 5.6 新增 `LICENSE`（Apache-2.0 全文）、`README.md` 骨架（项目定位、当前状态如实标注为"开发中、尚无测试能力"、开发命令）、`CHANGELOG.md`（Keep a Changelog 格式，含 `Unreleased` 段），验证 `npm pack --dry-run` 的文件列表包含这三个文件且不包含 `openspec/`

## 6. 规范完整性检查

- [x] 6.1 实现 `scripts/check-governance.mjs` 的纯函数：必需主题定位、ADR 字段与状态校验、ADR 编号重复、`Superseded` 后继校验、路线图状态与 OpenSpec 目录一致性、`config.yaml` context 字节上限与引用路径、`AGENTS.md` 引用路径；所有问题汇总后一次输出
- [x] 6.2 用临时目录夹具编写测试，覆盖 project-governance spec 的全部场景（全部主题齐备、缺少主题、ADR 字段完整、被替代 ADR 缺少后继、ADR 编号重复、路线图状态一致与不一致、上下文超限、上下文引用失效、AI 入口引用存在、多处问题一次报告），验证测试全部通过
- [x] 6.3 对真实仓库运行规范完整性检查，验证退出码为 0；在断网条件下（或确认脚本不发起任何网络请求）再运行一次，验证结果一致

## 7. 统一验证、构建产物、安装验证与 CI

- [x] 7.1 实现 `npm run verify`，按顺序执行 typecheck、lint、test、边界检查、许可证检查、安装清单检查、构建产物一致性检查、规范检查，逐步打印步骤名与结果，任一步失败时以非零退出码结束并指明失败步骤；用一个故意失败的测试验证失败路径后移除
- [x] 7.2 按 design D13 实现 `npm run build:dist`（`scripts/build.mjs`：先清空 `dist/`，用项目锁定的 tsc 构建），TypeScript 锁定精确版本 `6.0.3`，`tsconfig.build.json` 固定 LF、关闭 source map 与声明文件，`.gitignore` 不再忽略 `dist/`，`.gitattributes` 对 `dist/**` 强制 LF 并标记为生成文件；验证连续两次构建输出完全一致，且 `dist/` 中没有被 Git 忽略的文件
- [x] 7.3 实现 `npm run check:dist`（`scripts/check-dist.mjs` + 纯函数库），用夹具测试覆盖"源码修改后未重新构建""人工修改了构建产物""遗留的多余产物"和缺失文件，以及 `CI=true` 时的 Git 状态检查；对真实仓库运行通过，并实际篡改一次 `dist/` 文件验证失败后恢复
- [x] 7.4 实现 `npm run check:package`（`scripts/check-package.mjs` + 纯函数库），覆盖禁止的生命周期脚本与 `workspaces`、根目录 `binding.gyp`、`bin`/`main`/`exports`/`types` 入口必须存在且在 `npm pack --dry-run` 文件清单中、运行时依赖禁止 Git/本地路径/tarball 地址；夹具测试覆盖"误加 prepare 脚本"和"命令入口指向未发布的文件"，对真实仓库运行通过；`package.json` 增加只导出 `./package.json` 的 `exports`
- [x] 7.5 按 design D11 实现 `scripts/verify-install.mjs` 与 `npm run verify:install`（替换原 `verify-git-install.mjs`），在隔离环境中覆盖 Git 安装（无开发依赖下载记录）、指定 Commit 安装、`npm pack` 清单检查与 SHA-256、本地 tarball 安装、重复安装、不存在的 Git 地址与损坏 tarball 的失败处理、业务目录与用户 npm 配置无侵入；在本机实际运行通过，并保留完整输出
- [x] 7.6 更新 `.github/workflows/ci.yml`：在 `npm run verify` 后执行 `git diff --exit-code`，CI 中 `check:dist` 以严格模式运行；用 `yaml` 包解析验证矩阵为 6 个组合、步骤顺序正确；路线图注明远程 CI 尚未运行
- [x] 7.7 更新文档：`docs/standards/08-install-and-distribution.md` 增加四种安装场景分级与可选能力按需安装原则，`docs/standards/02-development.md` 增加 `dist/` 规则，`docs/roadmap.md` 细化 `add-enterprise-and-offline-distribution` 的范围，`README.md` 增加当前安装方式与限制，`AGENTS.md` 增加修改源码后运行 `npm run build:dist`，`CHANGELOG.md` 同步；验证 `npm run check:governance` 通过且文档中的命令可按原样运行

## 8. 集成验证与记录

- [x] 8.1 删除 `node_modules/` 后依次运行 `npm ci`、`npm run verify`、`npm run verify:install`、`openspec-cn validate establish-project-foundation --strict`，全部通过，且运行后 `git status` 中 `dist/` 与运行前一致
- [x] 8.2 在本 Change 目录下新增 `verification.md`，记录 8.1 中每条命令的真实输出摘要、运行环境（OS、Node、npm 版本）、npm Git 安装问题的复现证据、四种安装场景各自的验证状态、未验证项（远程 CI、Windows、Linux、npm 11、真实公网 Git 地址）及原因
- [x] 8.3 逐条对照 project-governance 与 engineering-baseline 两份 spec 的需求，在 `verification.md` 中写明每条需求对应的测试或检查，确认没有未覆盖的需求
