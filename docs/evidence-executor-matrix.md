# 正式证据执行器矩阵

审查基线：`ef717e39b97101cdcffb4eab03858cd4a3ec0ef8`。此表是源代码审查与历史清单核对，不是新业务运行、放行或全系统沙箱认证。

| 入口 | 生成与临时存储 | 正式入库与结论 |
| --- | --- | --- |
| 可信脚本 run | 通过 Playwright Test 包装配置加载受审脚本，Reporter、脚本及框架本身均可能产物。 | 由转换器和 RunStore 接纳；批准执行代码不等于批准采集任意证据，不应用作严格证据模式的替代入口。 |
| 审核 API 脚本 | 共享 Test 执行路径；正式校验要求已审核 API 观测。 | 观测存在不等于没有其他产物；不能从目标是 API 推断从未写其他文件。 |
| 声明式 API | executeDeclarative 校验计划，组装适配器后调用共用 execute，仍走 Test 包装器。 | 核验绑定与观测不构成源头采集证明；不能继承固定 Web 的结论。 |
| 固定声明式 Web | runSupervisedWeb 启用绑定的专用工作器；不同于通用 Test 包装器。独立工作目录、结果及浏览器临时目录；按状态、类型、路径和目录枚举核对。 | restrictWebResult 与 Web 专用字节校验参与准入；额外输出或文件阻断。限受审场景，不证明任意浏览器缓存或任意脚本受隔离。 |
| 多页面声明式 Web | web-scenario-formal-run 调用独立 observer；不能用固定表单通过记录代替。 | 显式绑定配置、步骤和附件，经 storeEvidence 专用校验；恢复、归档关联不能代替源头验证。 |
| Excel 映射正式表格 | 历史路径采用 Test；本基线的正式表格路径在加载 Playwright 配置前主动拒绝。 | 不因两个视口的业务断言通过而撤销证据阻断。新路径应独立验证，不能复用旧批准或借通用入口绕过。 |
| 表格导出、报告、质量门禁、归档与恢复 | 属于读取、判定、交付，不是原始观测生产者。 | 输出应引用已有记录，保留缺失、阻断或未执行；导出成功、摘要一致或成功恢复都不能把证据异常改判为通过。 |
| Chrome 探索、MCP、独立 UI 工程检查及未来适配器 | 探索、页面抽取及视觉对照可能产生副本；不属于本次正式表格运行。 | 不得直接升级为正式证据。新增入口需先验证生产者、授权类型、暂存边界、准入与阻断。 |

**实现定位：** `src/interfaces/cli/run.ts`（executeDeclarative、runSupervisedWeb、execute），`src/core/run/web-evidence-policy.ts`，`src/interfaces/cli/web-scenario-formal-run.ts`，`src/adapters/playwright/web-scenario-observer.ts`，`src/adapters/fs-run-store/store.ts`，`src/core/table-results/index.ts`，`docs/chrome-exploration.md`。RunStore 对普通文件、真实路径、大小预算、复制及摘要的检查在入库阶段发生；即使最终未入库，也不能据此证明源头没有生成或落盘。

## 历史正常轮：事实与未知

对 run-01m9hhgee29c094wqmsxqmhdwv 仅以原有 SHA-256 清单只读复核，9/9 相符：运行记录 1、快照 2、执行记录 2、证据元数据 2、批准的结构化观测文件 2。未读取任何未经批准的附件内容、未修改历史目录、未复跑。清单证明所列文件未漂移，不证明历史临时目录从未出现其他内容。

旧路径把未计划测试 ID、stdout/stderr、Reporter 拒绝计数、非法或重复附件角色/路径以及临时目录盘点异常合并为一个阻断原因（见上述 run.ts 的 deniedTableEvidence）。历史记录不足以区分触发项，不能认定异常就是截图、Trace 或 error-context，也不能确认一个具体额外文件曾落盘或进入正式证据。独立失败替身暴露的 Playwright 默认诊断行为只解释风险，不是本次正常轮根因的直接证据。原业务观察与正式阻断均应保留；后续工程修复须分别验证生成、暂存、入库、报告与门禁。
