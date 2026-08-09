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
try {
  Write-Host "[1/7] Running the complete backend, web, Docker, security, performance, and fixture gates"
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

  Write-Host "[2/7] Running npm run ops:check"
  & npm.cmd run ops:check
  Assert-LastExitCode "Batch 8D local operations contract"

  Write-Host "[3/7] Running npm run account:check"
  & npm.cmd run account:check
  Assert-LastExitCode "Batch 8E local user administration contract"

  Write-Host "[4/7] Running npm run stage1:uat against the local complete product"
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

  Write-Host "[5/7] Running npm run release:check with the generated sanitized evidence"
  & npm.cmd run release:check -- --report $Report.FullName
  Assert-LastExitCode "Product release evidence gate"

  if ($RunBackupRestoreTest) {
    Write-Host "[6/7] Running npm run ops:backup-restore:test"
    & npm.cmd run ops:backup-restore:test -- --output $ResolvedBackupRoot
    Assert-LastExitCode "Batch 8D backup/restore acceptance"
  } else {
    Write-Host "[6/7] Backup/restore acceptance skipped; add -RunBackupRestoreTest to execute it"
  }

  if ($CreatePackage) {
    Write-Host "[7/7] Running npm run release:package from reviewed merged main"
    $env:ZERO2_STAGE1_UAT_REPORT = $Report.FullName
    & npm.cmd run release:package
    Assert-LastExitCode "Complete product packaging"
  } else {
    Write-Host "[7/7] Package creation skipped; merge to main and rerun with -CreatePackage"
  }

  Write-Host "ZERO2 Batch 8E complete product release qualification passed."
} catch {
  Write-Warning "Product release qualification failed. Recent service logs follow."
  & docker compose logs --tail 200 db storage-init migrate api worker web
  throw
} finally {
  $env:ZERO2_STAGE1_UAT_REPORT = $PreviousReport
  if ($StopAfter) {
    & docker compose down
  }
  Pop-Location
}
