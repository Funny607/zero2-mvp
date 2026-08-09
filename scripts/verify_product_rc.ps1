param(
  [string]$BaseUrl = "http://127.0.0.1:3000",
  [string]$WebUrl = "http://127.0.0.1:8080",
  [string]$AdminEmail = "admin@zero2.local",
  [string]$AdminPassword = "Password123!",
  [int]$WaitTimeoutSeconds = 300,
  [switch]$SkipBuild,
  [switch]$SkipExtendedTests,
  [switch]$SkipClinicalOneFixture,
  [switch]$SkipDependencyAudit,
  [switch]$RunBackupRestoreTest,
  [string]$BackupRoot = "..\zero2-backups",
  [switch]$CreatePackage,
  [switch]$StopAfter
)

$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $PSScriptRoot

function Resolve-ProjectPath {
  param([string]$Value)
  if ([System.IO.Path]::IsPathRooted($Value)) {
    return [System.IO.Path]::GetFullPath($Value)
  }
  return [System.IO.Path]::GetFullPath((Join-Path $ProjectRoot $Value))
}

$ResolvedBackupRoot = Resolve-ProjectPath $BackupRoot

function Assert-LastExitCode {
  param([string]$Step)
  if ($LASTEXITCODE -ne 0) {
    throw "$Step failed with exit code $LASTEXITCODE"
  }
}

foreach ($command in @("node", "npm", "docker", "pwsh")) {
  if (-not (Get-Command $command -ErrorAction SilentlyContinue)) {
    throw "Required command was not found: $command"
  }
}

Push-Location $ProjectRoot
$PreviousReport = $env:ZERO2_STAGE1_UAT_REPORT
$PreviousBrowserReport = $env:ZERO2_BROWSER_ACCEPTANCE_REPORT
$PreviousOperationsReport = $env:ZERO2_APPLICATION_OPERATIONS_REPORT
$PreviousOperationsBase = $env:ZERO2_OPERATIONS_API_BASE_URL
$PreviousBrowserBase = $env:ZERO2_BROWSER_BASE_URL
try {
  Write-Host "[1/12] Running the complete backend, web, Docker, security, performance, and fixture gates"
  $BackendArguments = @{
    BaseUrl = $BaseUrl
    WebUrl = $WebUrl
    AdminEmail = $AdminEmail
    AdminPassword = $AdminPassword
    WaitTimeoutSeconds = $WaitTimeoutSeconds
  }
  if ($SkipBuild) { $BackendArguments["SkipBuild"] = $true }
  if ($SkipExtendedTests) { $BackendArguments["SkipExtendedTests"] = $true }
  if ($SkipClinicalOneFixture) { $BackendArguments["SkipClinicalOne"] = $true }
  if ($SkipDependencyAudit) { $BackendArguments["SkipDependencyAudit"] = $true }
  & "$PSScriptRoot\verify_backend_rc.ps1" @BackendArguments
  Assert-LastExitCode "Inherited Release Candidate verification"
  Write-Host "Resetting bounded in-memory application windows before business acceptance"
  & docker compose restart api
  Assert-LastExitCode "API restart before business acceptance"
  & npm.cmd run dev:verify
  Assert-LastExitCode "Product verification after API restart"

  Write-Host "[2/12] Running npm run ops:check"
  & npm.cmd run ops:check
  Assert-LastExitCode "Batch 8D local operations contract"

  Write-Host "[3/12] Running npm run account:check"
  & npm.cmd run account:check
  Assert-LastExitCode "Batch 8E local user administration contract"

  Write-Host "[4/12] Running npm run browser:check"
  & npm.cmd run browser:check
  Assert-LastExitCode "Batch 8F browser contract"

  Write-Host "[5/12] Running npm run observability:check"
  & npm.cmd run observability:check
  Assert-LastExitCode "Batch 8G application security and observability contract"

  Write-Host "[6/12] Running npm run stage1:uat against the local complete product"
  & npm.cmd run stage1:uat
  Assert-LastExitCode "Stage 1 business UAT"

  $Report = Get-ChildItem `
    -LiteralPath "$ProjectRoot\reports\stage1-business-uat" `
    -File `
    -Filter "stage1-business-uat-*.json" |
    Sort-Object LastWriteTimeUtc -Descending |
    Select-Object -First 1
  if (-not $Report) {
    throw "The passing Stage 1 business UAT report was not created."
  }

  Write-Host "[7/12] Installing the pinned Chromium browser"
  & npm.cmd run browser:install
  Assert-LastExitCode "Chromium installation"

  Write-Host "[8/12] Running npm run browser:uat against the loopback complete product"
  $env:ZERO2_BROWSER_BASE_URL = $WebUrl
  & npm.cmd run browser:uat
  Assert-LastExitCode "Real-browser acceptance"
  Write-Host "Verifying npm run browser:uat:check"
  & npm.cmd run browser:uat:check
  Assert-LastExitCode "Sanitized browser evidence"

  $BrowserReport = Get-ChildItem `
    -LiteralPath "$ProjectRoot\reports\browser-acceptance" `
    -File `
    -Filter "browser-acceptance-*.json" |
    Sort-Object LastWriteTimeUtc -Descending |
    Select-Object -First 1
  if (-not $BrowserReport) {
    throw "The passing real-browser acceptance report was not created."
  }

  Write-Host "[9/12] Running npm run observability:uat against the loopback complete product"
  $env:ZERO2_OPERATIONS_API_BASE_URL = $BaseUrl
  & npm.cmd run observability:uat
  Assert-LastExitCode "Application security and observability acceptance"
  Write-Host "Verifying npm run observability:uat:check"
  & npm.cmd run observability:uat:check
  Assert-LastExitCode "Sanitized application operations evidence"

  $OperationsReport = Get-ChildItem `
    -LiteralPath "$ProjectRoot\reports\application-operations" `
    -File `
    -Filter "application-operations-*.json" |
    Sort-Object LastWriteTimeUtc -Descending |
    Select-Object -First 1
  if (-not $OperationsReport) {
    throw "The passing application operations report was not created."
  }

  Write-Host "[10/12] Running npm run release:check with all sanitized evidence files"
  & npm.cmd run release:check -- --report $Report.FullName --browser-report $BrowserReport.FullName --operations-report $OperationsReport.FullName
  Assert-LastExitCode "Product release evidence gate"

  if ($RunBackupRestoreTest) {
    Write-Host "[11/12] Running npm run ops:backup-restore:test"
    & npm.cmd run ops:backup-restore:test -- --output $ResolvedBackupRoot
    Assert-LastExitCode "Batch 8D backup/restore acceptance"
  } else {
    Write-Host "[11/12] Backup/restore acceptance skipped; add -RunBackupRestoreTest to execute it"
  }

  if ($CreatePackage) {
    Write-Host "[12/12] Running npm run release:package from reviewed merged main"
    $env:ZERO2_STAGE1_UAT_REPORT = $Report.FullName
    $env:ZERO2_BROWSER_ACCEPTANCE_REPORT = $BrowserReport.FullName
    $env:ZERO2_APPLICATION_OPERATIONS_REPORT = $OperationsReport.FullName
    & npm.cmd run release:package
    Assert-LastExitCode "Complete product packaging"
  } else {
    Write-Host "[12/12] Package creation skipped; merge to main and rerun with -CreatePackage"
  }

  Write-Host "ZERO2 Batch 8G complete product release qualification passed."
} catch {
  Write-Warning "Product release qualification failed. Recent service logs follow."
  & docker compose logs --tail 200 db storage-init migrate api worker web
  throw
} finally {
  $env:ZERO2_STAGE1_UAT_REPORT = $PreviousReport
  $env:ZERO2_BROWSER_ACCEPTANCE_REPORT = $PreviousBrowserReport
  $env:ZERO2_APPLICATION_OPERATIONS_REPORT = $PreviousOperationsReport
  $env:ZERO2_OPERATIONS_API_BASE_URL = $PreviousOperationsBase
  $env:ZERO2_BROWSER_BASE_URL = $PreviousBrowserBase
  if ($StopAfter) {
    & docker compose down
  }
  Pop-Location
}
