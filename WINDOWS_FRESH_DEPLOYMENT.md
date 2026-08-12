# ZERO2 客户最终版：全新 Windows 电脑部署手册

适用发布包：`zero2-mvp-customer-final-windows-20260812-v5.zip`

目标目录：`C:\Users\a1530\Downloads\zero2-mvp`

本包包含完整 Web、API、Worker、PostgreSQL、迁移、BUG-01～BUG-16 修复、
客户 Clinical One Profile、测试及备份/恢复/诊断脚本。包内不含 Client ID、
Client Secret、OAuth Token、`.env`、数据库、Subject 数据、上传、日志或备份。

## 1. 全新电脑安装前置软件

以管理员身份打开 Windows PowerShell，执行：

```powershell
wsl --install
wsl --update
wsl --set-default-version 2

winget source update
winget install --exact --id Microsoft.PowerShell --accept-package-agreements --accept-source-agreements
winget install --exact --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
winget install --exact --id Docker.DockerDesktop --accept-package-agreements --accept-source-agreements

Restart-Computer
```

重启后从开始菜单打开 **PowerShell 7**，启动 Docker Desktop：

```powershell
Start-Process "$Env:ProgramFiles\Docker\Docker\Docker Desktop.exe"
```

完成 Docker Desktop 首次初始化并等到 Engine Running，然后检查：

```powershell
$PSVersionTable.PSVersion
node --version
npm --version
wsl --status
docker --version
docker compose version
docker info
```

要求：PowerShell 7、Node.js `>=22.22.0`、npm `>=10.9.0`、Docker Compose v2，
且 `docker info` 必须成功。

## 2. 校验、解压并安装

以下命令面向没有部署过 ZERO2 的全新电脑。开始前，目标目录
`C:\Users\a1530\Downloads\zero2-mvp` 不应存在。

把 ZIP 和同名 `.sha256` 文件放在 `C:\Users\a1530\Downloads`，然后整段执行：

```powershell
$Downloads = "C:\Users\a1530\Downloads"
$Zip = Join-Path $Downloads "zero2-mvp-customer-final-windows-20260812-v5.zip"
$ChecksumFile = "$Zip.sha256"
$Project = Join-Path $Downloads "zero2-mvp"

if (-not (Test-Path -LiteralPath $Zip)) { throw "找不到发布包：$Zip" }
if (-not (Test-Path -LiteralPath $ChecksumFile)) { throw "找不到校验文件：$ChecksumFile" }

$Expected = ((Get-Content -LiteralPath $ChecksumFile -Raw).Trim() -split '\s+')[0].ToUpperInvariant()
$Actual = (Get-FileHash -LiteralPath $Zip -Algorithm SHA256).Hash.ToUpperInvariant()
if ($Actual -ne $Expected) { throw "SHA-256 校验失败，请重新下载发布包" }
Write-Host "SHA-256 校验通过：$Actual" -ForegroundColor Green

if (Test-Path -LiteralPath $Project) {
  throw "目标目录已存在：$Project。请先改名保留，不能合并覆盖。"
}

Expand-Archive -LiteralPath $Zip -DestinationPath $Downloads
Set-Location -LiteralPath $Project
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force

.\INSTALL_ZERO2.ps1 -WaitTimeoutSeconds 1200
```

安装器会依次提示输入首位 Admin Email，并安全提示输入、确认 Admin 密码。密码不会显示，必须为 12～128 个字符，
同时包含大小写字母、数字和符号。它只在首次数据库 seed 的进程内传递，安装结束后会
清除环境变量并删除保存过该一次性环境的迁移容器元数据。

安装器自动完成：

- 安装锁定依赖；
- 创建本机专用随机 JWT 和数据库密码；
- 生成 `CUSTOMER` 运行 Profile；
- 构建镜像并执行全部迁移；
- 创建用户指定的首位 `ADMIN`，不创建任何演示/测试账号；
- 启动并验证 Web、API、Worker 和 PostgreSQL；
- 生成脱敏诊断。

打开系统：

```powershell
Start-Process "http://127.0.0.1:8080"
```

使用安装时输入的 Admin Email 和刚才输入的私密密码登录。

## 3. 首次 Clinical One 配置

首次登录时正常状态为：

```text
Awaiting Clinical One credentials
```

进入 **Configuration → Clinical One API credentials**，输入 Client ID 和 Client
Secret，点击 **Save runtime credentials**。系统会立即重新读取凭证并检查 readiness；
无需修改代码、Docker Compose、Acceptance ID，无需运行 UAT 脚本，也无需重启 API、
Worker 或整套系统。

配置正确后状态变为：

```text
Clinical One Ready
```

此时授权用户可直接使用 Full Sync、Incremental Sync、Reprocess、同步历史、错误、
进度和日志。Admin 可选择 10、30 或 60 分钟并保存自动计划。计划能力默认可用，
但首次安装保持停止，直到 Admin 主动保存。

凭证只写入 Docker 持久 Secret Volume `/run/zero2-secrets`，位于仓库之外；Secret
不会返回前端、进入 Audit/日志、Git 或发布 ZIP。更新或删除后，API 与 Worker 的
下一项任务会重新读取文件；旧 Client 和 OAuth Token 不会跨任务复用。

## 4. 部署验收

```powershell
Set-Location -LiteralPath "C:\Users\a1530\Downloads\zero2-mvp"

npm run dev:verify
npm run dev:status

(Invoke-WebRequest -UseBasicParsing "http://127.0.0.1:8080/web-health").Content
(Invoke-RestMethod "http://127.0.0.1:3000/api/v1/health/system") | ConvertTo-Json -Depth 10

Select-String -LiteralPath .env -Pattern '^ZERO2_DEPLOYMENT_PROFILE=','^NODE_ENV=','^ENABLE_API_DOCS=','^C1_ADMIN_CREDENTIALS_ENABLED=','^C1_API_SYNC_ENABLED=','^C1_SYNC_SOURCE=','^C1_SYNC_MAPPING_VERSION=','^C1_SYNC_SCHEDULE_ENABLED=','^C1_UAT_ACTIVE=','^C1_APPROVED_SUBJECT_UAT_ACTIVE=','^C1_LIVE_DEMO_SUBJECT_SCOPE_ACTIVE='
```

关键预期值：

```text
ZERO2_DEPLOYMENT_PROFILE=CUSTOMER
COMPOSE_PROJECT_NAME=zero2-mvp-customer
NODE_ENV=production
ENABLE_API_DOCS=false
C1_ADMIN_CREDENTIALS_ENABLED=true
C1_API_SYNC_ENABLED=true
C1_SYNC_SOURCE=API
C1_SYNC_MAPPING_VERSION=zero2-test-stage1-1.0.0.37-v6
C1_SYNC_SCHEDULE_ENABLED=false
C1_UAT_ACTIVE=false
C1_APPROVED_SUBJECT_UAT_ACTIVE=false
C1_LIVE_DEMO_SUBJECT_SCOPE_ACTIVE=false
```

不要输出完整 `.env`，也不要把 `.env` 或凭证文件复制进仓库。

## 5. 日常启动、状态、日志与停止

```powershell
Set-Location -LiteralPath "C:\Users\a1530\Downloads\zero2-mvp"

# 启动/重建并验证；保留数据库、上传和 Secret Volume
npm run dev:up -- --timeout-seconds 1200

# 已有镜像时快速启动
npm run dev:up -- --skip-build --timeout-seconds 600

npm run dev:status
npm run dev:logs

# 停止容器但保留全部 Volume
npm run dev:down
```

不要执行 `docker compose down -v`，因为 `-v` 会删除数据库、上传和 Secret Volume。

## 6. 备份、恢复验证与诊断

```powershell
Set-Location -LiteralPath "C:\Users\a1530\Downloads\zero2-mvp"

npm run ops:diagnostics

.\scripts\backup_product.ps1 `
  -BackupRoot "C:\Users\a1530\Downloads\zero2-backups"

# 把下面路径替换为备份生成的 manifest.json
.\scripts\restore_product.ps1 `
  -ManifestPath "C:\Users\a1530\Downloads\zero2-backups\<backup-folder>\manifest.json"

npm run ops:backup-restore:test
```

恢复脚本在隔离环境中验证备份，不覆盖活动数据库。备份可能包含临床数据，应放在获批
的受控位置；备份不会包含 `.env`、OAuth Token 或 Clinical One Client Secret。

## 7. 常见故障

若 `docker info` 失败：

```powershell
Start-Process "$Env:ProgramFiles\Docker\Docker\Docker Desktop.exe"
wsl --update
wsl --status
docker context use desktop-linux
docker info
```

若 8080/3000 端口被占用：

```powershell
Get-NetTCPConnection -State Listen -LocalPort 8080,3000 |
  Select-Object LocalAddress,LocalPort,OwningProcess
```

若构建或健康检查超时：

```powershell
npm run dev:logs
docker compose ps --all
npm run dev:up -- --timeout-seconds 1800
```
