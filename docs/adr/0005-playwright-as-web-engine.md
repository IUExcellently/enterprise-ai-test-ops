# ADR-0005: Playwright 作为 Web 执行引擎

- 状态：Accepted
- 日期：2026-12-08

## 背景

需要一个确定性的 Web 与 API 测试执行和断言引擎，支持多浏览器、设备模拟、截图比对、Trace 和可扩展的结果采集。调研时点：Playwright 1.65.2、`@playwright/cli` 0.1.25、`@playwright/mcp` 0.0.86。

## 决策

- 使用 Playwright Test（Apache-2.0）执行 Web 与 API 测试；通过自定义 Reporter 采集结构化结果和证据路径，同时可输出内置的 JSON、JUnit 格式。
- AI 探索与脚本生成优先使用 `@playwright/cli`（有 `--json` 和会话能力）以及 Playwright MCP。
- Playwright Test Agents（planner、generator、healer）只作参考实现，不作为契约依赖：它生成的 agent 定义绑定具体 IDE、写死模型，并在每次升级时重新生成。
- 移动端模拟结果只能称为"浏览器模拟测试"，真机测试另行接入 Appium。
- 具体接入在后续的执行层 Change 中实现，本 ADR 只确定方向。

## 备选方案

- Selenium / WebdriverIO：生态成熟，但自动等待、Trace、截图比对需要额外组合多个工具。
- Cypress：浏览器覆盖与多标签页能力受限，部分功能依赖商业服务。
- Midscene.js、Stagehand 等 AI 驱动框架：依赖视觉模型 API，不适合作为确定性执行核心；Midscene.js（MIT）可作为可选的 AI 定位与视觉断言层。

## 取舍与后果

- 好处：多浏览器、设备模拟、Trace、截图比对、Reporter API 一站式提供。
- 代价：`@playwright/cli` 仍是 0.x，命令契约可能变化，必须锁定版本；截图基线受操作系统和字体影响，需要固定执行环境。
- 重新评估条件：Playwright 许可证或维护状态发生重大变化时。
