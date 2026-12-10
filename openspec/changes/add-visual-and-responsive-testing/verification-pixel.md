# 第二切片验收：视觉遮挡但仍可点击

2026-12-10，macOS 27.2 arm64 / 内核 27.2.0、Node 22.22.3、Playwright 1.65.2、Chromium 159.0.8154.6。目标仅 127.0.0.1 的合成静态页；桌面 1440×900 与窄屏 390×844，DPR 1，固定自绘字形，未使用外部字体或真实业务数据。所有基线均显式标注为测试用合成文件，不是用户批准的基线。

## 真实执行

按 `examples/demo-target-app/visual/pixel/README.md` 通过 `testops run` 逐轮执行，每轮另有全目录 `testops validate`。

| 运行 | ID | 退出/状态 | 可点击步骤 | 区域像素 |
|---|---|---|---|---|
| 正常 1 | `run-01m9evrdynq72bvte3xhnqd4rt` | 0；2 Passed | 两视口通过 | 两视口通过 |
| 正常 2 | `run-01m9evrh0dsyr28zk9egfbj352` | 0；2 Passed | 两视口通过 | 两视口通过 |
| 仅遮挡 SAVE 字形 | `run-01m9evrkad4qrja8444pv5ts3q` | 1；2 Failed，0 Error | 两视口通过 | 桌面报告 335 个差异像素；窄屏 339 个，各自失败 |
| 恢复原状态 | `run-01m9evrp28zjhqrky15g275dbq` | 0；2 Passed | 两视口通过 | 两视口通过 |

各轮目录校验 0 错误、0 警告；故障轮 20 个文档、37 个已解析引用。该轮每个视口各留存一份 expected 图、actual 图、diff 图、整页截图、失败 Trace、错误上下文和参考绑定说明；全部按机密分级。四轮共 26 个证据文件逐件校验记录的长度和 SHA-256；所有参考 PNG 和清单在每一轮结束后均与原始 SHA-256 相同，没有用当前故障画面覆盖预期图。

两张参考 PNG 的实测 SHA-256（省略前缀）：桌面 `95301700a9f36899368639951f3044a7ce7a0b13d7707a9dc7a827aa12466aaf`，窄屏 `d16b62689ffc5dd88d05946ed61e3a6ba6551c165dc2a25452f9f19f8ba93fee`。原始受限运行产物不入库。

## 拒绝条件

- 用独立适配层入口对真实样例字节演练：无批准 → `missing-approval`；无图片 → `missing-reference`；内存副本改一个字节 → `digest-mismatch`；正式入口收到合成清单 → `wrong-provenance`；DPR 不同 → `environment-mismatch`。各次均没有返回可比较的图像字节，没有启动正式业务测试。
- 专项 Vitest 6/6 通过：含模拟审核绑定、独立参数、错误的人审类型、旧绑定、环境变化、合成与正式双向隔离。模拟审核记录未写入业务资产或申请人为真实用户的审批。
- `npm run typecheck`、视觉专项 ESLint、OpenSpec 严格验证均通过；`testops validate examples/demo-target-app/visual/pixel/assets` 为 3 个有效文档、2 个已解析引用、无错误或警告。

**边界：** 未得到用户对真实 UI 基线的批准，未做正式质量放行；尚无跨浏览器矩阵、动态区域/字体漂移策略、真实设备证据或通用视觉审批 CLI。该 Change 保持进行中。
