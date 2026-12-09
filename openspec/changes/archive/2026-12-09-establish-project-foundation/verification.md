# 验证记录：establish-project-foundation

本文件只记录真实执行过的命令和结果。没有执行或无法执行的项目单独列在"未验证项"中。

## 1. 运行环境

| 项目 | 值 |
|---|---|
| 操作系统 | macOS 27.2（darwin arm64） |
| Node.js | v22.18.0（另用本机缓存的 v20.20.2、v16.16.0 验证版本过低提示） |
| npm | 10.9.3（pacote 19.0.1） |
| Git | 2.50.1（Apple Git-155） |
| 日期 | 2026-12-08 至 2026-12-09 |

## 2. 集成验证（任务 8.1）

先删除 `node_modules/`，再依次执行：

| 命令 | 结果 |
|---|---|
| `npm ci` | 退出码 0，安装 170 个包，未运行任何构建脚本 |
| `npm run verify` | 退出码 0；typecheck、lint、test、check:boundaries、check:licenses、check:package、check:dist、check:governance 八个步骤全部通过；单元测试 9 个文件、82 个用例通过 |
| `npm run verify:install` | 退出码 0，9 个场景全部通过，详见 `evidence/verify-install.log` 和 `evidence/verify-install.json` |
| `openspec-cn validate establish-project-foundation --strict` | 通过 |
| 运行前后对比 `dist/` 的文件哈希和 `git status -- dist` | 完全一致，验证过程没有改动 `dist/` |

失败路径的真实验证：

- **verify 的失败路径**：临时加入一个必然失败的测试后运行 `npm run verify`。退出码为 1，输出 `失败  test` 和 `失败的步骤：test`，其余步骤照常执行。验证后已删除该测试。
- **lint 的失败路径**：临时加入一个未使用的变量。lint 报 `no-unused-vars`，退出码为 1。验证后已删除。
- **check:dist 的失败路径**，以下四种情况都真实执行过，每次验证后都已恢复，恢复后检查通过：
  - 向 `dist/shared/exit-codes.js` 追加一行注释：报"内容与重新构建的结果不一致"。
  - 新增 `dist/stale.js`：报"多余"。
  - 修改源码但不重新构建：报 `dist/shared/exit-codes.js` 不一致。
  - 以 `CI=true` 运行：当前仓库还没有提交，`dist/` 下的文件被报为"未跟踪"，退出码为 1。这符合 CI 严格模式的预期。
- **check:package 的失败路径**：用 `npm pkg set scripts.prepare=tsc` 加回 `prepare` 后，检查报错，退出码为 1。恢复 `package.json` 后检查通过。
- **Node 版本过低**：用 Node 20.20.2 和 16.16.0 运行 `bin/testops.js --version`，都输出"当前 Node.js 版本为 X，AI TestOps 需要 22.12.0 或更高版本"，退出码为 1。

## 3. npm Git 安装问题的复现证据

最初的设计是"在 `prepare` 中自动构建"，安装冒烟验证发现它不可行。

1. 真实仓库执行 `npm install -g git+file://<临时仓库>` 失败，报 `sh: tsc: command not found` 和 `git dep preparation failed`。先后用环境变量和命令行两种方式传入 `--prefix`，结果相同。
2. 用最小探针包，让 `prepare` 把收到的环境变量写入文件，读到的内容是 `global=true prefix=<临时前缀>`。
3. 给最小包只加一个开发依赖 `is-number@7.0.0`，并在 `prepare` 中 `require` 它。npm 10.9.3 报 `Cannot find module 'is-number'`。
4. 查阅本机 pacote 19.0.1 源码 `lib/git.js` 的 `#prepareDir`：包含 `workspaces`，或包含 `prepare`、`prepack`、`preinstall`、`install`、`postinstall`、`build` 任一脚本时，pacote 会在克隆目录中执行 `npm install`。

根据这些事实，`docs/adr/0003-distribution-via-git.md` 改为分阶段双渠道方案，构建脚本也改名为 `build:dist`。

## 4. 安装验证结果（`npm run verify:install`）

隔离条件：
- 每个场景使用新建的临时 npm 前缀和空缓存。
- registry 指向不可达地址 `http://127.0.0.1:9/`，并关闭重试。
- `PATH` 最小化为 Node、Git 和系统目录，此时全局 `tsc` 不可见。
- 快照仓库中不存在 `node_modules`。
- 所有安装命令都在一个模拟的业务项目目录中执行。

| 场景 | 结果 | 关键证据 |
|---|---|---|
| Git 安装 | 通过 | 临时缓存中没有任何开发依赖记录；安装目录共 8 个文件，没有 `node_modules`；`--version`、`--help` 退出码为 0，未知命令退出码为 2 |
| 指定 Commit 安装 | 通过 | 按快照 Commit 安装得到 `0.0.0`。对照组：在其后追加一个提交，按 HEAD 安装得到 `0.0.0-commit-probe` |
| `npm pack` 清单 | 通过 | 8 个文件：CHANGELOG.md、LICENSE、README.md、bin/node-version.js、bin/testops.js、dist/interfaces/cli/main.js、dist/shared/exit-codes.js、package.json。本次 tarball 的 SHA-256 为 `1ac433eb40ba095231e7a2b5d2b895f4fb8d1bf7adfe5298234867fe76fe6c36`（对应本次快照内容，文档修改后会变化） |
| 本地 tarball 安装 | 通过 | registry 不可达时安装成功，命令可运行 |
| 重复安装 | 通过 | 同一前缀连续安装两次都成功，前缀中只有一份产品包 |
| 不存在的 Git 地址 | 通过 | 退出码 128，前缀中没有残留 |
| 损坏的 tarball | 通过 | 退出码 251，前缀中没有残留 |
| 无侵入 | 通过 | 业务项目目录的 3 个文件前后一致；`~/.npmrc` 前后一致 |
| 清理 | 通过 | 临时目录已删除；真实全局前缀 `~/.npm-global` 前后一致 |

四种安装场景的状态：

| 场景 | 状态 |
|---|---|
| 无需编译 | 已验证（Git 安装与本地 tarball 安装） |
| 无需开发依赖 | 已验证（缓存中没有开发依赖记录） |
| 企业内网 | **未声明**。当前核心包没有运行时依赖，在 registry 不可达时可以安装；但 Git 地址用的是本地 `file://`，没有验证真实的企业 Git 服务。引入 Playwright 等运行时依赖和浏览器后需要重新设计 |
| 完全离线 | **未声明**。只证明了当前核心包的本地 tarball 可以在不访问 registry 时安装；运行时依赖、浏览器、系统依赖的离线方案属于 `add-enterprise-and-offline-distribution` |

## 5. 需求对照（任务 8.3）

### project-governance

| 需求 | 对应的测试或检查 |
|---|---|
| 项目级规范覆盖必需主题 | `governance.test.mjs`：全部主题齐备、缺少某个主题、主题文件不存在；真实仓库检查 17 个主题，0 个问题 |
| 架构决策记录格式统一 | `governance.test.mjs`：ADR 字段完整、缺少章节或状态非法、被替代的 ADR 缺少后继、后继存在、编号重复 |
| 首批架构决策被记录 | `docs/adr/0001` 至 `0006` 状态都是 Accepted，"备选方案"章节非空，已逐条人工核对，每条至少有一个被放弃的方案及理由 |
| 产品路线图与 OpenSpec 状态一致 | `governance.test.mjs`：状态一致、声称已归档但实际未归档、带日期前缀的归档目录、in-progress 不存在、非法状态；真实路线图检查通过 |
| OpenSpec 项目上下文指向项目规范 | `governance.test.mjs`：合格配置、上下文超限、引用路径失效、缺少产出物规则；`openspec-cn instructions proposal` 的输出包含新的 context 与 rules；真实 context 为 1431 字节，引用了 19 个路径 |
| 面向 AI 开发工具的统一入口 | `governance.test.mjs`：引用路径存在、引用不存在的路径、缺少统一验证命令；真实 `AGENTS.md` 检查通过 |
| 规范完整性检查可独立运行 | `governance.test.mjs`：多处问题一次报告、CRLF 文件解析；检查脚本只导入 `node:fs`、`node:path`、`node:url` 和 `yaml`，`yaml` 不含网络模块；在 `node --permission --allow-fs-read=<仓库>` 限制下运行通过 |

### engineering-baseline

| 需求 | 对应的测试或检查 |
|---|---|
| 统一验证命令 | `verify-steps.test.mjs`：八个步骤及其顺序、全部通过、某一步失败、信号终止；真实失败探针见第 2 节 |
| 运行时版本约束 | `bin/node-version.test.ts`：低于、等于、高于最低版本，与 `engines` 一致；真实 Node 20、16 运行结果见第 2 节 |
| 分层边界受检查 | `boundaries.test.mjs`：核心层引用接入层、循环依赖、合规样例、真实 `src/` |
| 第三方依赖许可证策略 | `licenses.test.mjs`：GPL、AGPL、LGPL、SSPL、许可证缺失、MPL 未登记、已登记的例外、例外字段不全、版本范围不匹配、OR 与 AND、复杂表达式；真实生产依赖为 0 个。用全部开发依赖树试运行时，正确识别出 `lightningcss` 为 MPL-2.0，它只是开发依赖，不随产品分发 |
| 最小 CLI 骨架 | `main.test.ts`：版本、帮助、无参数、未知命令、未知参数；安装后冒烟见第 4 节 |
| 构建产物一致性 | `dist-check.test.mjs`：源码修改后未重新构建、人工修改、多余、缺失、换行符差异、CI 模式的 Git 状态、两次构建可重复、构建前清空；真实篡改验证见第 2 节 |
| 安装清单不触发安装时构建 | `package-check.test.mjs`：误加 prepare、全部禁止脚本（含 `build`）、workspaces、binding.gyp、gypfile、入口未发布或不存在、exports/main/types、缺少 files 或 bin、非 registry 依赖来源；真实 `prepare` 探针见第 2 节 |
| 预构建产物可直接安装 | `verify:install` 的 9 个场景，见第 4 节；`install-harness.test.mjs` 覆盖辅助函数 |
| 跨平台持续集成配置 | 用 `yaml` 解析 `.github/workflows/ci.yml`：矩阵 3 个系统 × 2 个 Node 版本，共 6 个组合，`fail-fast: false`，步骤为 `npm ci`、`npm run verify`、`git diff --exit-code`、`npm run verify:install`。**远程 CI 尚未运行** |

结论：两份 spec 的每条需求都有对应的测试或真实检查，没有未覆盖的需求。跨平台 CI 这一条只验证了配置，尚未实际运行。

## 6. 未验证项

| 项目 | 原因 | 影响 |
|---|---|---|
| 远程 CI（Linux、Windows、macOS 以及 Node 24） | 仓库还没有提交，也没有推送授权 | 跨平台兼容只在本机 macOS 和 Node 22 上验证过；Windows 上的 `PATH` 最小化、`.cmd` 调用和换行符处理都未经实测 |
| Node 24 | 本机没有安装 | `engines` 允许 Node 24，但没有实际运行过 |
| npm 11 下的 Git 安装行为 | 拉取 npm@11 时网络超时（EIDLETIMEOUT） | 渠道 A 不依赖这一行为，影响很小 |
| 真实公网 Git 地址安装 | 仓库还没有公网地址 | 只验证了 `git+file://`，`git+https://` 的鉴权和网络行为未验证 |
| CI 严格模式下的通过路径 | 需要先有 Git 提交 | 只验证了失败路径（未跟踪时报错） |

## 7. 证据文件

- `evidence/verify-install.log`：最终一次 `verify:install` 的完整输出。
- `evidence/verify-install.json`：结构化结果，包含运行环境和每个场景的细节。
