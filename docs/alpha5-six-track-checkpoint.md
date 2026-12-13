# Alpha.5 六主线接续与交付记录

基线 `14cd384ccbec404ad90cb0c44286b5abffd7a2f2`，开发版本 `0.2.0-alpha.5`。六位 GPT-6.2 Astra 分别负责 A 至 F，主线程负责产品入口、范围、OpenSpec、集成和验收。分清**工程实测、正式原生运行和真实业务外验**。本轮没有远程推送授权；未创建虚拟机、访问真实业务目标、读取真实设计稿、传输证据、调用 Qoder、运行正式业务测试或抓取截图。

## 27 项真实完成等级

| 项目 | 当前等级及入口 | 剩余验收 |
|---|---|---|
| A1 浏览器工作器协议 | 已实现受限控制帧、会话挑战、固定目标、限额及阻断，`src/adapters/browser-worker/index.ts` | 执行结果、资源交付及真实环境证明尚未接全 |
| A2 宿主适配 | `product-review worker --probe` 实际连接固定诊断子进程；状态、拒绝、取消工程通过 | 不是执行器；正式 RunStore 未交给独立工作器 |
| A3 Linux 工作器 | 诊断源码和内核控制位合成验证 | 未在 ARM64/x64 专用 Linux 实机执行；没有隔离 Chromium 制品 |
| A4 正式 UI 与联合矩阵 | **环境阻塞**：本轮新增正式 UI 0，累计完成联合 0/15；设计预检 15/15、此前正式业务单侧 1/15 | 专用工作器实际隔离准入，再独立批准首个正式 UI 及其后的扩展矩阵 |
| B1 OpenAPI | 本地 JSON/YAML 3.0/3.1 待审导入；`product-review openapi`、`src/core/generation/openapi-draft-import.ts`；输出原文摘要/版本/操作定位/待审 TestCase | 不取远端引用；完整 Server、媒体类型、Schema、鉴权元数据和只读审批登记未做完 |
| B2 接口测试设计 | 原生草稿及文档驱动的必填缺失、错误类型和数值上下界设计；安装包内现有 Explorer Skill 增量 | 不宣称覆盖完整语义、业务预期、自主模型发现或调用 |
| B3 受控 HTTP | `src/adapters/http-api/synthetic-data-workflow.ts` 两种内置、自建回环 HTTP 合成目录 | 不支持任意地址、真实接口、通用 TLS/目标授权或业务写入 |
| B4 多步依赖 | 两步列表/详情，受限提取与下一步参数传递，依赖不满足停止 | 非通用工作流编排和任意模板 |
| B5 数据驱动 | 两个目录，各四条边界数据，正常/故障/恢复分别记录；六次合计 36 个回环请求，服务关闭 | 未接任意 Excel/CSV 数据集执行和正式行级许可 |
| B6 API 正式证据 | 本轮只有工程实测，无新正式 Run/Evidence/四格式门禁 | 复用现有原生链路接入后，另批实际运行，旧 API Run 不重跑 |
| C1 安全设计 Skill | 现有 Explorer 可分流至 `product-review defensive-design`；14 类目录，7 类专用人工卡 | 宿主新会话自主调用未验 |
| C2 参数绑定及输出编码 | `src/core/defensive-review/control-design-cards.ts` 离线人工复核方法；不产生探测代码 | 不能据设计断言目标安全 |
| C3 认证、权限、数据隔离 | `product-review defensive-samples` 核对匿名、过期、角色拒绝、跨租户和本租户合成样本 | 不是实际账号或业务服务器运行 |
| C4 敏感信息及错误响应 | 离线样本核对固定无害标记与公开形状；仅报告类别，不回显原值 | 非任意生产日志扫描，也不证明没有泄露 |
| C5 合成防御验证 | 仅离线防御样本、无主动探测 | 未发生目标主动测试 |
| C6 安全报告与门禁 | 输出样本匹配/不匹配/缺失，并显式标示正式未运行 | 无正式安全记录、证据或门禁 |
| D1 静态参考 | `ui-fidelity-lab static-bundle`；`src/adapters/fs-asset-source/static-reference-bundle.ts` V2 本机多文件真实字节核验 | SVG/字体只核验，不执行或渲染 |
| D2 Figma 转换 | `src/core/ui-reference/figma-mapping.ts` 可由 `ui-fidelity-lab figma-map` 消费；离线合成设计实例、布局意图及单实色 | 无真实 MCP/OAuth 及全量变量字体保真 |
| D3 元素关联 | 设计版本、页面状态、视口及元素绑定；歧义保留，人工选择生成新待签参考 | 未通过真实 Figma 节点/真实目标 DOM 正式联测 |
| D4 像素及差异图 | `src/core/ui-reference/raster-review.ts` 离线 RGBA 对比，产生不含源画面的 PGM 掩码；未保存图像 | 截图采证策略、正式截图执行和持久化另需授权 |
| D5 多视口差异 | 结构化离线差异、缺失与不可比原因 | 无正式原生 UI 多视口报告 |
| E1 缺陷归类 | `src/core/assessment/change-impact.ts` 复用缺陷候选、必要断言、需求/证据标识；保守归类 | 严重度、合并与根因仍由人工；无本轮新正式缺陷 |
| E2 缺陷报告 | 回读历史前后证据，输出缺陷与断言标识，不泄露响应明文 | 未自动复现、不声称存在新实际修复 |
| E3 Git 影响 | `regression-impact` 读取本地两个完整提交，含增加/删除/重命名；真实 a8fad4b→14cd384 回读 54 条变更，工程映射关联 1 条、余 53 条明确未知 | 映射范围不等于完整依赖；黑盒无 Git 分析 |
| E4 回归推荐 | 关键项保留，直接/间接原因分开，未映射路径留待人工 | 不自动执行、不删关键用例 |
| E5 回归结果核验 | 对实际运行版本、状态与证据回读的接口与拒绝测试 | 还没有本轮新批准的正式故障及修复对照 Run |
| F1 UAT | `product-review uat-preview`、`src/core/uat/workflow.ts`：人工状态、问题、例外、复验、独立公钥验签；SIT 引用不自动签收 | 未有真实用户参与或签收；CLI 只预览，独立信任锚由接入方提供；不判定发布 |

## 原生验收与接续

- 已有正式 UI 历史中止 Run `run-01m9q2ahm4waaxg0bbma9c1s6q` 保持原状态，未覆盖。
- 已有 1440×900 正式业务单侧 `run-01m9q4y8fc1qwzjgv348cxxn5b` 保持 9/9、1 份结构化证据。本轮没有新增正式 Run ID、Evidence 或门禁，也不重复消费许可。
- 下一步优先把两步合成 HTTP 路径接入已有独立审批、RunStore、最小证据和四格式门禁，然后另批新运行；独立隔离环境未就绪不阻塞其他研发。
- 未正式发布；Alpha.4 冻结制品不得重新打包。实际提交以本文件所在 Git 提交及工作区状态为准。

## 消费者使用与安装实测

- `testops product-review --help` 查看工作器、OpenAPI、防御及 UAT 入口。工作器 `--probe` 的 `state: ready` 是协议子进程已就绪，不能替代 `formalReady: false`。UAT JSON 的 `businessDecision: not-signed` 是未签收，不会被工程公钥替换。
- `testops ui-fidelity-lab figma-map --help` 核对节点原件和页面结构原件摘要。映射输出是候选，不回写参考资产。MCP 接入和真实设计资产未验证。
- `testops regression-impact --help` 查看明确映射及证据读回参数。间接影响仅基于提供的映射，未匹配文件不会被汇总为无风险。
- 最后一次本地临时预构建包 SHA-256：`5c3a4d53ec576b13c3f262320debea4cd17733c7f8b11b9edc7b04306dd2b5d4`。旧依赖缓存、独立前缀、禁用安装脚本；安装后回读版本、工作器独立子进程、UAT 未签收、OpenAPI 待审和 5 条文档衍生设计，实际运行了离线 Figma 候选映射与本地 Git 回归推荐。不是冷网络安装或冻结候选发布。
- 原 Alpha.4 SHA-256 复核为 `e9867b42b822ae1a17defcdefc78b8fea6e8723fdce009d763f711c76b1d0699`，与此前一致。

## 最终工程验证

- `npm run verify` 全部 8 项通过：1,186 项测试通过、97 项按条件跳过；dist 与源码一致。
- 六个涉及的 OpenSpec Change 严格校验通过。B 主线另有独立显式开启的回环 HTTP 工程专项，不计作默认测试中的正式业务验收。
- 当前集成使用共享 TestCase、既有评估及回归读回、已安装 CLI 和现有 Skill；本轮未将六线串成同一业务的正式原生端到端运行。
