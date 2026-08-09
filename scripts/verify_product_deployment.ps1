param(
  [switch]$RunBackupRestoreTest,
  [string]$BackupRoot = "..\zero2-backups"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$NpmCommand = if (Get-Command npm.cmd -ErrorAction SilentlyContinue) { "npm.cmd" } else { "npm" }

function Resolve-ProjectPath {
  param([string]$Value)
  if ([System.IO.Path]::IsPathRooted($Value)) {
    return [System.IO.Path]::GetFullPath($Value)
  }
  return [System.IO.Path]::GetFullPath((Join-Path $ProjectRoot $Value))
}

$ResolvedBackupRoot = Resolve-ProjectPath $BackupRoot

function Invoke-CheckedNpm {
  param([string[]]$Arguments, [string]$Step)
  & $NpmCommand @Arguments
  if ($LASTEXITCODE -ne 0) {
    throw "$Step failed with exit code $LASTEXITCODE"
  }
}

Push-Location $ProjectRoot
try {
  Write-Host "[1/5] npm run verify:batch8g"
  Invoke-CheckedNpm -Arguments @("run", "verify:batch8g") -Step "Batch 8G static and regression verification"

  Write-Host "[2/5] npm run ops:preflight"
  Invoke-CheckedNpm -Arguments @("run", "ops:preflight") -Step "Local operations preflight"

  Write-Host "[3/5] npm run dev:verify"
  Invoke-CheckedNpm -Arguments @("run", "dev:verify") -Step "Live Docker deployment verification"

  Write-Host "[4/5] npm run ops:diagnostics"
  Invoke-CheckedNpm -Arguments @("run", "ops:diagnostics") -Step "Sanitized operational diagnostics"

  if ($RunBackupRestoreTest) {
    Write-Host "[5/5] npm run ops:backup-restore:test"
    Invoke-CheckedNpm `
      -Arguments @("run", "ops:backup-restore:test", "--", "--output", $ResolvedBackupRoot) `
      -Step "Isolated backup/restore acceptance"
  } else {
    Write-Host "[5/5] Backup/restore acceptance skipped. Add -RunBackupRestoreTest to execute it."
  }

  Write-Host "ZERO2 Batch 8G local deployment verification passed." -ForegroundColor Green
} finally {
  Pop-Location
}
