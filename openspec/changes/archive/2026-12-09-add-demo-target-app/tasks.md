# Tasks

## 1. 路线图与依赖

- [x] 1.1 把 `docs/roadmap.md` 中本 Change 改为 `in-progress`；按 `baseline-review.md` 第 2 节更新路线图（最小缺陷报告归属、新增 `run-v0-1-rc-pilot`、跨平台证据写入 v0.1 完成定义）；验证 `npm run check:governance` 通过
- [x] 1.2 以精确版本把 `@playwright/test` 1.65.2 加入 `devDependencies`，下载 Chromium；验证 `npm ls --omit=dev --all` 仍只有 7 个运行时包，`npm run check:licenses` 通过，`npx playwright --version` 输出 1.65.2

## 2. 示例应用服务端

- [x] 2.1 实现 `server/seed.mjs`（确定性合成数据）、`server/defects.mjs`（清单加载、ID 校验、浏览器资源分支裁剪）、`server/app.mjs`（接口、会话、权限、状态流转、控制接口、异常控制、输入上限、静态文件白名单）、`server/main.mjs`（参数解析、就绪信息、优雅退出）
- [x] 2.2 编写 `defects/catalog.json`（8 个缺陷，覆盖 7 个必需类别）
- [x] 2.3 编写进程内单元测试：业务接口、锁定与停用、权限 403、分页与查询、表单接口校验、重置与令牌、503 异常、延迟、413/400/404、未知缺陷 ID 启动失败、每个缺陷在接口层或资源层的效果、清单与实现一致、浏览器资源不含缺陷信息、每种裁剪结果语法正确；验证测试通过

## 3. 页面

- [x] 3.1 实现 `public/index.html`、`app.js`、`styles.css`：登录、用户列表（分页、查询、卡片布局）、新建用户表单校验、权限控制的按钮、状态切换、错误提示与重试、移动端菜单；浏览器端缺陷用分支标记实现
- [x] 3.2 手工启动应用，用 Playwright 截图确认桌面与移动端页面可用（截图只作开发检查，不作为验收证据）

## 4. 测试资产与参考套件

- [x] 4.1 编写 `testops/` 下的需求、验收标准、测试用例和门禁策略（AI 编写，审核状态为 `in-review`）；验证 `node bin/testops.js validate examples/demo-target-app/testops --json` 退出码 0
- [x] 4.2 编写 `playwright.config.mjs` 与 `tests/*.spec.mjs` 参考套件，每个测试用例一个带标签的参考测试；编写单元测试检查用例与参考测试一一对应、测试资产中不含答案；验证测试通过

## 5. 基准自检

- [x] 5.1 实现 `scripts/lib/demo-benchmark.mjs`（结果解析与判定）及单元测试（全部符合、漏报、误报、未完成、应用启动失败）；验证测试通过
- [x] 5.2 实现 `scripts/verify-demo.mjs` 与 `npm run verify:demo`（进程启动与清理、`--list` 映射检查、`--repeat`、`--defect`、`--report`）；真实运行完整基准，结果全部符合，把日志与 JSON 保存到本 Change 的 `evidence/`
- [x] 5.3 失败路径的真实验证：临时把某个缺陷的检测用例从答案中移除或让应用启动参数错误，确认命令以非零退出码结束且没有残留进程；恢复后再次通过

## 6. 工程纳入与文档

- [x] 6.1 更新 `tsconfig.json`、`eslint.config.js`、`vitest.config.ts` 纳入示例应用；增加"`src/`、`bin/` 不引用 `examples/`"的测试；验证 `npm run verify` 通过
- [x] 6.2 编写 `examples/demo-target-app/README.md`（启动方式、模式与异常控制、重置、盲测规则与局限、合成账号说明）；按原样执行文档中的命令一次

## 7. 集成验证与归档准备

- [x] 7.1 运行 `npm run verify`、`npm run verify:install`（确认安装包不含示例应用、运行时依赖不变）、`openspec-cn validate add-demo-target-app --strict`，全部通过
- [x] 7.2 用 Node 24 官方二进制在临时目录运行 `npm run verify` 与 `npm run verify:install`，结果如实记录
- [x] 7.3 逐条核对 spec 中每个 Scenario 的对应测试或检查，连同运行环境、真实输出摘要、未验证项写入 `verification.md`
- [x] 7.4 更新 `CHANGELOG.md` 与 `docs/roadmap.md`（归档后为 `archived`），验证 `npm run check:governance` 通过
