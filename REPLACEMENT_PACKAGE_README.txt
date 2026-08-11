ZERO2 完整代码替换包（2026-08-11）
====================================

目标目录：C:\Users\Lu\Downloads\zero2-mvp

本包包含：
- Audit 条目详情和实体日志入口
- Background job 详情和对应日志
- Admin 可删除 Filter profiles / saved views
- Admin 管理 Clinical One client ID / secret 的后端与 UI
- Clinical One 凭证文件的受限自动查找
- Clinical One v6 全项目 TEST Full / Incremental / Reprocess 运行边界
- Browser UAT 的默认 Stage 1 monitoring 标签修复
- CLINICAL_ONE_SYNC_CONTROL.bat 启用/关闭同步控制

本包不包含：
- .env
- clinical_one.json 或任何 client ID / client secret
- 本地 UAT acceptance JSON
- 数据库、Subject 数据、日志、报告或备份
- 真实 Subject 验证说明

覆盖安装
--------

1. 先关闭正在运行的 ZERO2 命令窗口。建议备份当前项目目录。
2. 在 PowerShell 7 中执行：

   Set-Location "C:\Users\Lu\Downloads"
   Expand-Archive `
     -LiteralPath ".\zero2-mvp-final-code-sync-control-20260811.zip" `
     -DestinationPath ".\zero2-mvp" `
     -Force

3. 安装依赖并重建：

   Set-Location "C:\Users\Lu\Downloads\zero2-mvp"
   npm ci
   npm --prefix web ci
   docker compose up -d --build
   npm run dev:verify

如果 Docker 报 dockerDesktopLinuxEngine 不存在，请先启动 Docker Desktop，
确认左下角显示 Engine running，再重新执行第 3 步。

BAT 启停同步
-----------

双击项目根目录的 CLINICAL_ONE_SYNC_CONTROL.bat：

- 选择 1：启用所有可访问 Subject 的 Clinical One TEST 同步能力。
  需要输入 ENABLE_ZERO2_ALL_SUBJECT_TEST_SYNC。
  此操作不会自动发起同步，也不会自动开启定时任务；之后可在 UI 手动点击
  Full sync 或 Incremental sync。

- 选择 2：关闭 Clinical One 同步并恢复 fail-closed。
  需要输入 DISABLE_ZERO2_CLINICAL_ONE_SYNC。
  此操作同时关闭数据库中的自动同步计划，但不会删除 Subject、Filter、Audit、
  Snapshot、日志、凭证文件或 UAT acceptance。

启动同步需要：
- Docker Desktop 正在运行；
- 项目已有有效 .env；
- 外部 clinical_one.json；
- config\clinical-one\uat-acceptance 下已有有效 v6 TEST acceptance JSON。

凭证默认只检查固定位置，不会递归扫描磁盘：
- C:\Users\Lu\Downloads\clinical_one.json
- C:\Users\Lu\Downloads\clinical\clinical_one.json
- 项目根目录或 config 目录
- C:\Users\Lu\Downloads\zero2-runtime-secrets\clinical_one.json

如果在项目内部发现有效凭证，脚本会先复制到项目外的
C:\Users\Lu\Downloads\zero2-runtime-secrets\clinical_one.json；运行结束后应删除
项目内原始凭证，避免误提交 Git。

验证结果
--------

- 后端：499 tests passed
- 基础/契约：100 tests passed
- 前端：51 tests passed
- 后端与前端生产构建：passed
- Contract / scope / security / Prisma / lint：passed

当前执行环境没有 Windows PowerShell 和 Docker Desktop，因此 BAT/Compose 的真实
Windows 启停仍需在目标电脑执行一次；仓库内已包含静态回归检查和失败回滚逻辑。
