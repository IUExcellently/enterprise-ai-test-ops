# Alpha.5 四主线：Web 探索、端口隔离、正式功能和三视口 UI

实际开发基线是 `f3acc8fed6db63759838a5a0b7f68a8dba1553f3`（不是附件中的旧提交）。五位 GPT‑6.2 Astra 子代理分别承担 A1–A4、A5、B、C、D；主线程接 CLI、包、联合报告、规范和最终复验。所有目标、工程审批和证据均为本机合成；没有调用 Qoder 或真实宿主模型验收。

| 编号 | 状态和实际位置 | 尚未验证的边界 |
|---|---|---|
| A1 | 已实现固定合成共享控件处理。[`explorer-widget-inventory.ts`](../src/adapters/playwright/explorer-widget-inventory.ts) 区分可访问性库存与实际获准交互，保留已有原生处理器。 | 非任意组件、定位器或脚本执行。 |
| A2 | 已真实浏览器验证 `access-form` 日期、原生多选增删、搜索聚焦和离焦、校验及原有联动。[`unified-native-form.ts`](../src/interfaces/mcp/unified-native-form.ts) 复用固定能力。 | 无服务端真实校验、自动保存和业务提交。 |
| A3 | 已真实浏览器验证状态回退和去重。[`unified-explorer-tools.ts`](../src/interfaces/mcp/unified-explorer-tools.ts) 显示父子下钻、Tab 同级关系和未探索候选，不保存票据。 | 不把候选数当作完整项目覆盖，无重新授权的浏览器恢复。 |
| A4 | 部分实现。[`unified-semantic-navigation.ts`](../src/interfaces/mcp/unified-semantic-navigation.ts) 在两种不同固定 DOM 结构实际完成两层菜单、详情、Tab、Dialog/抽屉式界面及返回；提交无票据。 | 未验证所有组件形态、悬停、多种真实框架组件库。 |
| A5 | 部分实现、真实浏览器直连仍阻断。[`owned-http-boundary.ts`](../src/adapters/playwright/owned-http-boundary.ts) 从独立受系统策略限制的 Node 读自有合成端口，两个尝试中只交付一次，禁止端口收到零请求。[`owned-chrome-http-boundary.ts`](../src/adapters/playwright/owned-chrome-http-boundary.ts) 保留 Chromium 沙箱，在创建页面阶段闭合，两个服务均零命中。 | 无 Chrome HTTP 成功实证、无强制文件访问边界、DNS/HTTPS/真实认证与企业目标未开放。 |
| B1 | 已在同一个 V6 协议扩展人员搜索 typed 断言。[`bounded-v6.ts`](../src/core/project-explorer/bounded-v6.ts) 有受审核能力目录，旧版签审和结果仍保留。 | 仅固定包内目标和独立钉扎素材，不允许任意目标、任意输入或计划自报能力。 |
| B2 | 已在真实原生运行核对指定输入值、结果数量和顺序。[`reviewed-dispatch.ts`](../src/adapters/playwright/reviewed-dispatch.ts) 重用前置状态、签审、许可和独立证据。 | 多级菜单、Tab、弹层等新增工程动作尚未全部进入正式执行。 |
| B3 | 同一 V6 执行器已有人员、课程和会议室预约运行验证，无第二套专项执行器。 | 工单不在本轮正式业务批次，没有真实企业运行。 |
| C1 | 已提供公开 `ai-testops/reviewed-host` SDK，实际托管者可持独立重建的审核活对象启动私有前台服务，消费者不能注册。[`reviewed-host-operations.ts`](../src/interfaces/service/reviewed-host-operations.ts) 提供固定入口。 | 不支持从普通配置或项目 JSON 自行建立审签信任。 |
| C2 | 部分实现，独立配置摘要与快照的暂存、选择旧版本、只读部署元数据及优雅停止。 | 无真实跨 UID 权限、宿主服务安装、权限变更或生产部署。 |
| C3 | 已接 `reviewed-batch handoff-report`，[完整签名行集及人工补登](../src/interfaces/service/reviewed-batch-reconciliation.ts) 与原报告独立展示；未知不重跑。六阶段专用子进程测试验证。 | 不声称清理了活跃 Chrome 的整棵进程树或修复历史账本。 |
| D1 | 部分实现。[`static-content.ts`](../src/core/ui-reference/static-content.ts) 从有限清单生成惰性参考，真实禁 IP Chrome 渲染并保留原件及文档摘要；草案未映射。 | 无任意用户静态工程、外部资源、自定义字体或脚本执行。 |
| D2 | 已在真实 Chrome 验证计算样式与几何，包括三类实际 CSS 视口。[`ui-fidelity-lab.ts`](../src/adapters/playwright/ui-fidelity-lab.ts)。 | 不声称所有复杂 CSS、浏览器或真实设备已验证。 |
| D3 | 已验证有限可访问角色和稳定语义位置的映射及独立审批，处理未匹配；按指标比较。 | 静态和 Figma 转换草案不自动批准映射，复杂跨框架重复组件未验。 |
| D4 | 三类视口的实际布局对照；区分溢出、文字裁剪、超出视口和元素命中遮挡。 | 没有验收全部响应式异常或真机。 |
| D5 | 本轮另行批准的固定组件内存截图、像素及局部差异矩形；不写图片或差异图。 | 未覆盖整页像素归一化、动态排除、跨字体或跨 DPR；不产生正式截图证据。 |
| D6 | 部分实现，[`joint-report.ts`](../src/core/ui-reference/joint-report.ts) 关联分别固化的两份报告，独立验签后按工作簿/HTML/CSV/JSON 联读差异和候选缺陷。 | 非同一正式联合 Run，不生成 UI 正式门禁、不改变既有业务门禁。 |
| D7 | 已用合成 Figma 节点转为统一 UI 参考草案，[转换器](../src/core/ui-reference/figma-offline.ts) 明确记录未解析变量和不可比坐标。 | 真实 Figma MCP/OAuth、图像、跨复杂实例自动映射仍待验。 |

### 不可混淆的集成边界

业务执行使用真实 Chromium、具独立工程签署与原生 RunStore；UI 使用独立审批的参考及真实 Chromium 工程观察。两者只在报告层联读，不是同一个待测应用、正式批次或原生 Run。网络探针专用自有回环且与上述两类执行独立。全部生产及真实目标模式继续关闭，无自动推送或对账重放。

下一轮优先解决保留原生 Chrome 沙箱的端到端可信中介与文件隔离，并为 UI 正式执行建立独立准入及原生观测证据。真实账号、外部传输和真实设计文件仍需另行授权。

### 实装 UI 工程结果

临时开发包 SHA-256：`799a1e8286c72998a517005575961b263dec8a36d41c1e6409e9dcbf036d4283`。实际从锁定的本机缓存安装，由独立工程身份对各视口的参考签名，完成全部九次 _参考对照_。实际结构化报告根目录 `/private/tmp/testops-ui-fidelity-wMhGMh`。DPR 为 1，不是实体设备测试。固定比较按钮裁剪 98×42；故障差异包围矩形覆盖该裁剪，但只统计实际像素值不同的像素。

| 视口 | 正常：差异项/像素 | 故障：差异项/像素 | 恢复：差异项/像素 |
|---|---:|---:|---:|
| PC 1440×900 | 0/0 | 10/3691 | 0/0 |
| 平板 768×1024 | 0/0 | 10/3691 | 0/0 |
| 移动 390×844 | 0/0 | 19/3879 | 0/0 |

移动故障还确认 122 CSS px 横向溢出、标题裁剪以及按钮超出视口。没有看见其他元素确证遮挡，不把视口外误报为遮挡。三个故障报告 SHA-256：

- PC：`2154d51bbc1a438fd2c461b006a9eddb9d5e53245059be49b7dbea5cb313b0a9`
- 平板：`361959fc146aa9525756aab0695fc2e70beb890e956a133b49b397a127851816`
- 移动：`a782a0fbc6d01496e2d113511e1c58bdd5466427bd23a8d1b917da39da5dc241`

报告只包含结构数据、统计及裁剪内差异边界；用户单独批准的截图与差异处理仅在内存，不落盘、不上传。

### 实装 V6 人员搜索与联合报告

安装消费者提交了三次独立的 V6 工程许可，原生批准、计划、执行器和结构化证据均可回读。每轮各一份原生结构化证据，故障轮原件保持不变。

| V6 合成人员搜索 | 原生 Run | 断言 | 原生业务门禁 |
|---|---|---:|---|
| 正常 | `run-01m9pzcwtdgdas6qfbqy9mjfag` | 9/9 | 通过 |
| 故障 | `run-01m9pzddb3h7rxax58n88kr1p6` | 5/9 | 阻断 |
| 恢复 | `run-01m9pzdnjh3j9xbft477esmz3j` | 9/9 | 通过 |

执行计划同一摘要 `sha256:4ab1f159f019c2bec8a83f4e1abd813651258611f22ed2141235ecee339c26c9`。本轮原生报告/记录本机目录 `/private/tmp/testops-v6-T3bC3k`。另在最终固定源码的同一 V6 执行器复验课程和会议室（两个三轮专项均通过，不将历史 V4 重计）。A 真实 Chrome 菜单和表单 5/5。C 配置及六处专用进程故障 2/2。

实装版 `joint-report` 用独立测试审核密钥，关联本轮原生故障批次和移动 UI 工程故障两份实际文件，输出 JSON、HTML、CSV、XLSX；六个工作表逐一回读。拒绝伪造签名，没有合并、修改或放行原生门禁。联合报告本机目录 `/private/tmp/testops-web7-install-g79N8p`，JSON SHA-256 `b345d622e381beebf9e88f21b4fbe3c45feebe5264c17f6d35742d0dd30e09a5`。只保留公开的工程审核公钥，不保存私钥或真实凭据。

### 整体验证

`npm run verify` 8/8；1084 项通过、79 项按环境或授权开关跳过。标准隔离安装 10/10，两项 OpenSpec 严格通过，Alpha.4 冻结包 SHA-256 读回无变化。工作区没有测试截图、报告、签名私钥或开发制品入库；没有远程发布。
