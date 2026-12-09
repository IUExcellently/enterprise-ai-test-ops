# Design

## Context

动机参见 proposal.md 的 Why。影响方案选择的现状与约束：

- 仓库尚无任何提交，只有 OpenSpec 初始化生成的命令和 Skill 文件（`.claude/`、`.kiro/`、`.qoder/`、`.agents/`），这些文件不在本 Change 中修改。
- 本机环境：macOS arm64、Node 22.18.0、npm 10.9.3、pnpm 11.22。没有 Docker。
- 用户已确认：许可证采用 Apache-2.0；分发走公网 Git 地址，暂不发布到 npm registry；外部平台凭证在需要时再申请。
- 工具链版本事实（2026-12 通过 `npm view` 核实）：TypeScript 最新为 7.0.2，但 `typescript-eslint` 8.75.0 的 peer 依赖要求 `typescript >=4.8.4 <6.1.0`；Vitest 5.1.2 要求 Node `^22.12.0 || ^24 || >=26`；ESLint 10.16 要求 Node `^22.13.0` 及以上；Playwright 1.65 起不再在 Node 20 上测试。
- 后续 Change 会接入 Playwright、Skill、MCP 和外部平台，本 Change 的分层与依赖方向要为它们留好位置，但不提前实现。

## Goals / Non-Goals

**Goals:**

- 让后续每个 Change 都有统一的约束来源（规范、ADR、`config.yaml`）和统一的验证入口（`npm run verify`）。
- 从第一个版本起验证"Git 地址或本地 tarball 安装 → 无需编译和开发依赖 → 命令可运行"，避免分发问题拖到后期才暴露。
- 让规范和路线图的完整性可以被机器检查，而不是依赖人工记忆。

**Non-Goals:**

- 不实现任何测试领域能力（数据模型、执行、证据、门禁、报告）。
- 不确定正式 CLI 框架和完整命令契约，只提供 `--version`、`--help` 和退出码约定；完整契约在后续 `add-cli-and-install-lifecycle` Change 中定义。
- 不实现安装器、全局配置目录、AI 工具注册。
- 不推送远程仓库，不触发远程 CI，不创建 Git 提交（除非用户另行授权）。
- 不引入代码格式化工具（如 Prettier），只用 `.editorconfig` 和 ESLint 约束；是否需要格式化工具留待代码量增长后再评估。

## Decisions

以下决策中 D1 至 D6 会同时写成 ADR（ADR-0001 至 ADR-0006），这里只记录要点。

### D1 运行时与语言：TypeScript + Node.js（最低 22.12.0），ESM

- 理由：Playwright 的 Test Runner、Reporter API、Test Agents 和 CLI 都以 Node 为一等公民；Agent Skills 生态和各 AI 工具的分发方式（npm、npx）也以 Node 为主；单一语言可以让核心、CLI、适配器共享类型。
- 最低版本取 22.12.0：这是 Vitest 5 的下限，并且该版本起 `require(esm)` 默认可用。CI 同时覆盖 Node 22 与 24。
- 备选：Python（Playwright 有 Python 版，但 Reporter 与 Test Agents 能力以 Node 版为准，Skill 分发生态弱）；Go（单文件分发方便，但 Playwright Go 是社区维护，与官方能力有差距）。

### D2 包管理器：npm + `package-lock.json`

- 理由：用户通过 `npm install -g git+https://...` 安装时，npm 只认 `package-lock.json`。开发和分发使用同一个包管理器，锁定文件才真正生效。
- 备选：pnpm。开发体验更好，但 Git 安装路径会忽略 `pnpm-lock.yaml`，等于分发时没有锁定依赖。

### D3 代码包结构：单包分层，示例应用独立

- 仓库根目录就是唯一可安装的产品包，包名 `ai-testops`（`private` 不设为 true，但不发布到 registry），命令名 `testops`。
- 源码按层组织在 `src/` 下：

```
src/
  core/          领域模型、编排、证据、门禁等核心逻辑（本 Change 只放占位说明）
  adapters/      执行引擎适配器（Playwright、后续 Appium 等）
  integrations/  外部平台适配器（Multica、飞书、Figma、GitLab 等）
  interfaces/
    cli/         命令行接入层（本 Change 提供最小骨架）
  shared/        无业务含义的通用工具（错误类型、退出码常量等）
```

- 依赖方向：`interfaces -> core / adapters / integrations / shared`，`adapters -> core / shared`，`integrations -> core / shared`，`core -> shared`。`core` 禁止依赖其余各层；`adapters` 与 `integrations` 互不依赖；全局禁止循环依赖。
- 示例应用（后续 Change 新增）放在 `examples/`，不进入 `package.json` 的 `files` 字段，也不作为 npm workspace，避免 Git 安装时被一起安装。
- 理由：npm 从 Git 地址安装时只安装仓库根目录这一个包，多包 monorepo 的子包无法被正常解析；单包结构在当前分发方式下最可靠。
- 备选：npm/pnpm workspaces 多包。等将来发布到 registry 时，如果确有独立分发子包的需求，再通过新的 ADR 拆分。

### D4 分发方式：分阶段双渠道（当前 A：预构建产物入库；正式 D：预构建 tarball）

**实施中发现的事实**（2026-12-08，npm 10.9.3，本机复现）：执行 `npm install -g git+<地址>` 时，npm（pacote 19.0.1 `lib/git.js` 的 `#prepareDir`）在克隆目录中再执行一次 `npm install` 来准备依赖，但父进程的 `global=true` 通过 `npm_config_global` 环境变量传给了这次子安装，导致开发依赖没有装进克隆目录，`prepare` 中的 `tsc` 无法找到。用只含一个开发依赖的最小包同样复现。因此"Git 安装时由 `prepare` 自动构建"在全局安装场景下不可行。

**决策：**

- 渠道 A（当前阶段，开发与 Git 安装渠道）：`dist/` 作为自动生成的构建产物提交到仓库；`package.json` 不声明任何会让 pacote 在克隆后执行准备步骤的配置。pacote 触发准备的条件是存在 `workspaces` 字段，或存在 `prepare`、`prepack`、`preinstall`、`install`、`postinstall`、`build` 任一脚本（见上述源码），这些都由安装清单检查禁止（D13）。满足后，Git 安装只是"克隆 + 按 `files` 打包 + 解包"，不编译、不安装开发依赖。
- 渠道 D（正式产品的主要分发渠道，后续 `add-enterprise-and-offline-distribution` Change 实现）：由 CI 构建并测试后生成 npm tarball，附带 SHA-256 与发布清单，发布到 GitHub Release 或企业制品仓库，支持版本固定、升级、回滚和离线安装。本 Change 只在本地验证 `npm pack` 与本地 tarball 安装链路。
- 当前不提供程序化 API：`exports` 只导出 `./package.json`，防止外部代码深度引用 `dist/` 内部文件形成隐性契约；SDK 入口在需要时由后续 Change 定义。`main`、`types` 不声明。

**备选方案：**

- 保留 `prepare`，依赖 npm 在 Git 安装时构建：已被上述事实否定。
- 运行时代码改写为 JS + JSDoc（不需要构建）：领域模型变复杂后可读性与开发效率下降明显，用户已明确不采用。
- 在 `prepare` 中检测并绕过 npm 的环境变量继承：依赖 npm 内部行为，npm 升级可能失效，用户已明确不采用。
- 只做渠道 D：需要发布流程和远程权限，当前无法完成，会让 Git 安装路径在此之前完全不可用。

### D5 存储方式：文件优先

- 测试资产（需求、用例、策略）使用 YAML 或 JSON 文件，可以纳入 Git 审查；执行记录和证据写入按运行 ID 划分的不可变目录。
- 是否引入 SQLite 等索引，等数据量和查询需求明确后再决定。
- 备选：一开始就用 SQLite。查询能力更强，但 `better-sqlite3` 是原生模块，会增加跨平台安装失败的风险；而 `node:sqlite` 在 Node 22 中仍是实验性 API。
- 本 Change 只记录这条决策，不实现存储。

### D6 Web 执行引擎：Playwright；第三方许可证策略

- Playwright（Apache-2.0）作为 Web 和 API 测试的执行与断言核心；AI 探索优先使用 `@playwright/cli` 与 Playwright MCP；Playwright Test Agents 只作参考，不作为契约依赖。具体接入在后续执行层 Change 中实现。
- 许可证策略见 `engineering-baseline` spec 中的"第三方依赖许可证策略"需求。GPL、AGPL 类项目（如 Skyvern、MeterSphere、Kiwi TCMS）只能作为外部系统对接，不能作为依赖嵌入。

### D7 工具链版本

| 工具 | 版本策略 | 说明 |
|---|---|---|
| TypeScript | `6.0.3`（精确版本） | 构建产物入库后，编译器版本决定产物内容，必须精确锁定；TypeScript 7 尚不被 `typescript-eslint` 支持；等其 peer 范围覆盖 7.x 后再通过独立 Change 升级 |
| ESLint + typescript-eslint | ESLint 10、typescript-eslint 8.75 | 使用 flat config |
| Vitest | 5.x | 单元测试 |
| dependency-cruiser | 18.x | 分层边界与循环依赖检查 |
| yaml | 2.x | 规范检查读取 `config.yaml` |
| @types/node | 与最低 Node 主版本对齐（22.x） | 避免误用高版本才有的 API |

- 所有 devDependencies 在 `package.json` 中使用精确版本或 `~` 范围，由 `package-lock.json` 锁定。
- 本 Change 没有运行时依赖（`dependencies` 为空）。

### D8 CLI 骨架：使用 `node:util` 的 `parseArgs`，不引入 CLI 框架

- `bin/testops.js` 是不经编译的纯 JavaScript 入口，第一件事是检查 Node 版本，不满足则输出错误并以退出码 1 结束；满足后再动态导入 `dist/` 中的主逻辑。这样即使在旧版本 Node 上，也不会因为语法或 API 不兼容而在运行中途报出难懂的错误。
- 退出码约定：`0` 成功，`1` 运行失败或检查不通过，`2` 用法错误。完整契约在后续 CLI Change 中扩展，但不改变这三个值的含义。
- 备选：commander、citty。选型留到 CLI Change，届时需要的子命令、JSON 输出和补全能力更明确。

### D9 检查脚本：`scripts/*.mjs`，开启 `// @ts-check`

- 规范完整性检查、许可证检查、安装冒烟验证都写成 `scripts/` 下的 ESM 脚本，由 `tsconfig` 的 `checkJs` 做类型检查，不需要编译或 `tsx` 之类的运行器。
- 检查逻辑写成可导入的纯函数，Vitest 用临时目录中的夹具数据覆盖 spec 中的每个场景，命令行入口只负责读参数和设置退出码。
- 许可证检查读取 `npm ls --all --omit=dev --json` 得到的依赖树，再读取每个包的 `package.json` 中的 `license` 字段；策略和例外清单放在 `license-policy.json`。备选是 `license-checker` 之类的现成工具，但它们自身维护不活跃，规则也需要二次封装，不如直接实现。
- 分层边界检查直接使用 dependency-cruiser，规则写在 `.dependency-cruiser.cjs`。

### D10 规范文档组织

```
docs/
  standards/
    00-vision-and-scope.md          愿景、产品范围
    01-architecture-principles.md   架构原则
    02-development.md               开发规范
    03-testing.md                   测试规范
    04-security.md                  安全规范
    05-evidence-and-data.md         证据规范、数据规范
    06-api-and-cli.md               API 规范（含 CLI 契约原则）
    07-skills-and-agents.md         Skill 开发规范、Agent 协作规范
    08-install-and-distribution.md  安装与分发规范
    09-versioning-and-extension.md  版本管理规范、扩展开发规范
    10-documentation.md             文档规范
    11-quality-gates.md             质量门禁
    12-forbidden.md                 禁止事项
  adr/
    template.md
    0001-runtime-and-language.md
    0002-package-layout.md
    0003-distribution-via-git.md
    0004-file-first-storage.md
    0005-playwright-as-web-engine.md
    0006-license-policy.md
  roadmap.md
```

- 每个必需主题在规范完整性检查中对应"文件路径 + 二级标题文本"，主题清单维护在检查脚本中。
- 路线图用固定列的 Markdown 表格（Change、状态、依赖、目标版本、说明），检查脚本解析这张表。
- 路线图状态校验：`in-progress` 对应 `openspec/changes/<name>/` 存在；`archived` 对应 `openspec/changes/archive/` 下存在以 `-<name>` 结尾的目录（OpenSpec 归档目录带日期前缀，实现时以实际归档结果为准做一次核对）。
- `openspec/config.yaml` 的 `context` 只写精简摘要和文档路径，检查脚本校验字节数上限和其中引用的路径。
- 根目录 `AGENTS.md` 写摘要和链接；另加一个只含 `@AGENTS.md` 的 `CLAUDE.md`，因为 Claude Code 读取 `CLAUDE.md` 而不读 `AGENTS.md`。

### D11 安装冒烟验证（`npm run verify:install`，脚本 `scripts/verify-install.mjs`）

- 隔离环境：每个场景使用新的临时 npm 前缀和空的临时缓存；npm registry 指向不可达地址 `http://127.0.0.1:9/`，并关闭重试，任何对 registry 的访问都会让安装失败；`PATH` 只保留当前 Node 与 Git 所在目录和系统目录，排除开发者全局安装的工具；所有命令的工作目录是一个模拟的业务项目目录，而不是本仓库。
- 临时 Git 仓库：用 `git ls-files --cached --others --exclude-standard` 取出工作区中应被跟踪的文件，复制到临时目录并提交，因此不需要在用户真实仓库中创建提交，也能得到可用于"指定 Commit 安装"的 SHA。
- 场景：Git 安装（检查临时缓存中没有开发依赖的下载记录）、指定 Commit 安装、`npm pack` 生成 tarball（检查文件清单并计算 SHA-256）后从本地 tarball 安装、同一前缀重复安装、不存在的 Git 地址与损坏的 tarball 的失败处理、对业务目录和用户 npm 配置无侵入。
- 每个场景运行安装后的 `testops --version`、`testops --help` 和未知命令（预期退出码 2）作为核心功能冒烟。
- 无论成功与否都删除临时目录；最后对比真实全局前缀和用户级 `.npmrc` 在验证前后是否一致。
- 不纳入 `npm run verify`：它会多次调用 npm，耗时明显更长；作为独立命令在 CI 中执行。
- 无法在本机验证的项目（Windows、Linux、npm 11、真实公网 Git 地址）在 `verification.md` 中记为未验证。

### D12 版本与变更记录

- 初始版本 `0.0.0`，遵循语义化版本；`0.x` 阶段允许破坏性变更，但必须在 `CHANGELOG.md` 中标注。
- `CHANGELOG.md` 采用 Keep a Changelog 格式。

### D13 构建产物一致性与安装清单检查

- `npm run build:dist`（`scripts/build.mjs`）：脚本名不能叫 `build`，因为 pacote 会把名为 `build` 的脚本当作 Git 安装时需要准备的信号。构建时先删除 `dist/`，再通过 `require.resolve('typescript/bin/tsc')` 调用项目锁定版本的 tsc，不使用全局 tsc。
- 可重复性：TypeScript 在 `package.json` 中锁定精确版本 `6.0.3`；`tsconfig.build.json` 固定 `newLine: lf`，不生成 source map 和声明文件（当前没有程序化 API，source map 会引入指向未发布源码的路径）；`.gitattributes` 对 `dist/**` 强制 LF，并标记为 `linguist-generated`。
- `npm run check:dist`（`scripts/check-dist.mjs`）：
  1. 在临时目录中重新构建（同样先清空），与工作区 `dist/` 逐文件比较 SHA-256，报告内容不一致、多余和缺失的文件；
  2. 用 `git check-ignore` 确认 `dist/` 中没有被忽略的文件；
  3. 当环境变量 `CI` 为 `true` 时，再用 `git status --porcelain -- dist` 确认没有未提交修改、未跟踪文件或已删除的已跟踪文件；本地开发时不做这一步，因为改完源码重新构建后、提交前出现未暂存修改是正常状态，此时内容比较已经能保证产物正确。
  4. 不提供跳过参数；比较逻辑写成纯函数，用夹具覆盖修改、多余、缺失三类差异。
- `npm run check:package`（`scripts/check-package.mjs`）：禁止 D4 中列出的生命周期脚本与 `workspaces`、禁止根目录 `binding.gyp`；校验 `bin`、`main`、`exports`、`types` 引用的文件存在且被 `files` 覆盖（用 `npm pack --dry-run --json` 得到的真实文件清单判断，而不是自己解析 glob）；禁止运行时依赖使用 Git、本地路径或 tarball 地址。
- 两项检查都加入 `npm run verify`。CI 在 `npm run verify` 之后执行 `git diff --exit-code`，确保验证过程没有改动工作区。

### D14 安装场景分级

四种安装能力分别验证、分别声明，不混为一谈：

| 场景 | 含义 | 本 Change 的状态 |
|---|---|---|
| 无需编译 | 安装时不运行 TypeScript 编译 | Git 安装与本地 tarball 安装均在本机验证 |
| 无需开发依赖 | 安装时不下载、不安装开发依赖 | 同上，以临时缓存中没有开发依赖记录为证据 |
| 企业内网 | 不访问公网，只访问企业内部 Git、npm 镜像和制品库 | 当前没有运行时依赖，registry 不可达时安装成功；但后续引入 Playwright 等运行时依赖和浏览器二进制后需要镜像与下载源配置，届时重新验证，本 Change 不声明该能力 |
| 完全离线 | 不需要任何网络 | 本地 tarball 安装在 registry 不可达时成功，仅说明当前核心包本身可离线安装；运行时依赖、浏览器、系统依赖的离线方案属于 `add-enterprise-and-offline-distribution`，本 Change 不声明该能力 |

后续设计约束：基础安装保持轻量，Playwright 浏览器、Appium、移动端 SDK 等可选能力按测试需求单独安装，不打包进核心框架。

## Risks / Trade-offs

- [开发者忘记重新构建就提交，或人工修改 `dist/`] → `check:dist` 纳入 `npm run verify` 并在 CI 中严格模式运行，无跳过选项。
- [`dist/` 入库带来提交历史噪音和合并冲突] → 产物不含 source map，体积小；冲突时直接重新构建，不手工合并。
- [Windows 检出时换行符变化导致一致性检查误报] → `.gitattributes` 对 `dist/**` 强制 LF，tsc 固定输出 LF。
- [tsc 小版本升级改变输出] → TypeScript 锁定精确版本，升级时同时重新构建并提交产物。
- [远程 CI 在本 Change 中无法实际运行] → 本地完成全部验证并记录真实输出；CI 配置在获得推送授权后首次运行，结果记录到后续 Change 的验证记录中，在此之前路线图不宣称跨平台已验证。
- [TypeScript 锁定在 6.0.x，落后于最新版] → 单独记录为技术债务，在路线图中列出升级条件。
- [规范文档内容多，可能与实际实现脱节] → 规范只写原则和约束，具体契约放在各能力的 spec 中；规范完整性检查只保证结构存在，内容正确性靠每个 Change 归档前的人工核对项。
- [本机 Node 22.18.0 低于 `skills` CLI 要求的 22.20.0] → 与本 Change 无关，在 Skill 分发 Change 中处理，记录到路线图的已知问题中。

## Migration Plan

- 这是第一个 Change，没有存量数据和用户需要迁移。
- 回滚方式：删除本 Change 新增的文件（含入库的 `dist/`）即可，未修改任何已有文件（`openspec/config.yaml` 除外，它当前只有模板注释，回滚时恢复为 `schema: spec-driven` 加注释即可）。
