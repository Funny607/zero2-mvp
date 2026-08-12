ZERO2 客户最终版完整部署包（2026-08-12）
=========================================

发布文件：zero2-mvp-customer-final-windows-20260812-v5.zip
目标目录：C:\Users\a1530\Downloads\zero2-mvp

本包包含 BUG-01～BUG-16 修复和最终 CUSTOMER
Profile。Clinical One 凭证管理、API、Full/Incremental/Reprocess、计划控制、日志、
Filter 生命周期、用户管理和运行监控能力均已启用；自动计划首次保持停止。

v5 修复了 v4 在全新数据库中错误要求存在 PYTEST 测试站点、导致最终数据库验收失败
的问题。CUSTOMER 部署现在只校验正式初始站点 Z08；开发/UAT Profile 仍要求 PYTEST。
同时排除了 Web 子目录的 node_modules 和 dist，显著缩小 Docker 构建上下文。
安装无论成功或失败都会清除含一次性 Admin 引导密码的迁移容器元数据。

客户 Profile 允许 Clinical One API capability 为 ON，同时继续强制初始计划和全部测试
开关为 OFF。它使用独立且稳定的 zero2-mvp-customer Compose 项目名。

本包不包含 Client ID、Client Secret、OAuth Token、.env、数据库、Subject 数据、
上传、日志、报告或备份。首次安装创建用户指定的 Admin，不创建演示账号。

请先阅读：WINDOWS_FRESH_DEPLOYMENT.md

最短安装命令：

  Set-Location -LiteralPath "C:\Users\a1530\Downloads\zero2-mvp"
  Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force
  .\INSTALL_ZERO2.ps1 -WaitTimeoutSeconds 1200

安装器随后提示输入 Admin Email，并安全提示输入两次 Admin 密码。

打开：http://127.0.0.1:8080

未添加凭证：Awaiting Clinical One credentials
添加有效凭证：Clinical One Ready

不要执行 docker compose down -v；该命令会删除持久 Volume。
