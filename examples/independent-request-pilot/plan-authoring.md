# 独立作者可用的离线场景计划字段

本页描述数据契约，不包含测试案例、已知故障、预写脚本或评分真值。输入是业务原始需求和独立提供的路由白名单。每个候选场景提交一个 JSON 对象，根为 `scenarioVersion: 1` 和 `steps`（2–24 条、至少有一个断言）。不要写可执行代码。所有文本是固定合成数据，不能插入变量表达式或用户凭证。

| 操作 op | 附加字段 |
| --- | --- |
| navigate | path，必须是经审阅的 GET 完整相对路径 |
| fill | role（textbox）、name（可访问名称）、value（固定合成文本） |
| select | role（combobox）、name（可访问名称）、value（固定合成选项） |
| submit | name（按钮可访问名称）、method（GET 或 POST）、path（精确匹配独立清单，GET 查询不可临时拼接） |
| expect-value | role（textbox）、name、value（预期值） |
| expect-text | role（status、heading、cell、listitem、article 或 alert）、name、value（预期文本） |
| expect-no-horizontal-overflow | toleranceCssPx（0–2 的整数） |

报告每项方案覆盖的验收标准、预期、待确认定位、未覆盖条款及原因；不要把无法可靠生成的断言写成通过。可访问名称需以实际项目为准，文本公开要求并不证明定位存在。此预审格式当前不能叙述任意脚本、复杂动态参数、任意 CSS、明确禁止提交时的观察或整页视觉比对。草案不授予访问环境、运行或采证；真实执行必须单独审核。
