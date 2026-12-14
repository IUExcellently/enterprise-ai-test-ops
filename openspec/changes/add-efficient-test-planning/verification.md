# 核验记录

## Mac 本地专项

- 2026-12-14，Node 22.22.3，Chrome 158.0.8127.37。合成夹具走本机禁网工程路径，不使用业务数据、外部 URL、Qoder 或用户浏览器配置。
- `TESTOPS_BATCH_ENGINEERING=1 TESTOPS_RUNTIME_HINTS_FIXTURE=1 node_modules/.bin/vitest run scripts/benchmark-batch.test.ts src/adapters/runtime-structure/index.test.ts src/interfaces/cli/efficient-testing.test.ts src/adapters/source-driven/index.test.ts src/adapters/browser-worker/efficient-batch.test.ts --reporter=verbose --silent=false`：5 文件 18 项通过。
- CDP 同一工程页核对两控件的五类交互；最小化监听器、AX 及样式布局投影能区分直接监听和原生推断。没有针对真实站点收集 DOM、网络、JS 或 Source Map。
- 独立的新编译执行器在固定禁网页面实际完成 Tab 与选择操作，2/2 断言通过、0 次模型、0 浏览器请求、0 正式 Run、0 证据文件。故障与未知停步验证来自工程测试替身，不混入这个浏览器正向结果。
- 同一交接方式夹具、同版本 Chrome、1280×720、每组 12 次（正常、预埋故障、恢复各 4 次）的微基准：逐步读取结构并进行本地策略判断总耗时 598.65 ms，对照组预编排 350.59 ms，约减少 41.4%；中位数为 42.48 ms 和 27.31 ms。本地策略调用 20→0；两组故障检出均 4/4、正常与恢复误报均 0/8、符合预期均 12/12。
- 微基准排除启动和装载，比较手写同计划的逐步结构读取与预编排，不调用新语义批次适配器；新适配器已在单独工程样本验证。微基准未调用真实模型，Token 和模型延迟无数据、不是 AI 加速比，也不是缺陷盲测。
- GPT-6.3 Astra 独立只读代码审查发现的微基准口径、中位数、缓存信任边界与 Vue 未知依赖均有对应修订。缓存新增不受信标记，影响建议禁止自动跳过；Vue 不完整模板保守计入影响。GPT-6.3 Astra 并行研发未切换其他模型。

## 仍未验收

- 真实 PRD/UED 的完整解析、跨框架图谱、独立预期审签与通用脚本生成尚未端到端接通。本轮只做有界源码提示和固定合成批次。
- 浏览器工程事实不能替代独立安全隔离和正式 UI 证据。运行时投影不访问域名，不下载 Source Map，不采集真实源或流量。未开通新 Web、API、安全或 UI 正式范围。
- 未进行真实逐步 AI 模型计费与 Token 计量，不重新执行旧验收。

## 构建与安装

- `npm run build:dist` 已生成 dist；本 Change 和 `add-ai-test-benchmark` 的 OpenSpec 严格校验通过。
- `npm run verify:install` 10/10；含 Git、指定提交、预构建 tarball、重复安装及预期失败场景。预置只读取 9 个公开锁定运行时依赖，安装本身离线，并验证业务目录、用户 npm 配置和真实全局前缀不变。
- 最终工作区单独打临时包并强制离线安装，安装版从合成源码抽取 API 路径，再按文件摘要复用索引。该临时包 SHA-256：`91bea527340d007851e59e8682f6aad2f7bf6e3f9bddea95f3681dd56402f6ac`，不是冻结候选或远程发布物。
- 最终统一验证 `npm run verify` 8/8：1,315 通过、121 条件跳过，无失败。源码、构建产物及文档一并纳入本地提交。

## 第二轮：独立合成预约项目

- 基线 `0e7a9cc`。macOS 用 GPT-6.3 Astra 并行研发、独立只读审查，并生成一份单独候选计划。生成者读合成 PRD/UED 和公开项目资源；子代理继承了部分工作对话，**非隔离盲测**，也不是 Qoder/Codex 宿主自然语言主动发现。原样候选为 `examples/independent-efficiency-pilot/astra-plan.json`，5 个独立编号、26 步、17 条断言。
- 运行前重算两个原始文档及三个实际加载脚本摘要，逐项核对编号；计划摘要固定为 `sha256:59ccc70940ad1b974f8d6615aaa0da51a5a6d9210baa650124ea1cb889b2d155`。从 CLI 输出直接加载它编译的 ESM，不修改计划预期。初版工程夹具定位问题已修正为显式 select 标签及无指针落点重叠。冻结后的 Astra 候选未修改。
- Chrome 158.0.8127.37，1280×720、DPR 1，每轮新 Context。正常 **17/17**、名额故障 **13 通过 / 1 失败 / 3 未执行**（正确停步）、恢复 **17/17**。只读 API 由本机 127.0.0.1 Node 服务发出和处理，三轮各一次 GET；Chrome 接收 Playwright 中介响应，不具备真实直联能力。无外站、真实数据、正式 Run、采证文件或质量门禁放行。各回环服务和浏览器会话均关闭。
- 当次工程量测：3 文件首次索引 **200.97 ms**（含 CLI 懒加载），原字节未改时复用 3/3，**2.69 ms**；编译/原文核对 **11.97 ms**。浏览器加载之后批量动作与断言耗时：正常 **442.69 ms**，故障 **2,753.93 ms**（含未达预期的观察窗口），恢复 **408.18 ms**；同一计划常规执行模型调用为 **0**。只是一轮冷/热和工程运行量测，不是跨设备性能承诺或逐步 AI 基准；真实宿主的逐步对照、Token、盲测检出率未测。
- `TESTOPS_EFFICIENT_WEB_PROJECT=1 TESTOPS_RUNTIME_HINTS_FIXTURE=1 node_modules/.bin/vitest run scripts/efficient-web-project.test.ts src/adapters/source-driven src/adapters/runtime-structure src/adapters/browser-worker/efficient-web.test.ts src/core/generation/efficient-web.test.ts src/core/generation/efficient-web-handoff.test.ts src/interfaces/cli/efficient-testing.test.ts`：8 文件 26 项全过。53 文件回归试验首次分 3 批，单文件改变后复用 52 项，保留 53 项依赖影响。
- 独立审查要求在浏览器加载前复核真实脚本和原文、绑定当前页面路由、拒绝同一路径响应复用，并收紧工程与正式口径。已修复并验证单请求试点；另行授权、每步签署时间窗、独立隔离、通用 CDP 资源、正式 API/UI 与门禁接线仍未验收。别名影响建议偏保守，不会用来排除回归。
- 安装版临时包离线核对：3/3 源码复用、17 条断言、2 份原文、不可转换计划交接阻断，与源码版摘要一致。临时包 SHA-256 `42968b27db505d7f765f15b94336f55479d16cb7c2316b3d21ca1751a745f8ef`；未发布、未替换冻结候选。
- 本轮统一验证 8/8：1,330 通过、122 条件跳过；dist 312 文件一致；两个相关 OpenSpec 变更严格校验通过。

## 第三轮：V2 完整送审、复选框和资产复用

- 基线 `85b7435`。GPT-6.3 Astra 并行开发，独立审查发现基础响应观察可能复用同一轮的提前预加载 GET。收紧为紧邻点击的有界观察窗口；拒绝提前、重复、跨框架、不同源、重定向、不符方法或状态不一致。真实 Chrome 负对照实际产生一次提前 GET，计划在导航步骤即停止，后续点击和状态桥均未执行。时序窗口只能排除提前/迟到，不证明点击与同窗口请求因果；受信宿主仍须约束后台活动。
- 预约项目原样计划仍为 `sha256:59ccc70940ad1b974f8d6615aaa0da51a5a6d9210baa650124ea1cb889b2d155`。旧交接继续阻断；V2 保留 26 个步骤、17 条独立断言、原件与范围摘要，仍不授予运行、采证或正式门禁。正常/恢复均 17/17；故障 13 通过、1 明确失败、3 未执行。每轮只通过 Node 固定回环服务做一次 GET，Chrome 禁网，由受控中介供给应答。
- 新开独立合成偏好弹窗。正常及恢复时 12 步完整通过，勾选、取消、限定 Escape 和可见性正确；故障时第 6 步失败，后 6 步不运行。关闭后实测按钮宽 144、高 44 CSS px、字号 16px；独立 UED 宽度匹配，故障态不进行后续 UI 观察。UED 几何原件也可进入 V2 预审，严格核对目标、视口与来源，不得伪称真实 Figma 或正式 UI。
- 同源 TSX 由本地受限 JSX 工厂在真实禁网 Chrome 渲染；CDP 结构与直接 click 按稳定键关联到静态方法候选。不是完整 React 生产宿主，不证明任意委托的函数来源。重复及不匹配保持未知。
- 一次工程对照中，预约同进程首次索引约 222.62 ms、已有快照复用 3/3 约 2.24 ms（首次含加载），正常/恢复的浏览器动作与断言约 385/368 ms；故障约 2,737 ms，含有限等待。常规执行 0 次模型。未取得真实 Qoder/Codex 主动选择、逐步 AI 基线或 Token 数据，不将此当 AI 加速比。
- 安装版从预置依赖缓存强制离线；V2 26 步、控件候选匹配及一项复用候选均通过，不能继承许可或跳过回归。临时包 SHA-256 `a84d5c8d3605d25e9adf2a4ca3b6fcc42a896208ecb28e15090af44e1cb3a6f6`；非冻结候选或发布包。
- 不新增认证、角色或租户探测、正式 API 写入、真实业务目标、屏幕/网络原件采集、正式 RunStore 数据或证据门禁。独立执行环境、后端审核、证据预算和正式链路均不以本轮数据替代。
- 最终统一验证 8/8（1,347 项通过、125 条件跳过）；专项 43/43，相关两项 OpenSpec 严格校验通过。

## 第四轮：Web 双签候选、原生格式预览及 Vue 工程试点

- 基线 `bff9b9b`，GPT-6.3 Astra 并行研发及独立只读复审。完整预约方案 26 步、17 条断言；三轮共用未改动的历史 Astra 计划和 V2 范围，由每轮两枚不同的**临时工程钥匙**验证。CLI 只认可调用方公钥下的数学签章，不声称审核人真实身份。工作流明确停在 `check-protected-host`。临时工程宿主另外验证独占标记、拒绝同一运行再次预留、写入仅摘要的终态，并核对报告草案。临时目录按工程测试清理；这不证明跨宿主或生产防重放。
- Chrome 158.0.8127.37，禁网 1280×720。预约正常、恢复均 17/17；故障 13 通过、1 失败、3 阻断。Node 工程回环每轮一个 GET，Web 的响应不被当作独立 API 结果。新目录经检查形成 API Plan v1 `not-run`，与 NativeHttp 正式契约仍未接通。偏好弹窗三轮复回归通过，早到 GET 仍阻止实际动作。
- 新增真实 Vue 3.5.46 试点。使用已有公开 npm 缓存强制离线取包，临时提取官方 `vue.global.prod.js`，校验 SHA-256 `c2e4b888ecbb12c7b24fd5e8bf65483ceaab73c37b79402f7968023977ed3e81`；未增加运行时依赖。Vue 子组件发事件，父组件动态显示、隐藏并清空输入；Chrome 真实批量执行 **9 步、5/5 断言**，约 200 ms、0 模型，未保存截图或正式记录。这不是 React、企业组件库或客户工程验收。
- 固定版本复现：本地已有该公共 npm 缓存时，用 `npm pack vue@3.5.46 --offline --ignore-scripts` 获得 tarball；从 `package/dist/vue.global.prod.js` 提取后，设 `TESTOPS_PINNED_VUE_GLOBAL` 为其绝对路径，再跑 `node_modules/.bin/vitest run scripts/efficient-vue-project.test.ts`。工程测试只接受上述固定摘要；无该环境变量时条件跳过。
- 预约工程同进程首次索引约 216.49 ms、复用 3/3 约 2.73 ms、编译与原文核对约 10.69 ms；动作/断言正常约 516 ms、恢复约 440 ms，执行阶段零模型。排除浏览器启动和首次页面装载，非逐步 AI 对照；真实宿主主动选路、调用总次数与 Token 未测。
- 本轮专项（含预约与弹窗）24/24，另真实 Vue 1/1。离线临时安装包实测 `verify-web-admission`、`workflow`、`report-web-preview` 和 `bind-web-api`，分别返回候选、宿主缺口、Unknown 和 not-run；临时包 SHA-256 `d5bf09cb6f93bb50f8c96a522686d47ea5f30b6154a1329798795bf2471d6dca`。原有冻结制品未替换。
- 复审指出公钥信任与文件目录的真实部署边界；收紧 unknown→submitted 回退，删除历史计划模型数的硬编码量测。不接外部目标、租户/角色检查、正式 API 写入或视觉证据；未新增正式 Run、原生门禁或受保护浏览器启用。
- 最终统一验证 8/8（1,362 项通过、126 项条件跳过），相关 OpenSpec 严格校验通过。专门开启 Vue 工程环境时再单独通过 1/1。
