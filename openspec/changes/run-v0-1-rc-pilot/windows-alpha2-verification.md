# Windows 普通用户验收：0.1.0-alpha.2

2026-12-10，在 Parallels Windows 11 ARM64 的普通交互用户下进行。未修改共享、登录、执行策略、开发者模式、全局 npm 或用户配置。

- 固定输入：`99c69b6a0f806809069a85d53e01b45bf3fe7b82`；发布包 `ai-testops-0.1.0-alpha.2.tgz` 在客体内重新计算的 SHA-256 为 `67765894ae5edf7741c7777ab6d5f06a505b94bf7f5660e1009c54088011d3d5`。
- 原生 Node 22.23.1 ARM64：新建用户临时消费者目录及空 npm 缓存，经公开 npm registry 获取依赖，将本地映射的候选包安装至消费者目录。安装 8 个包，即产品加 ajv、ajv-formats、fast-deep-equal、fast-uri、json-schema-traverse、require-from-string、yaml。CLI 版本返回 0.1.0-alpha.2，帮助退出 0，未知命令退出 2。
- 便携 Node 24.24.0 ARM64：ZIP SHA-256 为 `e182bd1026a6811c5ef22d8380dcc0bbb78006f752ee911f830f9b418e0da22f`。独立消费者目录安装相同 tarball（复用本轮 npm 缓存），安装 8 个包；版本、帮助和未知命令结果同上。
- 两套源码工作目录均来自固定提交的 git archive；为支持构建测试仅在临时目录创建 Git 快照，两套 npm ci 均退出 0。旧 R3 成绩没有继承。本记录不代表 x64 Windows 主机或从远程 HTTPS 安装最终 tarball。

## 严格验证与生命周期

| 客体运行时 | 统一验证 | Vitest |
|---|---|---|
| Node 22.23.1 ARM64 | 7/8，仅 test 退出 1 | 435 通过、14 失败、23 跳过 |
| Node 24.24.0 ARM64 | 7/8，仅 test 退出 1 | 437 通过、12 失败、23 跳过 |

类型、lint、分层、许可证、包清单、dist 重建、治理检查在两个运行时均通过。失败日志中有夹具无法创建符号链接（EPERM，一套运行集成测试未能初始化），也有并行负载下触发的测试和清理钩子超时；不能由此认定产品接受不安全路径，也不能跳过夹具把验收标绿。未扩大 Windows 权限。

在 Node 22 的用户临时专用前缀中使用实际 alpha.1、alpha.2 两个制品和本轮依赖缓存进行 install、update、rollback，三步均退出 0、ok=true；每步都执行活动入口，依次读回 0.1.0-alpha.1、0.1.0-alpha.2、0.1.0-alpha.1。alpha.1 的真实 SHA-256 是 `9a20f0001b799022dfe85e3bec4ab6dc3dd01698fdb77f8fb0430cf7207035da`。没有把这次结果外推到 Node 24 生命周期。

## 浏览器及收尾

客体私有临时目录下载 Playwright 的 Chromium headless shell v1255 成功；显式启用 live 的两个测试文件中，非浏览器检查 3 项通过，两项实际浏览器场景均超过原有 30 秒时限，未获通过。独立消费者仅安装产品时，获批准计划返回 blocked / fixture-or-browser-unavailable；既有源码目录的 Playwright 不会自动成为消费者依赖。尝试在消费者离线补装该可选依赖时 npm 返回 ENOTCACHED。本轮不能宣称 Windows 浏览器端到端验收通过。

实际升级回退成功后取消了另一个重复的等待任务。收尾时确认客体桌面交互空闲 2160 秒，恢复初始挂起状态；Parallels 再次读回 suspended。
