# Clinical One Batch 7J：UAT 验收证据门

日期：2026-08-08

状态：代码、测试和操作流程已实现；真实验收记录仍未创建。一次真实 Batch 7I 已安全执行，但窄窗口没有 subject，因此结果是 `INCOMPLETE_NO_SUBJECTS`，不是可验收的 `PASS`。

## Batch 7J 解决什么问题

发布映射和打开 API 开关本身不足以证明真实数据链路已通过验收。Batch 7J 增加第二个、相互独立的运行时门：只有经严格校验的 Batch 7I 脱敏 `PASS` 报告，才能生成一份不可变验收记录。

该记录只批准以下范围：

- ZERO2 Clinical One TEST study；
- 已发布的 Stage 1 映射 `zero2-test-stage1-1.0.0.37-v4`；
- 手动 `INCREMENTAL` 同步。

以下范围明确保持未批准：

- `FULL` 同步；
- `REPROCESS`；
- 自动定时同步；
- production 模式同步。

Batch 7J 不修改 UI，不读取 `../clinical_one.json`，不调用 Clinical One，不创建虚假的 `ACCEPTED` 记录，也不修改 `.env` 或数据库中的开关。

Batch 7K 的批准受试者 `REPROCESS` 报告也不能输入这个验收器。它只验证 subject 组件链路；Batch 7J 继续只接受正常手动 `INCREMENTAL` 的 Batch 7I `PASS` 报告。

## 严格证据校验

`src/clinical-one/clinical-one-uat-acceptance.ts` 对报告执行精确结构校验。未知字段也会被拒绝。主要条件包括：

- `overall` 必须为 `PASS`，且 `sensitiveDataIncluded` 必须为 `false`；
- 映射版本、状态和 SHA-256 必须精确等于已审核的 v4；
- 17 个规定检查必须各出现一次、顺序正确且全部为 `PASS`；
- 必须是一次手动 API 增量运行，窗口为 1–3600 秒；
- 至少发现一个 subject，且发现、处理、失败、变化/未变化计数一致；
- job attempt 必须为 1，错误记录必须为 0；
- Dashboard 计数必须是非负安全整数，各状态总和必须等于总 subject 数；
- 运行后的 Dashboard `lastSyncAt` 必须存在且为有效 UTC 时间；
- 五项清理结果必须全部为 `true`。

报告通过后会计算规范化 JSON 的 SHA-256。验收记录只保留报告指纹、单向 run reference、窗口秒数和批准范围，不包含 subject ID/number、站点、临床值、凭据、token 或原始响应。

## 双重运行时核验

第一层位于同步控制面：

- status 返回脱敏的验收状态和批准范围；
- 未选择验收记录、指纹不匹配或记录结构被修改时，手动 API 同步不可运行；
- 即使手动增量已批准，`FULL`、`REPROCESS` 和启用 schedule 仍被拒绝；
- 已遗留的到期定时任务也不会入队，并记录 `AUTOMATIC_SCHEDULE_NOT_APPROVED`。

第二层位于 `ApiClinicalOneSyncSource`：

- Worker 再次读取并校验相同的记录 ID 和规范化 SHA-256；
- 再次核验 study、mode、映射、execution 和 trigger；
- 这些检查在创建 Clinical One 客户端、读取凭据或发出网络请求之前完成。

以下安全错误是不可重试的：

```text
UAT_ACCEPTANCE_NOT_CONFIGURED
UAT_ACCEPTANCE_INVALID
CONTROLLED_UAT_CONFIGURATION_INVALID
SYNC_EXECUTION_NOT_ACCEPTED
AUTOMATIC_SCHEDULE_NOT_APPROVED
```

## Batch 7I 的窄范围例外

Batch 7I 必须先运行，才能产生验收证据。因此 Batch 7J 保留一个只用于建立证据的窄范围例外。它只在以下条件全部满足时有效：

- `C1_UAT_ACTIVE=true`；
- Node 环境是本地 `development` 或 `test`；
- ZERO2 TEST study/mode、API source、精确 v4；
- schedule 关闭；
- 窗口最多 60 分钟；
- job attempt 和 Clinical One 客户端重试都限制为 1；
- 没有预先选择验收记录。

任一条件变化都会得到 `CONTROLLED_UAT_CONFIGURATION_INVALID`，不会降级为普通 API 运行。

## 在固定本地目录执行

先运行 Batch 7I。更新后的包装器会把脱敏报告保存到被 Git 忽略的目录，并在终端打印完整路径：

```powershell
Set-Location "C:\Users\Lu\Downloads\zero2-mvp"
.\scripts\run-clinical-one-stage1-uat.ps1
```

只有报告的 `overall` 为 `PASS` 且五项 cleanup 都为 `true` 时，才进入验收步骤。选取刚生成的文件：

```powershell
$report = Get-ChildItem ".\reports\clinical-one-uat\stage1-uat-*.json" |
    Sort-Object LastWriteTime -Descending |
    Select-Object -First 1

if (-not $report) {
    throw "没有找到 Batch 7I 脱敏报告。"
}

$summary = Get-Content -LiteralPath $report.FullName -Raw | ConvertFrom-Json
$summary | Select-Object overall, generatedAt, sensitiveDataIncluded, cleanup
```

项目团队审核后，创建一次性记录：

```powershell
.\scripts\accept-clinical-one-stage1-uat.ps1 `
    -ReportPath $report.FullName `
    -AcceptanceId "zero2-stage1-uat-20260808" `
    -AcceptedBy "ZERO2_PROJECT_TEAM"
```

脚本要求输入精确确认词 `ACCEPT_BATCH7I_PASS`。记录写入：

```text
config/clinical-one/uat-acceptance/<acceptance-id>.json
```

已存在的同名文件不会被覆盖。命令会打印记录指纹和下一步所需的两个非秘密配置值：

```text
C1_SYNC_UAT_ACCEPTANCE_ID
C1_SYNC_UAT_ACCEPTANCE_FINGERPRINT
```

不要手工编辑生成的 JSON。任何修改都会改变指纹并使运行时拒绝它。

## Batch 7J 完成后的状态

即使真实记录创建成功，以下基础值仍应保持不变，直到单独批准下一批激活工作：

```text
C1_API_SYNC_ENABLED=false
C1_SYNC_SCHEDULE_ENABLED=false
C1_SYNC_MAPPING_VERSION=zero2-test-stage1-1.0.0.37-v1
```

因此，“报告通过”“创建验收记录”和“允许日常手动同步”是三个分开的决定。Batch 7J 只完成前两项的安全机制，不自动完成第三项。

## 下一步

1. 在固定 Windows/Docker 本地环境执行 Batch 7I，并获得真实 `PASS` 报告。
2. 把完整脱敏报告交回检查；不要发送 `clinical_one.json`、ID、secret、token、subject 信息、原始响应或数据库导出。
3. 项目团队确认后运行 Batch 7J 验收命令，并保存记录 ID 与指纹。
4. 使用 `scripts/enable-clinical-one-manual-test-sync.ps1` 执行“只允许手动增量 TEST 同步”的受控激活；自动 schedule、FULL、reprocess、production 继续保持关闭。
5. 需要恢复基础安全状态时运行 `scripts/disable-clinical-one-manual-test-sync.ps1`。
