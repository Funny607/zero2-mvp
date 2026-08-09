# Clinical One Batch 7K：批准受试者受控 UAT

日期：2026-08-09

状态：代码与本地自动测试已完成；真实 TEST tenant 执行必须在固定的 Windows/Docker 环境中由操作者完成。

## 为什么需要 Batch 7K

Batch 7I 的真实增量运行已经证明 OAuth、事件 API、任务执行和安全清理可用，但夜间窗口没有新事件，因此结果只能是 `INCOMPLETE_NO_SUBJECTS`。这个结果不能证明 subject 详情、v4 映射、本地快照、Stage 1 投影和 Dashboard 的完整数据链。

Batch 7K 允许操作者输入一个已在 Stage B 只读探针中通过的、明确批准的 TEST Subject Number。系统只解析并处理这一个 subject，不依赖测试时段恰好出现新事件。

Batch 7K 是独立的组件 UAT，不替代 Batch 7I/7J 的正常增量验收，也不会生成或修改 Batch 7J 验收记录。

## 安全边界

- 仅允许本地 `development` / `test`、ZERO2 TEST study、API source 和已发布 v4。
- 仅允许一次手动 `REPROCESS`，禁止 `INCREMENTAL`、`FULL`、schedule 和 production。
- 通过 exact Subject Number 查找；查不到时安全失败，不尝试模糊匹配。
- 只处理一个 subject；发现或处理计数不是精确 1 时报告失败。
- `REPROCESS` 不推进正常增量 cursor；运行前后 cursor 必须完全相同。
- job attempt 与 Clinical One HTTP retry 都限制为 1，schedule 和状态重算保持关闭。
- 运行后恢复基础 API gate、schedule、v1 映射选择，并移除容器中的凭据和 subject selector。
- 报告不包含 Subject Number、Subject ID、site、临床字段值、凭据、token、原始响应或原始 run/job ID。
- 系统仍然只读 Clinical One；所有写入仅发生在本地 ZERO2 test database。

## 一键运行

先确认本地 stack 健康：

```powershell
Set-Location "C:\Users\Lu\Downloads\zero2-mvp"
npm run dev:verify
```

然后运行：

```powershell
Set-Location "C:\Users\Lu\Downloads\zero2-mvp"
.\scripts\run-clinical-one-approved-subject-uat.ps1
```

脚本会要求：

1. 输入与成功 Stage B 相同、并已批准用于 TEST 的 Subject Number；
2. 输入精确确认词 `RUN_ZERO2_APPROVED_SUBJECT_UAT`。

凭据默认只从仓库外的 `..\clinical_one.json` 读取。也可显式传入已批准的外部路径和 subject：

```powershell
.\scripts\run-clinical-one-approved-subject-uat.ps1 `
  -CredentialPath "C:\Users\Lu\Downloads\clinical_one.json" `
  -ApprovedSubjectNumber "<approved TEST Subject Number>" `
  -TimeoutSeconds 600
```

不要把真实 Subject Number 写入命令脚本、Git、`.env`、截图或消息；交互输入优先。

## PASS 条件

脱敏报告保存在 `reports\clinical-one-approved-subject-uat`，并且只有以下条件全部满足时才是 `PASS`：

- 精确批准 selector 与窄范围运行时被验证；
- 一次手动 API `REPROCESS` 成功；
- 恰好发现并处理一个 subject，失败数为 0；
- snapshot 与 Stage 1 projection 成功，attempt 为 1 且无错误记录；
- Dashboard `lastSyncAt` 已反映本次成功运行；
- 正常增量 cursor 未改变；
- enqueue、mapping、schedule 审计记录存在；
- 五项 fail-closed cleanup 全部通过。

任何检查失败都会得到 `FAILED`，不会降级为部分通过。

## 执行后下一步

把完整脱敏 JSON 报告发回检查即可。不要发送凭据文件、ID/secret、token、subject 信息、原始 API 内容、Docker 日志或数据库导出。

- `PASS`：证明指定 TEST subject 的 API → v4 → 本地持久化 → Stage 1 → Dashboard 组件链路可用；下一步仍需在有真实事件的窄窗口重新运行 Batch 7I，取得正常增量 `PASS`，然后才可进入 Batch 7J 验收。
- `APPROVED_SUBJECT_NOT_FOUND`：确认输入的是成功 Stage B 使用的同一个 TEST Subject Number，不要猜测或遍历 subject。
- 其他 `FAILED`：仅返回脱敏 phase/code 和 cleanup；不要手工改 cursor、数据库或开关。
