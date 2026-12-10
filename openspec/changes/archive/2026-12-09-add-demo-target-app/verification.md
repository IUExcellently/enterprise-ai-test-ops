# 验证记录：add-demo-target-app

本文件只记录真实执行过的命令和结果。没有执行或无法执行的项目单独列在"未验证项"中。基线审查见 `baseline-review.md`。

## 1. 运行环境

| 项目 | 值 |
|---|---|
| 操作系统 | macOS 27.2（darwin arm64） |
| Node.js / npm | v22.18.0 / 10.9.3；另用官方二进制 v24.23.0 / 11.21.3（SHA-256 `fceeebf5…57c6` 与官方 SHASUMS256 一致） |
| Playwright | `@playwright/test` 1.65.2，Chromium 159.0.8154.6（修订版 1255，从 cdn.playwright.dev 下载） |
| 日期 | 2026-12-09 |

## 2. 依赖（任务 1.2）

| 命令 | 结果 |
|---|---|
| `npm install --save-dev --save-exact @playwright/test@1.65.2` | `found 0 vulnerabilities` |
| `npm ls --omit=dev --all` | 仍为 7 个运行时包（ajv、ajv-formats、fast-deep-equal、fast-uri、json-schema-traverse、require-from-string、yaml） |
| `npm run check:licenses` | `共 7 个生产依赖，0 个不通过` |

## 3. 基准自检（任务 5.2）

`node scripts/verify-demo.mjs --report evidence/verify-demo.json`，退出码 0，耗时 1 分 17 秒。下方为验证摘要。原始输出仅在本地保留，不随审查分支提交：

```
映射检查通过：15 个用例与参考测试一一对应。
[符合] normal#1     失败=- 预期=- 漏报=- 误报=-
[符合] normal#2     失败=- 预期=- 漏报=- 误报=-
[符合] kd-01        失败=tc-auth-002 预期=tc-auth-002 漏报=- 误报=-
[符合] kd-02        失败=tc-auth-004 预期=tc-auth-004 漏报=- 误报=-
[符合] kd-03        失败=tc-rbac-002 预期=tc-rbac-002 漏报=- 误报=-
[符合] kd-04        失败=tc-users-004 预期=tc-users-004 漏报=- 误报=-
[符合] kd-05        失败=tc-users-001 预期=tc-users-001 漏报=- 误报=-
[符合] kd-06        失败=tc-users-002 预期=tc-users-002 漏报=- 误报=-
[符合] kd-07        失败=tc-users-005 预期=tc-users-005 漏报=- 误报=-
[符合] kd-08        失败=tc-resp-001 预期=tc-resp-001 漏报=- 误报=-
[符合] normal-after 失败=- 预期=- 漏报=- 误报=-
基准自检：11 轮，11 轮符合；结果：全部符合。
```

结束后 `pgrep -fl demo-target-app/server/main.mjs` 无输出（没有残留进程）。

## 4. 失败路径的真实验证（任务 5.3）

| 操作 | 结果 |
|---|---|
| 临时把清单中 kd-05 的检测用例改为 `tc-users-002`，运行 `--repeat 1 --defect kd-05` | 退出码 1；`[不符] kd-05 失败=tc-users-001 预期=tc-users-002 漏报=tc-users-002 误报=tc-users-001`；结尾注明"只运行了指定缺陷，不是完整基准" |
| 临时在 `public/styles.css` 末尾追加一个孤立的 `/* @end */`，运行 `--defect kd-01` | 退出码 1；`错误：示例应用启动失败（退出码 1）：错误：示例应用无法启动：存在不完整的缺陷分支标记`。第一次实测时应用输出的是原始堆栈，已改为捕获并输出可读原因后重测 |
| `node scripts/verify-demo.mjs --defect kd-42` | 退出码 2；`错误：未知的缺陷 ID：kd-42` |
| 以上三次之后 `pgrep -fl "demo-target-app/server/main.mjs\|playwright"` | 无输出 |
| 恢复两个文件（`git diff` 无差异）后运行 `--repeat 1 --defect kd-05` | 3 轮全部符合 |

## 5. 统一验证与安装验证（任务 7.1、7.2）

| 命令 | 结果 |
|---|---|
| `npm run verify`（Node 22.18.0） | 退出码 0；8 个步骤全部通过；20 个测试文件、344 个用例通过（基线为 17 个文件、225 个用例） |
| `node scripts/verify-install.mjs --report …`（Node 22.18.0） | 10 个场景全部通过；tarball 仍为 37 个文件，不含 `examples/`；运行时依赖闭包仍为 7 个包。原始诊断输出仅保留在本地 |
| `npm run verify`（Node 24.23.0 / npm 11.21.3） | 退出码 0；8 个步骤全部通过。原始诊断输出仅保留在本地 |
| `node scripts/verify-install.mjs`（Node 24.23.0 / npm 11.21.3） | 10 个场景全部通过，包括 Git 安装、指定 Commit、tarball 安装。原始诊断输出仅保留在本地 |
| `node bin/testops.js validate examples/demo-target-app/testops` | 退出码 0；`文件 39 个，文档 39 个（有效 39 个）；错误 0，警告 0；引用 30 个，已解析 30` |
| `openspec-cn validate add-demo-target-app --strict` | `变更 'add-demo-target-app' 验证通过` |

## 6. 文档命令（任务 6.2）

README 中的启动命令和重置命令在开发期间按原样执行过：`--defects kd-99` 时输出 `错误：未知的缺陷 ID：kd-99`、退出码 2；正常启动输出就绪 JSON；无令牌重置返回 403，带令牌返回 204；1 MiB 请求体返回 413；`/../package.json`（`--path-as-is`）返回 404。桌面与移动端截图只作开发检查，没有作为证据保存。

## 7. Scenario 与测试的对应（任务 7.3）

| Requirement | Scenario | 对应测试或检查 |
|---|---|---|
| 业务范围 | 正常登录、连续输错被锁定、无权限的接口调用、移动端视口 | 参考测试 `tc-auth-001`、`tc-auth-003`、`tc-rbac-002`、`tc-resp-001`；`server/app.test.mjs` 的"业务行为" |
| 运行模式与缺陷开关 | 默认正常模式、开启指定缺陷 | 基准自检 normal 轮与各 kd 轮；`app.test.mjs`"每个缺陷只改变自身的行为""kd-07、kd-08：……其他缺陷不改变浏览器资源" |
| 运行模式与缺陷开关 | 未知缺陷 ID | `app.test.mjs`"启动入口遇到未知缺陷 ID 以退出码 2 结束且不输出就绪信息" |
| 运行模式与缺陷开关 | 浏览器端看不到缺陷信息 | `app.test.mjs`"浏览器端看不到缺陷信息"（正常模式、每个缺陷、全部缺陷共 10 种组合） |
| 已知缺陷清单 | 清单与实现一致、缺陷没有检测用例 | `app.test.mjs`"已知缺陷清单与实现一致" |
| 异常行为 | 暂时不可用 | `app.test.mjs`"列表接口前 N 次返回 503……" |
| 数据初始化与重置 | 重置恢复初始数据、无令牌重置 | `app.test.mjs`"重置与异常控制" |
| 网络与输入安全 | 用户名中的脚本 | 参考测试 `tc-sec-001` |
| 网络与输入安全 | 路径穿越、超大请求体 | `app.test.mjs`"路径穿越与编码形式""不经规范化的 ../ 路径""超大请求体返回 413" |
| 答案隔离 | 资产中泄露答案 | `isolation.test.mjs`"答案隔离" |
| 参考资产与套件 | 资产校验 | 第 5 节 `testops validate` |
| 参考资产与套件 | 用例与参考测试不对应 | `isolation.test.mjs`"测试用例与参考测试一一对应"；`verify-demo` 的映射检查；`demo-benchmark.test.mjs`"用例与参考测试不对应时列出问题" |
| 基准自检 | 全部符合、漏报、测试未执行 | 第 3、4 节真实运行；`demo-benchmark.test.mjs`"基准判定" |
| 基准自检 | 进程清理 | 第 3、4 节 `pgrep` 结果 |
| 不是产品依赖 | 安装包内容 | `verify-install` tarball 清单；`isolation.test.mjs`"示例应用不是产品依赖" |

## 8. 与设计的偏差

- kd-06 的复现条件改为"全大写关键字"：设计时写的"小写关键字查姓名"会被邮箱（全小写）命中，单元测试发现后调整，清单与参考测试同步修改。
- 静态文件请求的非 JSON 请求体返回 415（spec 只要求 400、413、404），属于额外的拒绝，不放宽任何规则。
- `main.mjs` 增加了对资源裁剪错误的捕获，见第 4 节。

## 9. 未验证项

- Linux、Windows：未验证。远程 CI 仍未启用（原因见路线图"已知问题"）。
- Node 24 下的基准自检（`verify:demo`）：未运行，只在 Node 22.18.0 上运行。
- Firefox、WebKit：参考套件只在 Chromium 上执行。移动端用例是视口模拟，不是真机。
- 盲测（被评估智能体不读取答案）只是流程约定，本 Change 没有执行任何 AI 自主发现缺陷的评估。
- 测试资产未经人类批准（`in-review`），不能作为正式运行依据。
- 参考套件的长期稳定性：本次正常模式共执行 3 轮（含回归轮）以及失败路径中的若干轮，均通过；更多次数的重复未测。
