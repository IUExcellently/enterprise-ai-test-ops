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
