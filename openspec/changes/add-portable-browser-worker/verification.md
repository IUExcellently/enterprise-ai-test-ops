# 六主线验证

详见[本轮实际完成等级与验收边界](../../../docs/alpha5-six-track-checkpoint.md)。未完成的正式验证保留为未完成，不以工程运行替代。

- 本轮独立 HTTP、缓存与工作器证据级别见 `docs/alpha5-independent-http-checkpoint.md`；严格校验通过，未执行新正式运行。

- 新增接线、工程测试及剩余准入见 `docs/alpha5-https-browser-host-checkpoint.md`；严格校验通过，无新增正式 Run。

## 2026-12-15｜本机开发会话
- 两天留存的 10 份旧执行器均用 `--auto-connect`，每个脚本启动、初始化并结束其 MCP 子进程；未把旧执行记录改写。
- Mac Chrome 159.0.8154.59 / 官方 MCP 1.16.0：检查监听仅 127.0.0.1:9222；重启一次 MCP 后读回同一 Chrome PID。两页合成冒烟通过：桌面保留桌面环境，移动页读回 375×667、DPR 2、触控及 iPhone UA；多客户端批次 Chrome 和 MCP PID 不变。本机目标来源及参数过滤、未对账阻断、已用操作号拒绝、合成标签清理均已验证。
- 本轮未访问业务测试域，未操作真实业务单据，首次人工登录与业务登录续接仍待验；无正式 Run 或 Evidence。
- 复用方式见 [本机 Chrome 开发会话](../../../docs/chrome-devtools-local-session.md)。
- 仓库标准校验全部通过：1,376 项通过、132 项按原配置跳过；源码依赖、制品一致性与治理检查通过。新 Python 适配器另以真实 Chrome 冒烟独立验证。
