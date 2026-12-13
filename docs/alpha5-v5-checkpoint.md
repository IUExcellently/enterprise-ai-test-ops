# Alpha.5：统一探索、人员搜索 V5 与批次消费者

基线：`b154eeeba864c38d12ad11484c5147ffc08dc369`。本轮由四个 GPT-6.2 Astra 子代理分别实现探索、V5 协议与运行、消费者/对账、UI 契约；主线程完成 CLI、合集成、制品及治理验证。属于 Mac 上固定合成工程验证，不是发版或真实项目验收。

| 编号 | 交付状态与源码 |
|---|---|
| 1 统一探索会话 | 已实现固定合成范围。[`unified-explorer-session.ts`](../src/interfaces/mcp/unified-explorer-session.ts) 复用会话、候选绑定、动作预算、关闭及失败停机。[`unified-explorer-tools.ts`](../src/interfaces/mcp/unified-explorer-tools.ts) 统一配送、课程、人员与工单；只读检查点不带票据或授权。 |
| 2 人员搜索 V5 | 已实现。[`personnel-v5.ts`](../src/core/project-explorer/personnel-v5.ts) 核验明确目标、三步操作、输入前置状态及九项必要断言；原生用例逐步绑定真实观察边，保留旧计划版本审批语义。 |
| 3 文本、数量与名单断言 | 已接入正式合成路径。[`reviewed-dispatch.ts`](../src/adapters/playwright/reviewed-dispatch.ts) 实际读取结构化值；原生运行和批次报告区分字符串、数字、名单类型，名单严格比对内容及顺序。 |
| 4 已安装消费三轮 | 同一原生人员用例与实际计划走三次独立受理，分别固定模式、E 审批和一次性许可。使用独立工程密钥，不代表用户业务审核或生产授权。 |
| 5 受控登记 | 已实现同机合成托管 SDK [`reviewed-batch-service.ts`](../src/interfaces/service/reviewed-batch-service.ts)。托管方预置验证后的资产和审核根，校验实际执行器及逐项许可；拒绝重复注册。当前无独立部署安装器。 |
| 6 公开批次提交 | 已实现 [`reviewed-batch.ts`](../src/interfaces/cli/reviewed-batch.ts)：查询、单次提交、状态和已有报告；不接收待测地址、计划或公钥。无取消后重提或断线重发。 |
| 7 强制终止与对账 | 已实现合成托管范围。[`reviewed-batch-reconciliation.ts`](../src/interfaces/service/reviewed-batch-reconciliation.ts) 重验独立给定公钥、登记、账本链头、派发边界、已消费许可及原生闭环；未知结果不重跑，可证实的未登记结束结果独立签审补登。未验证强杀活动 Chrome 的全部子进程。 |
| 8 独立账户部署 | 部分完成。[`reviewed-deployment.ts`](../src/interfaces/service/reviewed-deployment.ts) 检查服务目录与声明的不同 UID，只返回诊断。跨账户权限/IPC、正式信任根、受保护部署及服务安装、升级和卸载未验收。 |
| 9 复杂表单及下钻 | 固定夹具切片完成。[`unified-explorer-workorder.ts`](../src/interfaces/mcp/unified-explorer-workorder.ts) 实际观察工单列表、详情、面包屑和返回；核验复选联动、条件必填 Textarea、长度限制、只读数值范围和禁用日期。多选、单选组、任意动态表单、跨页面通用适配及组件库专项尚未完成。 |
| 10 UI 高保真公共契约 | 已实现 [`fidelity.ts`](../src/core/ui-reference/fidelity.ts) 及随包子路径。五类参考原件、审核签名、上下文、元素映射、证据及容差；对不匹配、歧义或缺值保守处理。没有真实 Figma 输入、自主元素匹配或正式门禁放行。 |

## 安全与外部待验

只验证软件自带的可信合成片段，Chrome 保持禁 IP；没有访问业务域名、真实账号、Figma 或宿主模型。安装过程读取的依赖仍是项目锁定的公开 npm 包。未修改任何历史运行，未解锁、自动重放、创建系统账户、改系统权限或启用永久服务。真实浏览器 HTTP、企业试点、正式跨账户部署和活动浏览器进程树故障验证继续后置。Alpha.4 是另外的冻结候选；Alpha.5 未冻结、未发布。

## 最终同源合成回读

在独立临时前缀安装本轮开发包。临时包 SHA-256 为 `edf34eeeb1a0af72f6f371b9de2482bcff572aefbc7165140fe78410e50ec640`，仅供此次复核。服务在本机工程源码侧运行，消费者取自该实装包；不是独立账户或冻结候选验证。公开 UI 模块和统一 MCP 配置也从该实装包读回。

原生资产 `tc-personnel-search`，实际 Chrome 从同一探索会话观察 `3 → 1 → 0 → 3` 人，观察原件摘要 `sha256:9032dae046e8f95eed950f02a8067a8abeeb8391b700fee1b6bdfa06ebd1c0ca`。三轮使用相同 V5 原始计划 `sha256:1402a0c6abc1b0ef6764992c9af8dce8e1115a5d0e56be4fb0a2fedc7420b201`。

| 独立批次 | 原生 Run ID | 文本、数量、名单合计 | 列表计数 | 门禁 |
|---|---|---|---|---|
| 正常 | `run-01m9pxb21z7221ephgabb9q9ea` | 9/9 | 1 / 0 / 3 | 通过 |
| 故障 | `run-01m9pxbhgarr5cak0m9y2nhs8j` | 5/9；条目数与名单各两项失败 | 3 / 3 / 3 | 阻断，生成候选缺陷 |
| 恢复 | `run-01m9pxbxt2fr5155d3f14cdc4z` | 9/9 | 1 / 0 / 3 | 通过 |

每轮独立的 RunStore 有一份白名单结构化证据，报告由同一原生结果导出 JSON／XLSX，已逐一读回。故障轮在恢复轮以后对比全部原始文件，无任何改写；重复消费者提交被拒，没产生第四个 Run。三轮本机受限原件、报告及运行记录位于 `/private/tmp/testops-v5-Uq9PuL`；无消费者凭据保留，不作为长期企业制品库。报告 SHA-256 如下：

- 正常：`05d16f4d90fe597dbf3b348ac921428ff020e6973f191930893e4b8d192a6692`
- 故障：`46e9e2bbd083d6544e245998cc975079198eca5316d40b4547a07a8be1c7979f`
- 恢复：`e758c181dec27f456872e1661fab6d42149a56c6cfe074c2c1558384c189fd46`

## 专用进程故障注入

对六个本轮新建的独立工程托管 PID 发送 SIGKILL，分别在未受理、已受理但未预留、已消费但派发未确认、派发边界已写而结果未知、原生结果完整但服务未终结、服务已终结六个边界读回。前四项不推断业务已发生，也不签发补登或重试；第五项只为 `run-01m9pxcky1h5ejx8jv4n0kb7cf` 经独立工程审核补登一次；第六项 `run-01m9pxcqt63cwdeskdjy6e2cfc` 已登记终结，拒绝重复登记。派发边界故障点在 Chrome 真正启动之前；没有强杀正在活动的 Chrome 或任何用户进程。

## 工程验证汇总

- `npm run verify` 八项通过；1070 项通过、67 项按环境或未启用开关跳过。
- 真 Chrome、旧计划、批次、消费者及 UI 契约补测：36 项通过、1 项跳过；独立实装消费者三轮集成用例和六处真实强杀对账用例另各通过 1 项。
- 隔离安装 10/10，完整核对安装制品、范围、用户配置及真实全局前缀不变；无远程 Git 推送、标签或发布。
- Project Explorer 与 UI Reference 两项 OpenSpec 严格校验通过；Alpha.4 冻结包 `SHA256SUMS` 校验通过。
