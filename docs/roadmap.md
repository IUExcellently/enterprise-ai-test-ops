# 产品路线图

本路线图由 OpenSpec 驱动。表格中的"状态"必须与 OpenSpec 实际状态一致，由 `npm run check:governance` 检查：`in-progress` 表示 `openspec/changes/<name>/` 存在，`archived` 表示已归档，`planned` 表示尚未创建。

只有状态为 `archived` 且验证记录齐全的 Change 才代表已交付的能力。

## Change 列表

| Change | 状态 | 依赖 | 目标版本 | 说明 |
|---|---|---|---|---|
| establish-project-foundation | archived | - | v0.1 | 项目级规范、ADR、路线图、工程基线、最小 CLI、Git 安装冒烟验证 |
| define-core-test-asset-model | archived | establish-project-foundation | v0.1 | 需求、验收标准、用例、执行记录、证据、缺陷、门禁策略的 Schema 与稳定 ID |
| add-demo-target-app | archived | establish-project-foundation | v0.1 | 示例企业应用与可开关的预埋缺陷、已知缺陷清单、基准自检 |
| add-playwright-execution-and-evidence | archived | define-core-test-asset-model, add-demo-target-app | v0.1 | Playwright 执行适配器、自定义 Reporter、不可变证据目录与脱敏 |
| add-quality-gate-and-reports | archived | add-playwright-execution-and-evidence | v0.1 | 确定性门禁、例外放行记录、HTML/Markdown/JSON/JUnit 报告、基于真实失败执行记录的最小缺陷报告 |
| add-cli-and-install-lifecycle | archived | add-quality-gate-and-reports | v0.1 | 完整 CLI 契约与安装、升级、修复、诊断、卸载、回滚 |
| add-agent-skills-and-tool-adapters | in-progress | add-cli-and-install-lifecycle | v0.1 | 通用 Skill 与 Claude Code、Codex、Kiro、Qoder 适配及实测记录 |
| run-v0-1-rc-pilot | in-progress | add-agent-skills-and-tool-adapters | v0.1 | 在独立于本仓库的测试应用上做 RC 试点：干净环境安装、初始化、执行、证据、缺陷报告、门禁、修复后回归、用户配置不被破坏 |
| add-ai-case-generation-and-traceability | in-progress | add-agent-skills-and-tool-adapters | v0.2 | 需求到用例和脚本的生成、草稿审核、追溯查询 |
| add-defect-triage-and-regression | planned | add-ai-case-generation-and-traceability | v0.2 | AI 缺陷分析、失败分类、有限次复现、智能去重、基于变更的回归范围（v0.1 的最小缺陷报告不在此处） |
| add-visual-and-responsive-testing | in-progress | add-playwright-execution-and-evidence | v0.2 | 视觉回归、响应式布局检查、设备与浏览器矩阵 |
| add-figma-design-fidelity | planned | add-visual-and-responsive-testing | v0.3 | Figma 节点与页面元素、计算样式的比对 |
| add-uat-workflow-and-manual-signoff | planned | add-ai-case-generation-and-traceability | v0.3 | UAT 业务场景、人工验收流程与签字记录 |
| add-multica-and-notification-integrations | planned | add-defect-triage-and-regression | v0.3 | Multica 任务与缺陷同步、飞书通知、CI 模板 |
| add-mobile-device-testing | planned | add-visual-and-responsive-testing | v0.4 | Appium 接入、模拟器与真机测试 |
| add-enterprise-and-offline-distribution | planned | add-cli-and-install-lifecycle | v0.4 | 正式分发渠道 D：CI 构建与质量门禁、预构建 tarball、GitHub Release 与企业制品仓库、版本固定、SHA-256 与发布清单、第三方依赖与许可证声明、供应链安全、升级与回滚、企业内网与离线安装（含运行时依赖、浏览器、系统依赖） |

后续 Change 的名称和拆分会在进入时根据实际情况调整，调整后同步更新本表。

## 版本完成定义

### v0.1：最小可用闭环

在示例应用上真实跑通以下流程，并保存验证证据：

1. 通过 Git 地址完成授权安装，`testops doctor` 报告环境可用。
2. 至少一个真实 AI 工具能识别并调用本项目的 Skill。
3. 用结构化用例驱动 Playwright 脚本执行，每条用例都有执行记录和证据。
4. 预埋缺陷被发现，生成含复现步骤、预期、实际和证据的缺陷报告。
5. 质量门禁拦截不满足规则的结果；修复后重新执行，门禁通过。
6. 不依赖任何 AI 模型时，执行、报告、门禁仍可独立运行。
7. 在 macOS、Linux、Windows 上，以 Node.js 22 与 24 运行统一验证与安装验证，有真实执行记录（远程 CI 或等效的真实环境）；没有证据的平台不声明支持。
8. `run-v0-1-rc-pilot` 在独立于本仓库的测试应用上完成试点验收。

第 4 条的缺陷报告指最小缺陷报告：由确定性程序根据真实失败的执行记录生成，记录关联需求与用例、环境、执行版本、前置条件、复现步骤、预期、实际、失败状态、证据和初步分类；未做重复复现或根因确认时如实标注。AI 缺陷分析、智能去重、自动复现和回归范围分析属于 v0.2。

### v0.2 至 v0.4

在 v0.1 交付后细化，每个版本的完成定义必须可实际验证。

## 已知问题与技术债务

- TypeScript 锁定在 6.0.x：`typescript-eslint` 8.75 尚不支持 TypeScript 7。升级条件是其 peer 依赖范围覆盖 7.x。
- `skills` CLI 1.10.1 要求 Node 22.20.0 以上，本机开发环境为 22.18.0。在 `add-agent-skills-and-tool-adapters` 中处理。
- CI 配置 `.github/workflows/ci.yml` 暂未推送到远程仓库：推送用的 GitHub Token 缺少 `workflow` 权限，经用户决定暂不推送该文件，文件只保留在维护者本地。因此 `engineering-baseline` 中的"跨平台持续集成配置"需求在远程仓库中暂未满足，远程 CI 从未运行，跨平台兼容只在本机 macOS 和 Node 22 上验证过。Token 具备 `workflow` 权限后单独提交该文件。
- npm 10 在 `npm install -g git+<地址>` 时不会为 `prepare` 安装开发依赖（本机复现，见 ADR-0003）。当前通过渠道 A（`dist/` 入库）解决，正式渠道 D 在 `add-enterprise-and-offline-distribution` 中实现。
- 渠道 A 当前只验证了"无需编译""无需开发依赖"两种场景；"企业内网""完全离线"两种场景在引入运行时依赖和浏览器后需要重新设计，尚未声明支持。
- npm 11 下的 Git 安装行为；2026-12-09 已在本机 macOS 上用 Node 24.23.0（npm 11.21.3）官方二进制通过 `npm run verify` 与 `npm run verify:install`（见 `add-demo-target-app` 的 `verification.md`），其他平台未验证。
- 真实远程安装：2026-12-09 从 GitHub 按 Commit 安装成功（见 `add-demo-target-app` 的 `baseline-review.md`），但 npm 使用了本机的 SSH 凭证；没有 SSH 凭证时能否回退到 HTTPS 未验证，在 `add-cli-and-install-lifecycle` 中处理。
- 自 `define-core-test-asset-model` 起有 7 个运行时依赖包，Git 安装需要访问 npm registry 或镜像。Git 安装时 `package-lock.json` 对安装方不生效，直接依赖已精确锁定，但 `ajv` 的 4 个传递依赖按版本范围解析；在 `add-enterprise-and-offline-distribution` 中用 `npm-shrinkwrap.json` 或预打包处理（ADR-0007）。
- 资产中的批准记录是文件里的声明，不等同于身份认证；签名或提交者核对尚未设计（ADR-0008）。
- 示例应用测试资产由 AI 编写，审核状态为 `in-review`，需要人类维护者批准后才能作为正式运行的依据；在此之前只能用于探索性运行。
- 执行隔离：`testops run` 在独立进程组中执行、有整体超时，但不是代码沙箱，不拦截浏览器请求、不限制脚本访问网络和文件系统。容器或虚拟机隔离需要容器运行时，本机没有，尚未实现（ADR-0009）。
- `testops run` 只验证了 Playwright 1.65.2、`.mjs` 配置；macOS 已实测 Chromium、Firefox、WebKit 的交互遮挡对照。TypeScript 配置和真实移动设备仍须专门验证。
- 证据没有体积上限、保留周期和清理命令。
