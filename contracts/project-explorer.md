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

## 从只有域名到可审核材料

| 用户意图或材料 | 路由 | 本步输出 |
|---|---|---|
| 查域名归属、摘要网页、只贴网址 | 不触发 | 不访问网站 |
| 测试网址、了解系统有哪些业务功能 | 黑盒 | 零请求入口预审；不要求源码和完整路由 |
| 源码或部分源码 | 源码或局部源码 | 在指定目录索引，未提供的模块保持未知 |
| 接口文档、Excel 用例、设计基准 | API、用例或设计 | 使用实际提供的材料，不猜接口或设计 |
| 同时给源码、文档等资料 | 混合 | 分开记录来源，不消解原资料冲突 |

`testops project-explore route "根据域名生成待审用例" --inputs url --json` 是本地确定性分流示例；输入类别可组合，不能代替授权。请用不含网址中的机密参数、身份凭证或账号的简短任务描述。无来源的模糊描述可能需要澄清；分流规则不等于真实宿主模型已主动选择 Skill。受支持的安装方式也不代表任一客户端的全部浏览器操作有可执行的授权边界。

**如何判断产出：** 同一个 URL 中选中的 Tab、Drawer、Dialog 和角色可能不同，不能只按 URL 计数。返还已发现的业务路径、未覆盖与权限阻塞范围，以及逐步预期的来源。“能选中专家”与“成功发送对话”是两个不同验收事项。当前 UI 看到的规则是观测，不是已确认需求；导入状态图与恢复检查点均不构成独立采证、人工签署或正式通过。未有原生宿主新会话或真实 MCP 接入实证时，明确标记待验收。

### 状态图与续接

`state-import <JSON> --save` 接收 `{version:1,targetId,maxStates,maxSteps,observations,actions}`，或已规范化的 `{digest,checkpoint}`。观测只接受 `routeId`、`roleId`、`viewportId` 与 `regions`、`facets`、`controls` 逻辑标识；不提交页面源码、DOM、表单值、凭证或可直接运行的脚本。最多 64 个状态、128 条转换；动作按观察顺序关联，下标一致。不同的标签、弹窗或选择状态由 `facets` 表达；不得把随机业务 ID 和时间当状态。导入只能核对结构和摘要，来源仍未验真。

`state-resume <成果摘要>` 只回读已知检查点。新观察经适用的批准另行取得后，`state-append <旧成果摘要> <JSON> --save` 可追加 `{action,observation}` 到新摘要，旧材料不改；不自动开浏览器、不重放、不恢复授权。用例草案里可用 `kind: "observation"`、`locator: "state:sha256:<状态ID>"` 和状态图成果摘要定位其依据，再以 `prepare --basis <成果摘要>` 核查对应节点；依旧是待确认特征而非正式预期。

### 与独立人工审签者交接

1. 用 `scope-signing <保存的范围摘要> <审签元数据JSON>` 导出人工核对文本、`message` 和签名输入 `signingBytesBase64`。元数据只包含 `reviewerId`、`issuedAtMs`、`expiresAtMs`、`nonce`（32 位小写十六进制），时间为 Unix 毫秒，最长 24 小时。
2. 由独立持有 Ed25519 私钥的审核者核对材料并签署：按 Base64 解码 `signingBytesBase64` 后对原始字节签名；回执为 `message` 的字段加 `signature`（不带填充的 Base64URL）。不要把私钥交给 AI、项目或此 CLI。
3. `scope-check <保存的范围摘要> <回执JSON> --reviewer <ID> --public-key <公钥PEM>` 只验证对指定公钥的签名。使用由审核者通过可信渠道单独提供的公钥；通过不等于建立生产信任，不写正式审批记录，不确认业务预期。
4. `scope-handoff` 在同样参数上加 `--plan <待审清单JSON>`。清单绑定 `packetDigest`、`scopeDigest`、`planDigest`、`scriptDigest`，以及 `caseIds`、`roles`、`targets`、`operations`、`evidence`、`stopConditions`、`maxOperations`、`maxDurationMs`；可缩小已签范围，不可越界或移除停止条件。本步不核实实际计划/脚本文件字节，不生成执行或采证许可。
