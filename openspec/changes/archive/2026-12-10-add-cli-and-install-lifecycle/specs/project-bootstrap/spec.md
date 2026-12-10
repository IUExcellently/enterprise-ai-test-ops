## ADDED Requirements

### Requirement: 安全初始化独立项目
工具 SHALL 只在项目的固定测试区内初始化，不覆盖已有文件，不审批资产。

#### Scenario: 预演或重入
- **WHEN** 用户预演或重新初始化一致的模板
- **THEN** 工具 SHALL 不改变已有内容；符号链接与冲突在创建前拒绝

### Requirement: 只读诊断
诊断 SHALL 区分本地可核验项、缺失项与无法确认的能力。

#### Scenario: 未实际启动浏览器
- **WHEN** 检查 Web 能力但未启动浏览器
- **THEN** 工具 SHALL 返回未验证而不下载、执行或宣称就绪
