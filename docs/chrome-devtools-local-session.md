# 本机开发测试：复用专用 Chrome 与 DevTools MCP

## 为什么改
2026-12-14/15 的 10 份留存 Python 执行器均用 `--auto-connect`（官方帮助中的 `--autoConnect`）与同一专用数据目录。进程在每个脚本入口新建，同一脚本内复用；每次初始化 stdio MCP，然后在清理逻辑中 terminate。Chrome 可以还在，但原 MCP/CDP 会话结束，下批重新连接。Chrome 官方说明该方式依赖浏览器界面启用调试及连接许可。脚本证据支持“多批次产生新握手”，不是按固定时长弹窗；没有 Chrome 授权历史时间轴，不能逐次归因。旧脚本仅作历史记录，不改写、不重跑。

历史命令形态为 `node <官方 MCP 入口> --auto-connect --user-data-dir=<旧专用目录> --no-usage-statistics --no-performance-crux`，两份移动 UI 执行器还带 `--workspace`。每次新建 stdio 管道，发送 `initialize` 和 `notifications/initialized`，之后才枚举页面；未见跨脚本的进程共享。新模式把数据目录交给 Chrome，MCP 只接收 `--browserUrl http://127.0.0.1:9222` 及相同的遥测关闭选项。

## 本机使用
仅 macOS 本地开发测试，依赖 Google Chrome、Python 3.10+、Node 和已安装的官方 chrome-devtools-mcp。会话脚本默认检查已验证的 npm 缓存版本 1.16.0；找不到则明确失败，可用 `--mcp-entry` 指定经验证的已安装包入口。检查包声明与 CLI 帮助，不自动联网安装，不静默退回 autoConnect。

```sh
python3 -B scripts/chrome-devtools-session.py start --node "$(command -v node)"
python3 -B scripts/chrome-devtools-session.py status
python3 -B scripts/smoke-chrome-devtools-session.py
```

首次启动新 Chrome 数据目录和空白页，不复制日常 Profile 或旧会话 Cookie。在这个新窗口手动打开测试站点并登录；登录有效期间一直用此窗口。PC 和移动端分别保留标签，移动端可在 Chrome DevTools Device Mode 选 iPhone SE；受控适配器也支持等效 viewport、触控与 UA 参数。两种证据都不能冒充真机。若执行器需要主动打开非本机地址，只在启动命令中显式添加已授权的 `--allow-origin <scheme://host[:port]>`（可重复），不把用户名、密码、业务链接或用例数据写入仓库。程序逐批检查专用 Chrome 身份与端口归属，允许原生登录和业务方重定向；来源筛查不是网络隔离，仍需检查实际页面、角色和授权。

## 批次与恢复
`batch PLAN.json` 把经过审核的有限工具请求通过当前用户私有的 Unix socket 串行交给同一个 stdio MCP。比如只读页列表：
```json
[{"tool":"list_pages","args":{}}]
```
通常先读回列表，再以明确 `pageId` 选择当前标签和采样。每批可带多条只读观察，最多一条可能产生副作用的动作；动作必须有唯一 `operationId`，先落本机待对账记录再发 MCP。操作号不是授权凭证。没有任意代码执行入口、快照路径写入或远程代理端口。当前记录只保存操作号与工具类别，原始结果由调用方按现有证据策略处理。不要拿历史 Python 脚本直接执行。

- 模块切换不启新 MCP，诊断用 `status`。目标找不到时先读当前页；登录失效由用户重新登录。不自动处理系统弹窗。
- 连接中断先 `status`，已启动则复用；MCP 退出才重新 `start`，优先连接仍在运行、PID 与 CDP 指纹匹配的专用 Chrome。不同进程占端口直接失败。
- 若有 `pendingOperation`，只读对账相关对象、页面回执、库存/流水后，再用 `resolve <operationId> confirmed|not_applied|cancelled`。旧编号不重放，新的业务重试仍要原授权覆盖；不能凭 timeout 当未执行。异常本机状态文件留存供对账，不自动清空。
- `stop` 只停止 MCP，Chrome 和本机端口保持；`shutdown` 核对归属后仅结束专用 Chrome 和 MCP，保留 Profile，闲置时建议关闭。关闭日常 Chrome 或消灭全部 Chrome 进程不属于本工具动作。不注册开机启动。

## 边界
固定 `127.0.0.1:9222`，逐次验实际监听，无外网绑定、无隧道、不关闭 sandbox、不自动点授权、不改系统策略。CDP 不是对同一台 Mac 中其他本地程序的安全边界。不要让不可信本机进程接触已登录的测试 Chrome；只用专用测试账户。业务审批、连接宿主的必要安全机制及测试范围授权照旧。此能力不接入正式工作器、RunStore、Evidence 或门禁，不替代独立隔离验收，不表示端到端业务验收。
