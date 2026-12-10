# web-plan-review Specification

## Purpose
通过离线回执让审核人核对浏览器未来拟访问的合成目标、视口、操作和拟采证据；回执不启动浏览器或授权执行。

## Requirements

### Requirement: 离线预审有界的 Web 计划
系统 SHALL 仅解析通过既有 profile-v1 声明式规则的计划；要求显式指定 IPv4 回环目标及一至四个不重复的规范视口，宽 240 至 1920、高 240 至 1440，仅支持 summary 或 failure-screenshot 拟采策略。

#### Scenario: 输入符合约束
- **WHEN** 用户提交有效计划、准确目标及两个有序视口
- **THEN** 系统离线列出按序操作，将 fill 和 click 标为潜在写入，不把导航描述为无副作用

#### Scenario: 输入超出范围
- **WHEN** 目标不是显式 IPv4 回环、视口重复或越界、操作或证据策略不受支持
- **THEN** 拒绝预审，不访问目标，也不输出成功回执

### Requirement: 预审回执不得替代执行授权
系统 SHALL 将原始计划字节摘要、准确目标、视口顺序及拟采策略绑定到独立的预审摘要，支持 JSON 输出。回执不是既有 plan 执行摘要、授权或执行证据。

#### Scenario: 审查范围变化
- **WHEN** 同一计划改变视口次序、目标或拟采策略，或原始计划字节发生变化
- **THEN** 生成不同预审摘要，不继承先前结论

#### Scenario: 申请失败截图
- **WHEN** 预审选择 failure-screenshot
- **THEN** 仅披露拟采策略，不启动浏览器、不产生截图、不执行 UI 测试
