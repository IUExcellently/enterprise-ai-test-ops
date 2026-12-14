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
