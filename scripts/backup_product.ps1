param(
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

Push-Location $ProjectRoot
try {
  Write-Host "npm run ops:backup"
  & $NpmCommand run ops:backup -- --output $ResolvedBackupRoot
  if ($LASTEXITCODE -ne 0) {
    throw "Sensitive local backup failed with exit code $LASTEXITCODE"
  }
  Write-Host "Backup completed under: $ResolvedBackupRoot" -ForegroundColor Green
  Write-Warning "The backup can contain clinical data. Keep it outside Git and approved sharing services."
} finally {
  Pop-Location
}
