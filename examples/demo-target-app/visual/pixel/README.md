# 区域像素：可点击不等于文字可见

这个独立的本机验证回答一个具体问题：当不接收指针事件的色块盖住 “SAVE” 字样时，即使点击探测仍通过，截图比较能否发现问题？页面只包含静态 HTML、同源 CSS 和自绘矢量字形，没有 JavaScript、远程字体、真实账号或凭证。

## 复现

需仓库开发依赖、项目锁定的 Chromium 和预构建 CLI。当前随附两张合成图绑定 macOS arm64 的特定系统/浏览器版本，其他渲染环境不同会拒绝；不能为通过测试自动覆盖参考图。先在仓库根目录启动独立样例：

```bash
node examples/demo-target-app/visual/pixel/serve.mjs 4207
```

在另一个终端运行（用服务实际输出的回环地址）：

```bash
node bin/testops.js run examples/demo-target-app/visual/pixel/assets \
  --playwright-config examples/demo-target-app/visual/pixel/playwright.config.mjs \
  --base-url http://127.0.0.1:4207 --allow-unreviewed --secret-env DEMO_PIXEL_COVER --runs-dir /tmp/testops-pixel-runs
```

- **正常、重复、恢复：** 不设置 `DEMO_PIXEL_COVER`。桌面与窄屏各有一条通过记录。
- **遮住文字：** 在同一命令前加 `DEMO_PIXEL_COVER=1`（保留命令中的 `--secret-env DEMO_PIXEL_COVER`，否则子进程不会收到合成开关）。两次试点按仍应可达；两条保存按钮区域的截图断言均应失败，需要保留 expected / actual / diff 和失败 Trace。
- 这只验证 Playwright 固定局部区域在 `maxDiffPixels: 0, threshold: 0` 下的差异，不证明其他页面、动态内容、真机或其他浏览器表现正确。原始截图、预期图、差异及 Trace 按既有运行证据规则保存，不外传。
- `synthetic-fixtures/` 全部来自生成的合成测试页面，清单标 `synthetic-fixture`。这不是人审记录，套件读取 TestOps 已落盘的运行目的，非探索运行即停止；不能拿这两张图直接做正式产品验收。

## 候选与正式审核的界限

`node examples/demo-target-app/visual/pixel/capture-candidate.mjs http://127.0.0.1:4207` **只创建候选**：在新的私有临时目录生成两张图片和清单，绝不覆盖原图，也不会写入批准记录。没有授权的运行时不可自行将候选晋升。

仓库内的 `src/adapters/playwright/visual-baseline.ts` 提供两个分开的校验入口。正式比较前，测试宿主应把候选 PNG、清单、独立计算的当前渲染环境传给 `verifyApprovedVisualReference`，另一参数是单独受控审核渠道提供的审批记录。只有验证成功才可对返回的已核验字节执行比较；拒绝时没有可比较的字节。此处是适配层契约，不是已发布的公开包子路径、审批系统或自动核实身份服务。

合格记录需 `schemaVersion: 1`、`kind: VisualBaselineApproval`、`status: approved`、`reviewerType: human`、合法 `reviewerId` 和 UTC `approvedAt`，以及 `bindingDigest`。后者绑定基线键、版本、图片的 SHA-256 和完整渲染环境：浏览器与驱动版本、操作系统版本及架构、项目和视口、DPR、自绘字形、HTML/CSS 摘要、区域、配色。审核人应看到候选图和环境，审核记录须从可信渠道取回；这些字段和哈希不能独自认证身份，页面、需求文档或图片自称“已批准”无效。

合成验证仅使用另一入口 `verifySyntheticVisualFixture`，不能得到正式批准的结果。验证通过后，把同一份字节复制到当次运行临时目录再交给截图断言；配置固定 `updateSnapshots: 'none'`，运行时再次核对，不能使用自动更新参数。哪怕出现画面差异也不会改写参考图。
