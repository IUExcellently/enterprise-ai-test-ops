# trusted-execution-integrity Specification

## Purpose
确保受信 Playwright 运行的结果可信：区分脚本断言与引擎异常，严格绑定版本化资产，保留已采集执行事实，并让无法核验的运行不能通过正式门禁。此能力不提供代码沙箱。

## Requirements

### Requirement: 执行异常不可放行
引擎错误、无法核验终结或固定引用失配的运行 SHALL 不得通过正式门禁；普通断言失败保留报告和证据。未经人工审核的任意 AI 生成脚本不得执行。

#### Scenario: 全局清理失败
- **WHEN** 测试断言通过但引擎在清理阶段报告异常
- **THEN** 运行 SHALL 记录不完整和已采集的用例结果，门禁不得放行。
