# AI TestOps 开发接续点

本页记录实际交付状态，不替代 OpenSpec 验收，也不授予任何执行、发布或访问权限。恢复时先读 \`AGENTS.md\`、运行 \`git status -sb\`、\`git log -1 --oneline\`、\`openspec-cn list --json\`，再核对当前 Change 的 tasks 与 verification，确认相同范围没有重复执行。不要恢复“运行旧业务操作”的指令，除非当前处于已审核可执行状态且实际授权仍覆盖对应动作。

## 基线与候选制品

- 本轮 GitHub 主线实测为 \`b5fb695fbaa401cef28c8e6f69a8fafa3e3b0d4e\`；开发分支 \`local/v02-declarative-api-20261210\` 源码的最新提交以 Git 为准。源码版本仍为 \`0.2.0-alpha.3\`，**不是把新代码重打成同版本制品**；下一可分发制品单独升版、核验摘要。
- 冻结 v0.1 制品为 \`0.1.0-alpha.2\`，SHA-256 \`67765894ae5edf7741c7777ab6d5f06a505b94bf7f5660e1009c54088011d3d5\`。现有 v0.2 本地 \`0.2.0-alpha.3\` tarball 对应源提交 \`821ed699cba8ad78be0af4a0f87180c40f4a32b5\`，SHA-256 \`0efbe651bed51204d138da98576cae5aa03a20f2059b134c435b9d9c55e38bee\`；不继承为本分支制品测试。
- 预约原稿的已知库存故障正式回归已完成，见对应 [OpenSpec 验证](../openspec/changes/add-ai-case-generation-and-traceability/verification-qoder-novel.md)。人工审核仅覆盖那次三轮，不复用。原正式失败证据未改、该能力不需重建。

## 当前优先级与恢复条件

| 顺序 | 可继续的本地工作 | 边界 |
| --- | --- | --- |
| 1 | 在 \`add-declarative-api-plans\` 下接入正式记录、必要附件完整性、确定性门禁及单用例回归 | 本轮已接正式流程，只限本机静态 GET，不倒灌为历史正式运行；公开计划 v1 契约随包可读；下一步独立合成应用与宿主实证，须人工批准 |
| 2 | 准备另一项独立合成 API / Web 针对宿主的正式验收；完善审核复用及任务恢复 | 会议室是手写合成工程对照，不能计为模型成绩；不得提前给宿主故障答案 |
| 3 | 推进证据治理、安全隔离；保留 [Web 静态复审](web-pilot-review.md) 的未决条件 | 注入风险防护、浏览器路由限制或独立进程均不等于经过验证的隔离；旧 UI 草案尚未授权执行 |

## 阻塞与权限

- v0.1 Windows 普通用户原生复验、Linux Chromium 下载 403、正式 HTTPS 同制品冷安装独立阻塞，不阻止 v0.2 开发。不要自行唤醒、重试不变的失败条件或发布。
- 当前可用 Mac、Node 22、npm、OpenSpec、Playwright 与本机 Chromium；Qoder CLI 在机，不代表已完成新会话的模型验收。本轮未调用宿主模型，未把开发子代理当产品验证。未验证容器级隔离或企业环境。
- 可继续本地工程研发、独立合成验证及本地提交。正式推送、主线合并、发布、额外模型费用、真实环境或旧 UI 执行都需要当前适用的授权。
