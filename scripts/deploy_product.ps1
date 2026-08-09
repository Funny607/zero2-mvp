param(
  [int]$WaitTimeoutSeconds = 600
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

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  throw "Docker Desktop was not found."
}

Push-Location $ProjectRoot
try {
  Write-Host "[1/6] npm run dev:setup"
  & $NpmCommand run dev:setup
  Assert-LastExitCode "Local environment setup"

  Write-Host "[2/6] npm run ops:check"
  & $NpmCommand run ops:check
  Assert-LastExitCode "Batch 8D operations contract"

  Write-Host "[3/6] npm run release:check"
  & $NpmCommand run release:check
  Assert-LastExitCode "Product release contract"

  Write-Host "[4/6] npm run ops:preflight"
  & $NpmCommand run ops:preflight
  Assert-LastExitCode "Local operations preflight"

  Write-Host "[5/6] npm run dev:up"
  & $NpmCommand run dev:up -- --timeout-seconds $WaitTimeoutSeconds
  Assert-LastExitCode "Docker deployment"

  Write-Host "[6/6] npm run ops:diagnostics"
  & $NpmCommand run ops:diagnostics
  Assert-LastExitCode "Sanitized operational diagnostics"

  Write-Host "ZERO2 Batch 8D local deployment passed." -ForegroundColor Green
  Write-Host "Web: http://127.0.0.1:8080"
} finally {
  Pop-Location
}
