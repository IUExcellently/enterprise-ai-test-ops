# 基线审查：进入 v0.1 执行闭环前（2026-12-09）

审查对象：`main` 分支 `52c1fc6`（与 `origin/main` 一致，工作区干净，没有进行中的 Change）。只记录实际执行过的检查。

## 1. 已执行的检查

| 检查 | 结果 |
|---|---|
| `git status`、`git fetch`、`openspec-cn list --json` | 工作区干净；本地与远程一致；活动 Change 为空，已归档 2 个 |
| 已归档 Change 的验证记录 | 两个 Change 都有 `verification.md` 和 `evidence/`（安装验证日志与 JSON） |
| `npm run verify` | 退出码 0，8 个步骤通过，17 个测试文件、225 个用例通过 |
| `node scripts/verify-install.mjs` | 10 个场景全部通过（本地 Git 快照、指定 Commit、tarball、重复安装、失败无残留、无侵入） |
| 真实远程安装：`npm install -g git+https://github.com/IUExcellently/enterprise-ai-test-ops.git#52c1fc6a…`（临时前缀、临时缓存、空的用户级配置） | 退出码 0，耗时 9 秒；`testops --version` 输出 `0.0.0`；`testops validate` 对合法样例返回 `ok: true`；安装目录依赖恰好是 7 个运行时包 |
| Schema、生成类型与内嵌 Schema 一致性 | 由 `verify` 中的 `asset-codegen.test.mjs` 覆盖，通过 |
| 分层边界 | `check:boundaries` 36 个模块、87 条依赖，无违规 |
| CLI 契约 | `testops --help/--version/validate` 与 spec 一致，退出码 0/1/2 未变 |

真实远程安装的说明：npm 输出 `skipping integrity check for git dependency ssh://git@github.com/...`，说明 npm 10 对 GitHub 地址优先尝试 SSH，本机有可用的 SSH 凭证。没有 SSH 凭证的用户是否能自动回退到 HTTPS，本次没有验证，放到 `add-cli-and-install-lifecycle` 中验证。

## 2. 发现的问题与分级

### 必须在进入下一 Change 前解决

无。基线验证全部通过，没有阻塞 `add-demo-target-app` 的问题。

### 在后续 Change 中同步解决

1. **正式运行的审核状态取自任意副本**（`src/core/assets/collection.ts` 的 `checkFormalBasis`）：同一 `id + version` 只要有一份副本是 `approved` 就不报警。如果运行快照是草稿而当前文件已批准，历史运行会被当作"当时已批准"，门禁结论会随当前文件变化。快照写入由 `add-playwright-execution-and-evidence` 实现，届时改为优先使用该运行自己的快照，并在运行清单中记录当时采用的审核状态（通过 OpenSpec 修改 `asset-validation`）。
2. **v0.1 完成定义与 Change 范围不一致**：完成定义第 4 条要求生成缺陷报告，但缺陷能力只在 v0.2 的 `add-defect-triage-and-regression` 中。处理：把"基于真实失败执行记录生成最小缺陷报告"划入 `add-quality-gate-and-reports`，完整分析、去重、自动复现和回归范围仍在 v0.2。已同步路线图。
3. **缺少 v0.1 RC 独立试点**：路线图没有验证"框架不只能测试自己的示例应用"的环节。新增 `run-v0-1-rc-pilot`，依赖 `add-agent-skills-and-tool-adapters`。已同步路线图。
4. **跨平台验证证据**：远程 CI 从未运行（Token 缺少 `workflow` 权限，CI 文件只在本地，被 `.git/info/exclude` 排除）。不阻塞本地开发，但 v0.1 发布前必须有 Linux、Windows 的真实验证证据。已写入 v0.1 完成定义。本次不会提升 Token 权限，也不会推送。
5. **Node 24 / npm 11**：从未验证。在本 Change 的验证中用官方二进制在临时目录执行一次 `npm run verify` 与安装验证（结果见 `verification.md`）。

### 记录并延后

- TypeScript 6.0.x 锁定、`ajv` 传递依赖按范围解析、批准记录不是身份认证、企业内网与离线安装：维持路线图已有记录，不影响 v0.1 闭环。
- 本机 Node 为 22.18.0，低于 `skills` CLI 要求的 22.20.0：在 `add-agent-skills-and-tool-adapters` 中处理。

## 3. 对后续 Change 的约束

- 示例应用不进入安装包，不加入运行时依赖（本 Change）。
- Playwright 不得成为核心运行时依赖；执行能力从用户项目解析 Playwright，Reporter 不在运行时导入 Playwright（`add-playwright-execution-and-evidence` 设计时确认）。
- 正式运行必须把固定资产（含审核信息）原样写入运行快照，门禁使用快照中的审核状态。
