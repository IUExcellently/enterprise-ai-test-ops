# Design
复用集合扫描与校验；固定版本引用按指定版本，未固定按集合最高版本。输出规范资产节点和有向边，不回显文本、路径、脚本或审批人。节点保留文档声明的审核状态；自动化只表示声明，不是运行结果。拒绝非完整集合和运行历史。

draft v1：JSON 字段 outlineVersion、sourceId、requirements、criteria、cases；使用显式本地短 key 生成 req-/ac-/tc- 稳定 ID；步骤亦显式命名。拒绝重复字段、未知字段、审批注入和超限输入。没有可执行的外部地址字段；自然语言文本不求值，常见显式密钥形式会被拒绝，但工具不是完整的数据脱敏器。sourceId 仅接受 DOC- 加 1 至 12 位正整数。自动化声明限 none/planned，不接受上游提供的脚本或入口。文档提炼由上游完成人工核对。新目标在已有、无符号链接且受信任的本地父目录下创建；先在同级私有暂存目录写齐，再独占预留目标并重命名发布，目标出现后只能看到空预留目录或完整集。并发拒绝，不跟踪已有目标。强制终止可能留下临时目录或空预留目录，不能覆盖原资产。

plan 表单层：输入 JSON UTF-8 最大 8192 字节，根只接受 planVersion=1、fixture=profile-v1、1–16 个 steps（至少一条断言）。每个动作只允许对应字段。fill/expect-value 使用 role=textbox 与 0–16 的整数 length，唯一输入为重复 A；click 仅 role=button；expect-text 仅 role=status + Ready/Saved/Required。固定英文可访问名称及 8 字符上界来自编译时夹具。角色不可扩展为选择器。人工检查 preview 的完整步骤后显式传入其规范 JSON 摘要（SHA256，小写 hex）；这是操作者声明，不是身份认证，不准由代理自动批准。仅在临时 loopback 表单原点及随机路径运行；脚本关闭，阻断非主文档请求、额外页面、框架、WebSocket 和下载。浏览器为受信任的本地 Playwright 安装，不下载。报告只含摘要、已完成步数、结果和失败序号；不同于正式运行资产或质量门禁。

### 显式本机合成应用协议（可选）

在 preview 和 execute 同时传入相同的 `--target http://127.0.0.1:PORT/path`；执行摘要绑定协议版本、地址（含端口/路径）及步骤。禁止用户名、密码、查询、片段、编码字符、隐式端口与路径跳转。端口 1024–65535；只可用于操作者管理、无真实数据且主动支持该协议的测试夹具。每条命令重新验证入口响应，不继承 cookies、认证、系统代理、重定向；预览完全不连接服务。角色名称可在计划根节点用 `"names":{"textbox":"Display name","button":"Apply"}` 指定；按钮限 Save、Apply、Validate、Check。没有提供 names 时默认 Nickname/Save。

为避免让不可信原始页面在浏览器执行，服务必须在 GET/POST 的 200 HTML 响应中返回 `X-TestOps-Synthetic: form-v1` 及 `Content-Type: text/html`（可附 charset=utf-8），正文最多 2048 字节。响应模板如下（严格单行，无 BOM、前后空白或换行）：

```html
<!doctype html><html lang="en"><title>Example</title><form method="post"><label>Display name<input name="value" maxlength="8"></label><button>Apply</button></form><output role="status">Ready</output></html>
```

可替换：title（1–48 ASCII 字母、数字或空格）、label（1–40 同类字符）、field name（nick/nickname/value）、maxlength（1–16）、button（见上文）、status（Ready/Saved/Required）。提交只含一个 `name=A...` 合成字段；不会转发用户 cookie 或应用响应头。其他结构、重定向、主动资源拒绝，不回显页面。固定入口无任意 goto。该契约不是通用 HTML 应用录制器或生产测试工具。

### 合成项目审核交接
在独立合成目录准备 `outline.json`、`plan.json`、`review.json`（格式分别见本 Change 的三个 example），可选择 `generated.spec.ts`。从该目录执行 `testops review-bundle review.json --json`。审核者就地打开原件，核对业务预期、计划与脚本是否一致，并重新生成摘要比较。拒绝符号链接、硬链接、非常规文件、无效或超长输入（清单 4 KiB、提纲 128 KiB、计划 8 KiB、脚本 64 KiB）。不扫描仓库，不执行脚本，不保存审批、不将交接摘要用作执行令牌。单用例范围是审核者待确认的声明，不是对脚本行为的证明；生成期间不应并发修改目录。现有提纲和计划示例仅示范格式，并非业务断言一致的证明。

清单可另设 `includeRequirements: true`，从固定 `requirements.md` 读取最多 128 KiB 原始字节，仅纳入长度与摘要。未选入时不读取，也不声称原始需求已绑定；选择后缺失即失败。此项不推断需求语义覆盖。

对没有受限计划的合成脚本使用 `mode: "script-only"` 并指定 `includeScript: true`；不读取或声称验证 plan.json。此时 operations 仅为作者声明的计划操作（另可声明 http-get、http-post、http-delete；这三项不在受限计划动作中），由人按脚本原文核对，不能视为已限制代码能力。生产、业务目标和任意脚本运行均不在范围内。

### File First 任务恢复首切片
在合成项目目录先设置 review.json 的 includeRequirements=true，备齐 review-bundle 所需原件后运行 `testops task-snapshot prepare --json`。成功后保留同目录的原件和 task-snapshot.json；另一会话可用 `testops task-snapshot resume --json` 恢复待人工核对上下文。prepare 不覆盖历史文件，resume 不写入。需求正文不复制到状态文件。检查点只接受当前原件重新派生的规范字节（包括目标、当前阶段、下一步和限制）；既不是签名也不是不可变存储。如果整套原件和检查点被同时替换，本机制不能认证其历史或作者。跨阶段调度、跨目录迁移映射、断点续跑、业务批准与运行凭据不在本切片。

## 固定合成预约 API：可信原稿桥接

只扩展既有 Playwright 正式入口，不新增测试资产类型。单用例、单 Node 配置、固定 IPv4 环回、无凭证/重试；按已有模型把一个已明确审核的原稿绑定到用例版本、断言和策略。预览只读，覆盖原需求、提纲、原稿、实际配置/桥接模块、锁文件、已解析工具版本与入口、资产与审核字段；摘要不同在发现测试前拒绝。正式快照固定审核包、实际绑定、原稿和包装器摘要，另保留低敏材料清单。

桥接将核对后的同一原稿字节交给限时子进程，采集支持的实际严格断言及预约 API 的状态与有限数值。仅正式记录到真实 Playwright 尝试时生成执行事实，机密级结构化附件走现有证据库和门禁。请求响应可观测范围不等于完整业务覆盖；没有采集原始请求体、姓名、日期、ID、鉴权头或响应原文。没有证据、录入超额、观测不完整或摘要漂移不能算通过。

这是人审可信脚本路径，不是沙箱。操作者需先独立审核脚本、桥接、安装来源、隔离合成服务与范围；摘要不是签名或凭证。锁文件、关键执行入口与工具版本不是安装目录的逐文件完整性认证。同用户进程可更改宿主文件，不能据此运行不可信代码。往次独立 Node 执行的授权不涵盖这次正式桥接；已知故障三组验收应另行授权。
