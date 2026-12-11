# 项目探索：输入、成果与人工审核

## 从一句话开始

在当前项目完成工具安装后，可对受支持的宿主说：“只读分析当前项目，给我待审核的测试用例，暂不访问或执行。”若只有域名，可以说：“先为这个域名准备黑盒探索范围，不自动打开页面，不发送或保存。”宿主负责语义理解；TestOps 在本地生成索引、校验草案和保存成果，不要求独立模型服务或 API Key。

```bash
testops skills install --tool qoder --project . --skill testops-project-explorer
testops project-explore index . --save --json
testops project-explore blackbox-plan example.invalid --save --json
testops project-explore api-plan https://example.invalid/api --openapi ./openapi.json --json
```

Codex、Claude Code、Qoder、Kiro 的项目级路径独立处理。同名自定义文件不会覆盖，未选择探索 Skill 时不替换原 Web SIT Skill。真实宿主的新会话发现和自动调用仍待验收；Multica、Dots 及其他宿主没有已验收安装适配。

## 校验结构化草案

这是由宿主产出、由用户复查的示例 JSON；下列摘要是假值，不代表真实需求文件：

```json
{
  "version": 1,
  "sourceId": "DOC-1",
  "sources": [{
    "id": "requirements-note", "kind": "requirement", "locator": "docs/requirements.md:12",
    "digest": "sha256:0000000000000000000000000000000000000000000000000000000000000000"
  }],
  "features": [{"id": "market", "module": "专家市场", "title": "浏览目录", "sourceIds": ["requirements-note"]}],
  "claims": [{
    "id": "catalog-visible", "featureId": "market", "subject": "目录可见",
    "statement": "打开市场后显示目录", "sourceId": "requirements-note"
  }],
  "cases": [{
    "id": "browse-market", "featureId": "market", "title": "从侧栏查看目录",
    "testType": "ui", "category": "functional", "priority": "high",
    "steps": [{"id": "open-market", "action": "从侧栏打开市场", "claimId": "catalog-visible"}]
  }]
}
```

```bash
testops project-explore prepare ./project-draft.json --basis <可选的已保存索引或页面地图摘要> --save --json
testops project-explore show <草案摘要> --json
testops project-explore export <草案摘要> --format xlsx --out project-review.xlsx
testops project-explore delta <上次索引摘要> --project . --json
```

生成草案时会另附 14 类防御性待审清单：未找到依据时标记未知，不发起安全探测，也不证明漏洞或防护有效。

本地成果位于 `.testops/explorer`，不覆盖原始资料。导出可选 `json|outline|csv|xlsx|md`，`outline` 输出既有 `testops draft` 的 JSON 输入；所有格式写到私有 `exports`；不应将含业务内容的成果、日常资料或身份凭证提交到 Git。用例状态永远是待审，引用声明、字节匹配、“已生成用例”和“通过测试”含义不同。观测、推断与来源冲突不自动生成权威业务期待。

## 批量范围审核

`scope <草案摘要> <选择JSON> --save` 生成阶段 D 的待签材料。选择的 `includedCases` 和 `excludedCases` 必须构成完整、互斥的用例集；`roles`、`targets` 只填逻辑标识，不填账号秘密。必填键还包括 `operations`、`forbiddenOperations`、`stopConditions`、`evidence`、`maxOperations`、`maxDurationMs`。例如可以允许 `observe`、`navigate`、`search`、`filter`、`select`，明确停止于 `before-submit`。发送、提交、审批和主动安全探测不在此阶段允许范围。

受信宿主可以独立验证 Ed25519 并绑定下一阶段计划与脚本摘要。项目 JSON 不可指定公钥。签过的 D 阶段不是脚本准入、正式执行或采证授权；本版 CLI 不提供任意正式运行或通用宿主自动浏览。

## 黑盒及服务限定

只给 URL 或域名就可以生成目标待审材料，不要求源码。内部工程适配只观察当地合成应用中逐页授权、同源、页面可见且预先确定无副作用的链接，不搜隐藏路径、不点按钮、不填登录、不调用猜测接口。未访问部分不计通过。页面地图能以 `page-import <计划JSON> <地图JSON> --save` 复核结构与预算，导入依然不证明采集真实或已经授权。只给 API 地址而没有明确接口契约时，输出未知，不发送请求。
