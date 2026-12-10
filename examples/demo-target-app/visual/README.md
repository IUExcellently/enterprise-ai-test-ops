# UI 遮挡：桌面与窄屏的独立验证

本目录不加入原示例的 15 条参考用例。用三个合成用例，在同一台机器的 Chromium 上分别运行 1440×900 和 390×844；窄屏不是真机。浏览器探测不执行点击或提交，可能滚动目标到视口中。测试只接受本机回环示例，不访问生产。原应用的登录按钮用于正常探测；独立的同源 /visual-probe.html 以原生表单、对话框和 CSS 固定底栏构造对照，不改登录页或放宽 CSP。

先按上级 README 启动示例服务（本例端口 4199），从项目根目录运行：

```bash
node bin/testops.js run examples/demo-target-app/visual/assets \
  --playwright-config examples/demo-target-app/visual/playwright.config.mjs \
  --base-url http://127.0.0.1:4199 --allow-unreviewed --secret-env DEMO_UI_COVER --runs-dir /tmp/testops-visual-runs
```

正常对照期望 6 Passed；再次运行，在命令前加入 `DEMO_UI_COVER=1`（保留命令中的 `--secret-env DEMO_UI_COVER`，否则子进程不会收到合成开关）：此时业务用例 `tc-visual-001` 在两个视口应当都 Failed（期望 reachable，实际 occluded），其他 4 个执行仍应通过。单独的遮挡自检是探测器正向验证，不是业务放行。运行标注为探索性，不代表质量门禁通过。以 `testops validate <运行目录>` 核验证据；默认截图和失败 Trace 为机密未脱敏，不要上传。

在本地安装本包的 Playwright 项目中复用（不是只将 CLI 全局安装）：

```js
import { probeClickReachability } from 'ai-testops/playwright/ui-occlusion';
expect(await probeClickReachability(page.getByRole('button', { name: '提交' }))).toBe('reachable');
```

返回 `reachable`、`occluded`、`missing`、`ambiguous`、`hidden`、`disabled` 或 `inconclusive`。只有 `reachable` 满足“可点”的断言。时限参数为 50–10000ms（默认 1000ms），用于试点按；失败诊断另需短时间。不可诊断不意味着无遮挡。只检测控件参与点击，不评估透明装饰、文字像素、颜色及视觉回归；跨框架、Shadow DOM、裁切或局部遮挡可能只得到不确定。只给显式期望可操作的控件加断言，避免把正常模态背景当作缺陷。

对于“文字被盖住但仍能点击”，请使用独立的[区域像素样例](pixel/README.md)，不要用可达性探测替代截图判断。
