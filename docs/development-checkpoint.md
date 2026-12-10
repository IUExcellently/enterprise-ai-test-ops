# AI TestOps 开发接续点

先读 AGENTS.md，运行 `git status -sb`、`git log -1 --oneline` 和 `openspec-cn list --json`。本页不授予真实执行、访问或发布权限。

## 当前基线

- 2026-12-10，已回读 GitHub main 为 `8449d76f161aac6fa64787c1b1cdf78d0a7b8f3f`；独立本地分支 `local/v02-web-formal-20261210` 的 Web P0 复验记录在 `5eaa6bd`，后续增量以实际 Git 为准。
- 现行源码仍是 `0.2.0-alpha.3`。已冻结的 alpha.3 来自 `821ed699cba8ad78be0af4a0f87180c40f4a32b5`，SHA-256 `0efbe651bed51204d138da98576cae5aa03a20f2059b134c435b9d9c55e38bee`；不得用新增源码覆盖该同版本制品。Alpha.4 候选等待陌生 Web 自主测试及证据治理取得实际验收，尚未封存。

## 已完成，不重跑已消费的授权

- [API Plan v1](../openspec/changes/archive/2026-12-10-add-declarative-api-plans/verification.md)：仅本机合成 GET，支持正式记录、证据、门禁及回归。独立图书馆的 [Qoder 生成和获批三轮](../openspec/changes/archive/2026-12-10-add-declarative-api-plans/verification-qoder-independent.md) 已完成，成功、阻断、恢复；不表示宿主主动发现 Skill 或支持真实 API。
- [Web 预审](../openspec/changes/archive/2026-12-10-add-web-plan-review/verification.md)：固定原始计划、目标、视口、操作及拟采证据；零请求、无浏览器运行。不能作授权或放行依据。
- 本地证据保留锁已验证。它不是组织级受信账本，不包含解锁、归档或删除。原合成证据未改。

## 正式 Web 与盲测接续

- 固定合成表单已完成首次功能验证和证据 P0 修复后的独立正式复验，两视口通过／阻断／通过，6 份观测和 2 张失败截图完整，无额外诊断；旧 47 个文件指纹保持不变。见 [正式 Web 验证](../openspec/changes/add-declarative-web-execution/verification.md)。两次执行许可均已消费。
- 陌生 Web 优先复用只读 `web-plan-review`、正式 TestRun、证据和门禁。先建立独立合成企业申请应用、隔离评分和条件有限的多页面计划；仅合成回环目标，默认拒绝未知证据。多页面预审不启动浏览器，不代表正式链路或已取得盲测结果。
- 非破坏性归档及恢复并行推进；合成工程验证不授予真实证据的访问或清理权限，未经批准不修改历史。未启用定时续接，不消耗额外宿主额度、不推送、不发版。v0.1 外部兼容性阻塞不妨碍本地工作。

- 多页面受信工作器已在不启监听的真实 Chromium 工程对照中驱动导航／表单／显式 303 步序及布局，观测接到已有记录转换；尚未接独立授权后的真实本机合成传输、RunStore、失败截图及正式门禁。Qoder 已批准的单次 120 秒尝试超时，仅零工具初始化，没有草案；不自动重试。

- 多页面正式接线在独立工程替身上联验：独立四轮范围和防重放、视口重新初始化、受限回环传输、RunStore、失败截图逐步绑定、证据和门禁。项目申请台四组真实盲测尚未运行。

- 在新的一次明确批准下，较小的 Qoder 提纲任务成功：11 需求／32 验收标准／6 用例，49 份草稿通过离线校验；4 项未映射用例。产物仅本机冻结，未审、无执行计划；第二阶段宿主调用及四组正式执行均未批准。
