# 从表格创建本地待审用例

示例中的 CSV 是独立合成数据，不使用真实企业材料。

```sh
node bin/testops.js import-cases examples/spreadsheet-market/cases.csv --mapping examples/spreadsheet-market/mapping.json --json
node bin/testops.js import-cases examples/spreadsheet-market/cases.csv --mapping examples/spreadsheet-market/mapping.json --out market-draft --apply
node bin/testops.js validate market-draft/assets --json
```

- CSV 使用 UTF-8 逗号分隔，带引号字段可包含换行；映射行号是记录开始的物理行。XLSX 使用表中行号，一次明确选择一个 Sheet。列头可以自定义，重复匹配、缺少必要列或列头需要跨合并区推断时须重新确认。
- 用例选择及步骤裁剪由映射文件明确给出。throughStep 指非空步骤行的顺序号，expectedByStep 中的 line 指原始预期单元格内的物理行。无明确关联不自动配对；原文及未关联预期保存在 import-manifest.json。不自动推断复杂业务句子或拆开同一行内的两项动作。
- 默认只预演；实际导入仅创建新目录，并写入未审核、未自动化 TestCase 及独立 manifest。终止条件和排除动作由审核人员确认，**不是浏览器执行期的限制或运行批准**。不要把原表、摘要清单或草案默认分享给外部服务。
- 不能用导入结果替代正式断言与运行证据。下一阶段使用可信脚本和独立合成 SPA 验证「选中后停止、不发送」。

XLSX 需要本机可信 Python 3.8+（标准库，不安装第三方包）；需要显式选择解释器时，在受信本机环境设置 TESTOPS_XLSX_PYTHON 为绝对路径。CSV 无该依赖。XLSX 最多 4 MiB、32 张表，公式、宏、外部关系及超量包拒绝；数值按原始 OOXML 值保留，不模拟 Excel 显示格式。Windows 与 Linux 实机待验。

## 同源候选脚本与结果回填

testops table-review 接收清单以及 --source、--case-file 和 --config，为带候选脚本入口的待审批用例核对原表和实际脚本字节，生成逐预期链接。摘要不批准、不执行。正式首切片只接受单用例、本机合成环回目标、明确项目、零重试、无凭证及 90 秒以内；仍仅执行可信配置和脚本，不是脚本沙箱。

testops report 可用 --format csv --table-manifest <同一份清单> 只读输出 UTF-8 BOM CSV；可在 Excel 打开，不会生成 XLSX。按原表行和实际浏览器配置分开报告，缺失断言不当作通过，公式样式的文字按文本导出。请将 stdout 写至新文件，不覆盖原始工作簿。

当前安全停机：旧的 Playwright Test 表格正式入口会产生未批准的失败上下文，执行已在加载配置前暂停。可继续预审和只读回填历史正式记录；受信 Playwright Core 模式须另行开发及验收。

### XLSX 结果
在运行目录之外预留新路径，使用 testops report 跟随运行目录、--format xlsx、--table-manifest 同源清单和 --out <新.xlsx>。禁止链接或覆盖已有文件。使用纯文本单元格，不执行或输出公式、宏或外部链接；不适用的 XML 字符、无法无损表示的文本以及超限内容拒绝导出。当前一次导出固定一次运行，不伪造三轮汇总。
