# Alpha.5：集中分析与确定性测试

`testops efficient-test route <materials.json>` 只接收材料是否可用：

```json
{"source":true,"target":true,"prd":true,"ued":true,"reviewedAsset":false,"unchangedBinding":false}
```

有已审资产且绑定未变时建议确定性回归；其次是源码、仅目标的运行时结构、仅文档的 AI 设计。宿主遇到未知可另请人工或 AI，不由命令启动或授权。若只有源码，须另找独立预期，不能让源码自证。

```sh
testops efficient-test source --project "$(pwd -P)" src/router.ts src/views/Visit.vue > /private/tmp/visit-index.json
testops efficient-test source --project "$(pwd -P)" --prior /private/tmp/visit-index.json src/router.ts src/views/Visit.vue
testops efficient-test runtime /private/tmp/approved-projection.json
testops efficient-test compile /private/tmp/reviewed-synthetic-draft.json
```

上面临时位置为 macOS 示例；实际使用自有权限受控目录，建议私有权限创建快照。已经存在的重要文件不要用重定向覆盖。显式提供必要的源码，不扫描目录、不加载工程配置、不访问业务系统。索引 TS/JS 语法、常见路由、组件、事件、调用、表单及状态线索。Vue 模板、动态别名、跨包分派、框架语义均不是完整静态证明。文件摘要命中只复用该文件解析结果；依赖变化仍会影响上游用例。快照可被同权限操作者改写并重算摘要，所以不受信、不能授权并且不可自动排除回归。Git 提交变化仍可用 `regression-source` 或 `regression-impact`，不替换既有审核。

`runtime` 只消费已最小化的 `{version:1,controls,resources,sourceMapCount}` 本地投影。控件为 `{node,tag,role,visible,enabled,listeners}`，只接受已知枚举；事件区分直接观察和语义推断。真实 Chrome 工程夹具固定且禁网，未连接用户域名。有可见布局不代表无遮挡；缺直接监听也不能否定委托事件。不下载 Source Map、不读取业务 JS 文本、Cookie、请求正文或字段值。

`compile` 仅支持现有固定合成 Tab / 原生下拉及对应状态，输出摘要、待审引用和由受信宿主注入 Page/边界守卫的脚本草稿。输入示例：

```json
{"catalog":{"id":"demo","tabs":["A","B"],"field":"Mode","options":["X","Y"]},"steps":[{"kind":"tab","from":"A","to":"B"}],"expectations":[{"source":"UED","ref":"UI1","expected":"B"}]}
```

预期来源须另外核对，生成脚本不得跳过授权。异常不重试、不修改断言、不生成正式 Run 或证据。真实 Web、API、防御、UI 仍通过既有签署、隔离、RunStore 和门禁；本轮未接管正式分发。真实 AI 对照、实际 Token 及通用脚本生成仍待验证。

## 第二轮：显式清单与编译计划

`source-manifest` 示例：`{"version":1,"files":["src/router.ts","src/Visit.vue"],"aliases":{"@":"src"}}`。最多 256 文件、8 MiB，每批最多 24 文件或 1 MiB；不读 tsconfig、不执行别名或自动扫描。TS/TSX 使用 AST，Vue 模板仍为保守分析。显式导入可形成文件与符号依赖；动态、全局注册和不支持的表达式保留未知。v1 快照、跨项目或别名变化时重新索引。

```sh
testops efficient-test source-manifest ./manifest.json --project "$(pwd -P)"
testops efficient-test compile-web ./plan.json --prd ./requirements.md --ued ./ued.md
testops efficient-test handoff-web ./plan.json --scope ./scope.json --target http://127.0.0.1:8192/booking --viewport 1280x720
```

Web 工程计划支持登记导航、Click、Fill、Hover、Blur、Select 及文本/值/可见性和本轮已观测的单次 GET 2xx。不接受自由脚本、任意请求或任意定位表达式。核对原文字节不是语义审签；执行异常停步，不自动重放或覆盖预期。

`handoff-web` 只把无损的导航、label 填写与值断言交给既有 Web 预审。不支持步骤整份阻断，不签发许可。运行时 v2 只增加委托、CSS Hover 和动态出现提示。固定离线探针不读取真实站点、源码、正文或 Source Map。

独立预约工程试点位于 `examples/independent-efficiency-pilot/`。Chrome 保持禁网，三轮仅由本机 Node 单次 GET 合成 API，再把应答中介给 Chrome。没有真实业务写入，没有正式 RunStore、证据或门禁放行。

## 第三轮：完整送审、控件关联和资产复用

```sh
testops efficient-test review-web-v2 ./plan.json --scope ./review-scope.json --prd ./requirements.md --ued ./ued.md
testops efficient-test reuse-web ./bindings.json --prior ./asset-snapshot.json
testops efficient-test correlate ./source-runtime.json
```

逐步范围样例见独立预约项目的 `astra-scope-v2.json`。26 个动作、定位、被动 GET 引用、独立文档，以及目标 Chromium、视口和无采证策略一并核对。V2 只接受合成只读送审，范围声明应独立提供，不是权限证明。旧 `handoff-web` 对复杂动作仍阻断；V2 整包保留。实际业务写入、真实身份和正式 Run/门禁尚未开放。复选框可勾选/取消；键盘只接受 Escape。被动响应必须来自本轮浏览器主框架的唯一同源 GET，且与受信宿主记录一致。

`correlate` 读取 `{files,runtime,keys}`：files 来自同版源码快照，runtime 为现有最小投影，keys 是本轮宿主明示的节点与 testid。仅按稳定键做候选连接；重复、未知、标签不一致或事件委托不能被当成已证明的动作或业务方法。Vue 不是完整 SFC 编译，源码键仅保存摘要；不获取源码映射、页面正文、凭证或任意 CSS/JS。

`reuse-web` 接收项目、源码图、运行时、适配器、策略的 sha256 绑定、浏览器版本、视口及计划。生成摘要型快照供局部对照，保留新增/删除/改动；任一全局绑定变化时保守失效。调用者自报摘要不等于经验证身份，不储存材料正文，不跳过回归或复用批准。

`examples/independent-modal-pilot/` 是第二个固定合成应用。真实 Chrome 只用于工程交互及 Computed Style/几何比较，不写截图和正式 Evidence。独立 UED 的尺寸/视口不匹配时不可判定；真实业务域名、宿主模型主动选择及逐步 AI 基准仍未验收。

## 第四轮：双签候选、一次尝试和接续

```sh
testops efficient-test verify-web-admission ./plan.json --scope ./scope-v2.json --packet ./signatures.json --trust ./public-pins.json --prd ./requirements.md --ued ./ued.md
testops efficient-test workflow ./state.json --prior ./checkpoint.json
testops efficient-test report-web-preview ./observation-envelope.json
testops efficient-test bind-web-api ./plan.json --catalog ./capacity-api-catalog.json --catalog-digest sha256:... --prd ./requirements.md --ued ./ued.md
```

验签包带两处规范 Base64 Ed25519 签章和 binding；独立公开公钥文件分别提供主体、Base64 SPKI、SPKI 的 SHA-256。信任文件不能来自被测系统或待审核的模型输出。核验依据原件、目的和本机时钟，不代替有权操作者和受保护宿主。验签成功仍明确返回不可执行、不可采证、未消费；不将私钥交给工具。

`workflow` 展示缺少的材料；遇到已提交或未知，指向对账，不自行执行。内部工程日志对项目和运行身份只允许预留一次，跟换签章或随机数无关；持久化中断不回收。不对抗同 UID 篡改，不是生产消费通道。`report-web-preview` 输出未受信的状态与原生格式步草案，区分未运行、阻断、不可判定和明确失败；不写 RunStore 或质量门禁。`bind-web-api` 只生成独立 GET 的 API Plan v1 送审材料（不直接兼容 NativeHttp 派发契约），不把 UI/Web 结果转换为 API 通过。

现有保护浏览器缺口仍单独保留，不能用工程禁网 Chrome 冒充正式隔离。正式 UI 截图、接口写入、外部业务域名与真实模型逐步基准均未验收。

## 第五轮：由独立文档编译业务断言

`testops efficient-test design-web ./design-input.json` 接受显式的源码和独立文档字节及 SHA-256、动作序列、逐项断言绑定。PRD/UED 每个非空行格式为 `AC-01 | 保存后显示 | "已保存"`；预期只取文档中的 JSON 标量。描述不进入脚本。宿主必须先给出明确定位和动作顺序，不自动执行项目或猜测所有自然语言业务。遗漏、冲突或重复要求都会拒绝。新增 `expect-enabled` 与 `expect-expanded`，后者缺失或无法读取时不默认 false。普通执行仍批量完成，不会为了通过重试动作或调整预期。

`testops efficient-test runtime-epochs ./projection.json` 比较有界、脱敏的同文档批次；支持脚本、样式、分类资源、AX、请求/响应和映射存在性等计数。开发环境真实 Chrome 合成验证不采集正文、Source Map 原件、任意页面 JS 或凭据。节点未出现不代表已删除；导航变化重置基线。

Vue/TSX 组件接口、异步组件、静态请求方法与跨文件候选链已扩充。索引仍是保守提示，未加载项目插件，Vue 模板不是完整运行时语义。旧 v3 快照请用同一显式清单重新索引。独立工程 API 是固定回环 POST/GET/PATCH 数据对照，不可指向业务系统；UI 分区比较只用固定工程内存图片，与真实 Figma、正式截图或证据分开。

功能开发不以环境验收为前置。正式运行按用户决定暂缓；现有授权、RunStore、Evidence 和门禁原样保持。
