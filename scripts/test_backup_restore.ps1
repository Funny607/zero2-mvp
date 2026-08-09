param(
  [string]$BackupRoot = "..\zero2-backups",
  [string]$ReportPath = ""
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

Push-Location $ProjectRoot
try {
  Write-Host "npm run ops:backup-restore:test"
  if ([string]::IsNullOrWhiteSpace($ReportPath)) {
    & $NpmCommand run ops:backup-restore:test -- --output $ResolvedBackupRoot
  } else {
    $ResolvedReportPath = Resolve-ProjectPath $ReportPath
    & $NpmCommand run ops:backup-restore:test -- --output $ResolvedBackupRoot --report $ResolvedReportPath
  }
  if ($LASTEXITCODE -ne 0) {
    throw "Batch 8D backup/restore acceptance failed with exit code $LASTEXITCODE"
  }
  Write-Host "Batch 8D backup/restore acceptance passed." -ForegroundColor Green
  Write-Warning "The retained backup is sensitive and remains outside the repository."
} finally {
  Pop-Location
}
