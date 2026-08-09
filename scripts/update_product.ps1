param(
  [string]$BackupRoot = "..\zero2-backups",
  [int]$WaitTimeoutSeconds = 600,
  [string]$Confirmation = ""
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$NpmCommand = if (Get-Command npm.cmd -ErrorAction SilentlyContinue) { "npm.cmd" } else { "npm" }

function Assert-LastExitCode {
  param([string]$Step)
  if ($LASTEXITCODE -ne 0) {
    throw "$Step failed with exit code $LASTEXITCODE"
  }
}

function Resolve-ProjectPath {
  param([string]$Value)
  if ([System.IO.Path]::IsPathRooted($Value)) {
    return [System.IO.Path]::GetFullPath($Value)
  }
  return [System.IO.Path]::GetFullPath((Join-Path $ProjectRoot $Value))
}

if ([string]::IsNullOrWhiteSpace($Confirmation)) {
  Write-Host "This updates the running local stack from the source already present in this directory."
  Write-Host "It creates a sensitive external backup before rebuilding or applying migrations."
  $Confirmation = Read-Host "Type UPDATE_ZERO2_LOCAL_STACK to continue"
}
if ($Confirmation -ne "UPDATE_ZERO2_LOCAL_STACK") {
  throw "Local stack update was not confirmed."
}

$ResolvedBackupRoot = Resolve-ProjectPath $BackupRoot

Push-Location $ProjectRoot
try {
  Write-Host "[1/8] npm run ops:check"
  & $NpmCommand run ops:check
  Assert-LastExitCode "Batch 8D operations contract"

  Write-Host "[2/8] npm run release:check"
  & $NpmCommand run release:check
  Assert-LastExitCode "Product release contract"

  Write-Host "[3/8] npm run account:check"
  & $NpmCommand run account:check
  Assert-LastExitCode "Batch 8E user administration contract"

  Write-Host "[4/8] npm run ops:preflight"
  & $NpmCommand run ops:preflight
  Assert-LastExitCode "Local operations preflight"

  Write-Host "[5/8] Verifying the current stack before backup"
  & $NpmCommand run dev:verify
  Assert-LastExitCode "Pre-update stack verification"

  Write-Host "[6/8] npm run ops:backup"
  & $NpmCommand run ops:backup -- --output $ResolvedBackupRoot
  Assert-LastExitCode "Pre-update backup"

  Write-Host "[7/8] Rebuilding, migrating, and verifying the current source"
  & $NpmCommand run dev:up -- --timeout-seconds $WaitTimeoutSeconds
  Assert-LastExitCode "Current-source local stack update"

  Write-Host "[8/8] npm run ops:diagnostics"
  & $NpmCommand run ops:diagnostics
  Assert-LastExitCode "Post-update diagnostics"

  Write-Host "ZERO2 Batch 8E local update passed." -ForegroundColor Green
  Write-Host "Sensitive backup root: $ResolvedBackupRoot"
} catch {
  Write-Warning "The update stopped safely. Existing Docker volumes were not deleted."
  Write-Warning "Use the external backup under $ResolvedBackupRoot for isolated verification before any manual recovery."
  throw
} finally {
  Pop-Location
}
