## ADDED Requirements

### Requirement: 接入范围可预演
入口 SHALL 检测运行时、宿主、依赖与冲突，并明确将修改的范围；未经授权不得修改配置。

#### Scenario: 浏览器未实际启动
- **WHEN** 仅执行预演或只读诊断
- **THEN** 报告 SHALL 把浏览器实跑标为未知，且不安装无关功能。
