# Windows 原生 RC 验证 · 2026-12-10

平台：Parallels Windows 11 ARM64，Windows build 26200，Git for Windows 2.55.0.windows.3。最初为 suspended；采用已有 Documents 映射传递仅本次验收所需文件，不更改共享、登录、策略或全局安装。Windows 的仓库、Git 作者、npm 安装、输出均使用客体临时位置。官方便携 Node 的 ARM64 ZIP 经 Windows Get-FileHash 与 nodejs.org 同版本 SHASUMS256.txt 核对：

| Node | npm | ZIP SHA-256 |
|---|---|---|
| 22.22.3 | 10.9.8 | 00be129a09e8872cd52d3bb8bba12412c5733d2224123a482a2dca4a6fbf2586 |
| 24.23.0 | 11.21.3 | aae1d7736df4a9ba8d29aa4e15690b067f3444d19c1988ffddc9edfa7e9fc348 |

首次全仓候选源码 SHA-256 c8f82821e32f58d279a94427d3ce2d0587e0456910a060e26e80b7ed227e7b56，两个干净目录分别 npm ci 安装 188 个包。统一验证发现 POSIX SIGTERM 退出码、ESC 文件名、草案输出创建、ps 检查和子进程预算不适用：22 为 443 过/5 失败/3 跳；24 为 442 过/6 失败/3 跳。两者实际 A→B→A 与修复/卸载测试通过，独立 npm run verify:install 退出码 0。该版本不是最终候选，不能用它宣称 Windows 通过。

复验输入为 SHA-256 6374c65a6e694e33024bf372b33b43efbd9655653e8a849dc43e5ce3a7193c78 的 R2 归档，加上已校验的 scripts/lib/dist-check.test.mjs（SHA-256 eda8736d2c550cb32789ea0315fbf8f53ec609099f31a5b75600bf7d397937b1）。对 R2 与 R3 归档的 456/456 个普通文件逐个比较，只有这一处不同；因此复验源码内容与 R3 归档 bda107fc9a1c10e98ea16287dc945a54bf998b4a8a599eb58adaf91c1874d1b0 相同。

## R3 结果与收尾

Windows 11 ARM64 客体（不是 Windows x64）中，两个独立目录分别使用 Node 22.22.3 和 24.23.0 原生执行。两者 npm ci、统一检查 8/8（36 个测试文件，448 通过，4 跳过）及独立安装验收 10/10 均通过；恢复连接后从两个 JSON 结果逐项核对。Windows 跳过两个需显式启用浏览器的 live-plan、POSIX 权限位测试和 Windows 不允许的 ESC 文件名用例；可移植的控制字符输出测试及真实 Playwright worker 超时后 PID 消失均通过。不由此声称实测 Windows 浏览器渲染或 x64。

两个安装场景都实测本地 Git、按提交安装及 tarball 安装，产生与交付包一致的 SHA-256 c4c016c3a354e1d0a8884fce5be0febc7b464e1e0449746383fc030c84cf3dac。另一次独立交付包冒烟未取得终值，不重复计入通过数。验收结束后确认交互会话空闲约 19.6 分钟，挂起该虚拟机；Parallels 读回状态 suspended，与初始状态一致。
