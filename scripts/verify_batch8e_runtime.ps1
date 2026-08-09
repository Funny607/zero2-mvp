param(
  [int]$WaitTimeoutSeconds = 300
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$NpmCommand = if (Get-Command npm.cmd -ErrorAction SilentlyContinue) { "npm.cmd" } else { "npm" }

function Invoke-CheckedNpm {
  param([string[]]$Arguments, [string]$Step)
  & $NpmCommand @Arguments
  if ($LASTEXITCODE -ne 0) {
    throw "$Step failed with exit code $LASTEXITCODE"
  }
}

Push-Location $ProjectRoot
try {
  Write-Host "[1/3] Verifying the live Batch 8E Docker stack"
  Invoke-CheckedNpm `
    -Arguments @("run", "dev:verify", "--", "--timeout-seconds", "$WaitTimeoutSeconds") `
    -Step "Batch 8E live stack verification"

  Write-Host "[2/3] Running the eleven-journey synthetic Stage 1 UAT"
  Invoke-CheckedNpm `
    -Arguments @("run", "stage1:uat") `
    -Step "Batch 8E Stage 1 runtime UAT"

  Write-Host "[3/3] Validating the newly generated sanitized UAT evidence"
  Invoke-CheckedNpm `
    -Arguments @("run", "release:check", "--", "--latest-report") `
    -Step "Batch 8E latest UAT evidence"

  Write-Host "ZERO2 Batch 8E runtime UAT passed." -ForegroundColor Green
} finally {
  Pop-Location
}
