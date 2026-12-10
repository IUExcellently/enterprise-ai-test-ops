# 首切片验证：无提交的交互可达性

2026-12-10 在本机 macOS 27.2 arm64、Node.js v22.22.3、项目锁定的 Playwright 1.65.2 + Chromium 上验证。下列均为探索运行；未擅自批准任何用例。受限原始证据在运行目录内，不随仓库提交。

## 真实入口与证据

启动仅监听 127.0.0.1 的 demo（自动选择端口），按 `examples/demo-target-app/visual/README.md` 的命令分别运行一次正常模式和一次 `DEMO_UI_COVER=1`。两组均使用当前实际源码包含的三条用例，桌面 1440×900 / 窄屏 390×844。两条故障断言完整保留。

| 对照 | Run ID / 退出码 | 执行结果 | 证据核对 |
|---|---|---|---|
| 正常 | `run-01m9ev421hhjs73146kwmwmn5j` / 0 | 6 Passed | 6 份截图，每份机密、未脱敏；`testops validate` 0 错误/警告，18 个文档、33 个引用 |
| 固定底栏 | `run-01m9ev4859tbdm299d90abbrnf` / 1 | 4 Passed，2 Failed，其他状态 0；仅 `tc-visual-001` 的两个视口失败：预期 reachable，实际 occluded | 6 份截图、2 份失败 Trace（机密、未脱敏）、2 份受限脱敏错误上下文；`testops validate` 0 错误/警告，22 个文档、41 个引用 |

手动再次从磁盘核对上述 16 个证据文件：记录的大小和 SHA-256 全部与实际字节相符。两组的预期模态场景均通过：探测“返回”后模态仍打开，只有显式关闭才生效。基准包含真实登录按钮；故障仅作用于额外的静态设置页，不修改登录页或原 15 条用例。探测按钮可达不表示执行了业务提交，也不能证明像素不被遮挡。

首次原型在两轮真实运行中均得到 6 个 Error：原应用的内容安全策略拒绝测试夹具的内联脚本。没有把错误改为通过、没有禁用 CSP；改为同源静态 HTML/CSS 和浏览器原生表单/弹窗行为后，得到上表的实际结果。

## 其他专项验证

- `openspec-cn validate add-visual-and-responsive-testing --strict` 通过；`testops validate examples/demo-target-app/visual/assets`：5 个文档、4 个引用均有效。
- 专项 Vitest：1 个文件、12 个用例全过；项目 typecheck、专项 ESLint、`npm run check:package` 均通过。
- 从真实 `npm pack` 产物取出对外子路径、对应声明及包清单放入独立临时消费者：不安装 Playwright 即可导入探测函数；再提供项目已有的 Playwright 类型，TypeScript strict + NodeNext 正常读取公开的参数、返回类型。没有新增运行时依赖。
- 原始失败截图/Trace 不在此文档展示，不能据探索运行放行正式交付。

## 未验证和剩余范围

文字或色彩的像素遮挡、视觉基线与差异、跨浏览器动态区域策略、其他视口与真机、生产/真实业务项目均未测试。开发机上的单浏览器双视口只是路线图首切片。集成负责人随后回报全仓 404 个测试、隔离安装 10/10 均通过（非本专项命令）。这些不替代完整视觉批准基线和跨浏览器验证；本 Change 不归档。

第二切片的四轮结果与审核拒绝检查见 [区域像素验收](verification-pixel.md)。
