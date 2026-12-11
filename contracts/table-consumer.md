# Alpha.4 固定合成表格消费者试用

本文走的是安装后公开命令。它只支持随包提供的「选中北风助手即停止」合成场景，不是另一台电脑已经验收、通用 Excel 批处理、真实企业 SIT 或远程发布的证明。不要提供企业地址、聊天账号或私人浏览器会话。

## 安装及环境

- Node.js 22.12.0+。消费者正式执行首轮只支持 macOS 上位于标准系统应用目录并通过签名核对的 Google Chrome；不使用个人浏览器配置。CLI 自带锁定的 Playwright Core，不替用户下载浏览器。
- CSV 不需要 Python。正式 XLSX 重验使用系统 `/usr/bin/python3`，需要可信 Python 3.8+；普通导入可按原有文档选择解释器，不改变正式要求。
- 拿到候选包时用发布记录中的独立 SHA-256 对照 `shasum -a 256 ./ai-testops-0.2.0-alpha.4.tgz`，核对来源提交和清单。这不是发布地址。只有在候选实际冻结后才使用下列命令：
  ```sh
  PREFIX="$HOME/.local/ai-testops-alpha4"
  npm install --ignore-scripts --global --prefix "$PREFIX" ./ai-testops-0.2.0-alpha.4.tgz
  export PATH="$PREFIX/bin:$PATH"
  testops --version
  testops doctor --profile core --json
  testops table-core-consumer --fixture
  ```
- 需要宿主 Skill 时，先用 `testops setup --project <独立工作区> --tool qoder --json` 查看预演。只有确认后才加 `--apply`；安装 Skill 不证明模型实际调用，正式执行不依赖 MCP。

## 从表格到人审

1. 在隔离运行账户的私有目录放置合成表格和映射，由 `testops import-cases ./cases.xlsx --mapping ./mapping.json --out ./draft --apply` 生成草案。CSV 将扩展名换为 `.csv`。
2. 创建私有运行目录和资产目录；在资产目录放入导入的用例及合法的门禁资产。准备 `input.json`：字段与 `table-core-preflight` 相同，夹具和静态资源摘要取自安装命令 `table-core-consumer --fixture`。目标为拟由运行器独占的 `http://127.0.0.1:<空闲端口>/`；不要先开启应用服务。
3. 使用 `testops table-core-consumer ./input.json --mapping mapping.json --prepare-case` 取得 `caseAsset`。将该待审对象放入最终资产目录，替换该目录中同 ID 的草案副本；原表、映射及原导入清单不改。用 `testops validate <最终资产目录> --json` 校验。
4. 先用 `testops table-core-preflight ./input.json --json` 检查一般材料，再用 `testops table-core-consumer ./input.json --mapping mapping.json --review > review.json` 生成审签摘要。后者重算原表及映射，核对内置夹具并读取已安装 Chrome 的指纹。审核需核对审批轮次、两个视口、90 秒、禁止发送及允许采证，不是只看摘要字符串。

## 独立签署及正式执行

正式运行用户必须是独立受信 macOS 账户，AI 进程不能在该账户执行命令或改动它的 Node、安装目录、环境配置、工作区或账本。单一普通账号下的终端提示或同一 AI 进程自签，不满足该部署方式。需要管理员准备系统目录；AI TestOps 不自动申请 sudo、创建系统账户或读取审批人的私钥。

管理员在系统 `/etc/ai-testops` 下建立根用户所有且非组/他人可写的 `table-core.json`，格式为 `version:1`、专用运行账户的数字 `runnerUid`、独立 `reviewerId` 与该审核人的 Ed25519 PEM 公钥 `reviewerPublicKey`。同目录的 `table-core-ledger` 必须归专用运行账户且权限为 `0700`，系统父目录保留管理员控制。轮次标记不清理、不返还、不移目录。工作区、最终资产目录、运行目录由独立运行账户拥有，权限为 `0700`。

审批者在独立可信环境读审查材料后，对以下字段构成的对象签名：`authority` 为 `ai-testops-table-consumer-v1`，`reviewDigest` 精确复制待审材料摘要，`nonce` 为新生成的 32 位小写十六进制随机值，`round` 为一个单独批准的轮次（1 正常／2 故障／3 恢复），`approvedAt` 与 `expiresAt` 为含毫秒的 UTC ISO 日期，最多有效 1 小时。对按键名字典序排列的紧凑 JSON UTF-8 字节做 Ed25519 签名，base64url 无填充的 `signature` 作为额外字段写入 `grant.json`。只将签好的公开授权文件交给运行账号，私钥不交给项目、助手或执行器。延期或改变任何审核项必须重新签署；当前包不附带私钥、不替人签署。

```sh
testops table-core-consumer ./input.json --mapping mapping.json --approval grant.json
```

如果提示 `independent-table-approval-required`，先由管理员检查独立账户、信任根及签名有效性，不要换同账户自签或放宽权限。启动后中断时先读账本和已有运行，不重放同一授权。端口已占用、浏览器版本漂移、证据容量不足或授权过期时不能判通过。

## 正式报告、回归与回滚

```sh
testops gate '<run-dir>' --json
testops report '<run-dir>' --format html > result.html
testops report '<run-dir>' --format csv --table-manifest ./draft/import-manifest.json > result.csv
testops report '<run-dir>' --format xlsx --table-manifest ./draft/import-manifest.json --out ./result.xlsx
testops regression '<故障-run-dir>' '<恢复-run-dir>' --case '<用例-ID>' --configuration desktop
```

为每轮保留独立文件和原生 Run ID，不手工覆盖运行目录；输出故障不应改写业务事实。升级前保留原签名验证材料、项目资产和旧包；安装或回滚同一已核验字节到专用前缀，回滚后再查版本、`doctor` 和历史报告，不重建或删除旧证据。

安装后正式消费者运行、同包升级回滚及另一台电脑第二次验收均必须记录各自证据；运行未完成时不得标为通过。
