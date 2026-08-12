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
$ComposeDeploymentAttempted = $false
try {
  Write-Host "[1/7] npm run customer:setup"
  & $NpmCommand run customer:setup
  Assert-LastExitCode "Customer environment setup"

  Write-Host "[2/7] npm run ops:check"
  & $NpmCommand run ops:check
  Assert-LastExitCode "Batch 8D operations contract"

  Write-Host "[3/7] npm run release:check"
  & $NpmCommand run release:check
  Assert-LastExitCode "Product release contract"

  Write-Host "[4/7] npm run account:check"
  & $NpmCommand run account:check
  Assert-LastExitCode "Batch 8E user administration contract"

  Write-Host "[5/7] npm run ops:preflight"
  & $NpmCommand run ops:preflight
  Assert-LastExitCode "Local operations preflight"

  Write-Host "[6/7] npm run dev:up"
  $ComposeDeploymentAttempted = $true
  & $NpmCommand run dev:up -- --timeout-seconds $WaitTimeoutSeconds
  Assert-LastExitCode "Docker deployment"

  Write-Host "[7/7] npm run ops:diagnostics"
  & $NpmCommand run ops:diagnostics
  Assert-LastExitCode "Sanitized operational diagnostics"

  Write-Host "ZERO2 customer deployment passed." -ForegroundColor Green
  Write-Host "Web: http://127.0.0.1:8080"
} finally {
  if ($ComposeDeploymentAttempted) {
    # The one-time bootstrap password was process-local, but Compose places the
    # supplied value in migration-container metadata. Remove that one-shot
    # container on both success and failure without masking the primary error.
    try {
      & docker compose rm --stop --force migrate
      if ($LASTEXITCODE -ne 0) {
        Write-Warning "Could not remove bootstrap migration container metadata. Run: docker compose rm --stop --force migrate"
      }
    } catch {
      Write-Warning "Could not remove bootstrap migration container metadata. Run: docker compose rm --stop --force migrate"
    }
  }
  Pop-Location
}
