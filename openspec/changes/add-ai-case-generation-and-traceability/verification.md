# 验证记录：需求追溯首切片

- 定向测试 6 项通过，包括固定与最新版本引用、未审核状态、资产缺口、不可信文档和 CLI 错误输出。
- TypeScript、ESLint、OpenSpec 严格校验通过；真实 `node bin/testops.js trace <独立资产目录> --json` 输出 1 个需求、3 条验收标准、3 条用例。
- 未执行：从任意原始文档自动生成新可执行脚本、正式审批、跨工具完整端到端验收。因此保留本变更，不归档。

## 综合验证

- 用编译后的 `testops draft` 对同一合成提纲分别预演（未写入）与实际生成。两次均报告 1 需求、4 标准、3 用例，保留 1 条未覆盖标准；真实 trace 标明 3 个用例为 draft，未覆盖项为一字符下界。
- 首次综合验证发现两份集成测试所在层级错误，移动到 CLI 层并保持原断言后，`npm run verify` 8/8、32 个文件 426 个用例全通过。
- 5 项活跃 OpenSpec 均严格通过；隔离安装 10/10，发布包 68 个文件，未改用户全局环境。

### 2026-12-10 合成项目审核交接切片
macOS、Node 22.22.3、本地开发工作树构建，用独立临时合成目录执行 `node <checkout>/bin/testops.js review-bundle review.json --json`。固定样例计划连续两次均退出 0，摘要为 `a7d8a6e195036c4e05639a727d6f475a5c92a8fef0c212dcd0820aa4f34a141f`。无 plan.json 的 script-only 合成目录在显式选择原始需求但文件缺失时退出 1；提供原文后正常，输出不含原文或脚本正文，状态 not-granted / not-performed；原文替换为链接时退出 1。3 项 Vitest、定向 ESLint、TypeScript 和严格 OpenSpec 校验通过。本次不验证模型发现、测试执行、跨平台行为或发布包；不作为 v0.1 或正式分发的验收证据。

### 2026-12-10 File First 任务检查点
macOS、Node 22、本地同源临时构建，通过真实 bin/testops.js 在独立合成目录分进程执行：prepare 创建返回 0；再次 prepare 返回 1 且不覆盖；resume 返回 0、状态为待人工复核；修改 requirements.md 后 resume 返回 1 / snapshot-mismatch。不是发布包、真实宿主智能体或企业业务验收，不代表实现完整任务编排。

### 可信桥接的工程集成

Mac ARM64 上由 AI TestOps 正式命令启动仓库维护者手写的无害合成 HTTP 夹具，实际得到正常/故障/恢复退出 0/1/0；正式门禁分别通过/阻断/通过。故障产生候选缺陷，校验结构化附件与实际数据，恢复对照为 observed-recovery，原始失败附件逐字节不变。错误摘要或审核后的原稿变化在配置加载前拒绝，产生零请求。合成接口的额外字段不进入附件。不是 Qoder 原稿新一轮执行，不据此声称 API 自主闭环完成。
