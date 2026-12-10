# AI TestOps 开发接续点

先读 AGENTS.md，运行 `git status -sb`、`git log -1 --oneline` 和 `openspec-cn list --json`。本页不授予真实执行、访问或发布权限。

## 当前基线

- 2026-12-10，本地与 GitHub main 回读均为 `9f1a5647b87423a0fb898e7cb2cf91a06c1bb797`。Web 正式执行使用独立本地分支 `local/v02-web-formal-20261210`，增量以实际 Git 为准。
- 现行源码仍是 `0.2.0-alpha.3`。已冻结的 alpha.3 来自 `821ed699cba8ad78be0af4a0f87180c40f4a32b5`，SHA-256 `0efbe651bed51204d138da98576cae5aa03a20f2059b134c435b9d9c55e38bee`；不得用新增源码覆盖该同版本制品。Alpha.4 候选等正式 Web 真实验收后单独准备。

## 已完成，不重跑已消费的授权

- [API Plan v1](../openspec/changes/archive/2026-12-10-add-declarative-api-plans/verification.md)：仅本机合成 GET，支持正式记录、证据、门禁及回归。独立图书馆的 [Qoder 生成和获批三轮](../openspec/changes/archive/2026-12-10-add-declarative-api-plans/verification-qoder-independent.md) 已完成，成功、阻断、恢复；不表示宿主主动发现 Skill 或支持真实 API。
- [Web 预审](../openspec/changes/archive/2026-12-10-add-web-plan-review/verification.md)：固定原始计划、目标、视口、操作及拟采证据；零请求、无浏览器运行。不能作授权或放行依据。
- 本地证据保留锁已验证。它不是组织级受信账本，不包含解锁、归档或删除。原合成证据未改。

## 正式 Web 主线

通过 `add-declarative-web-execution` 推进受限合成 Web 的分层审核、正式执行、文件证据和门禁；先做独立无副作用的验证，再提供准确目标、计划与审核摘要、资产版本、允许操作、三轮和截图策略供用户审批。还未批准本轮真实浏览器 Web；旧 UI 草案禁止复用授权。合成验证不替代真实企业 SIT/UAT，路由和浏览器上下文不等于沙箱。

并行设计非破坏性归档和独立恢复；禁止删除真实证据。当前不启用后台定时器，不另外消费模型额度，不推送或发版。v0.1 外部兼容性阻塞不阻止这条主线。

本地新增 `web-formal-review` 及可信合成页面观察器、固定模板、轮次材料匹配与本机防重放原语，逐视口取证规则已离线验证。正式入口仍关闭：下一步让可信编排者证明审批来源、持有并验证合成夹具监听，然后把同一批准轮次交给既有 RunStore/TestRun/门禁。待接线完成再提交真实 Web 三轮材料，不把摘要或模拟观测当许可或实跑。

最新进度：受监督 Web 内部入口已接既有 RunStore/TestRun、按视口实收证据和门禁记录，静态与模拟校验通过，公开 CLI 仍无执行入口。首轮合成资产保留草稿等人工审核，不登记模拟人工批准；审核后另行锁定执行范围和采证权限。未真实运行，Alpha.4 仍不具备开封条件。
