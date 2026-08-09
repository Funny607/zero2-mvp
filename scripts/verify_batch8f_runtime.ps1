param(
  [string]$WebUrl = "http://127.0.0.1:8080",
  [switch]$SkipStage1Fixture,
  [switch]$SkipBrowserInstall,
  [switch]$SkipDockerBuild
)

$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $PSScriptRoot

function Assert-LastExitCode {
  param([string]$Step)
  if ($LASTEXITCODE -ne 0) {
    throw "$Step failed with exit code $LASTEXITCODE."
  }
}

foreach ($Command in @("node", "npm", "docker")) {
  if (-not (Get-Command $Command -ErrorAction SilentlyContinue)) {
    throw "Required command was not found: $Command"
  }
}

Push-Location $ProjectRoot
$PreviousBrowserBase = $env:ZERO2_BROWSER_BASE_URL
try {
  if (-not (Test-Path -LiteralPath "$ProjectRoot\node_modules\@playwright\test")) {
    throw "Playwright dependency is missing. Run npm install once, then rerun this script."
  }

  Write-Host "[1/7] Verifying the complete Batch 8F source and safety contracts"
  & npm.cmd run verify:batch8f
  Assert-LastExitCode "Batch 8F source verification"

  if ($SkipDockerBuild) {
    Write-Host "[2/7] Verifying the existing local Docker/PostgreSQL product"
    & npm.cmd run dev:verify
    Assert-LastExitCode "Local product verification"
  } else {
    Write-Host "[2/7] Building and starting the current local Docker/PostgreSQL source"
    & npm.cmd run dev:up
    Assert-LastExitCode "Local product build and startup"
  }

  if (-not $SkipStage1Fixture) {
    Write-Host "[3/7] Refreshing the approved synthetic Stage 1 fixture"
    & npm.cmd run stage1:uat
    Assert-LastExitCode "Stage 1 business UAT"
  } else {
    Write-Host "[3/7] Synthetic Stage 1 fixture refresh skipped by explicit request"
  }

  if (-not $SkipBrowserInstall) {
    Write-Host "[4/7] Installing the pinned Chromium runtime when required"
    & npm.cmd run browser:install
    Assert-LastExitCode "Chromium installation"
  } else {
    Write-Host "[4/7] Chromium installation skipped by explicit request"
  }

  $env:ZERO2_BROWSER_BASE_URL = $WebUrl
  Write-Host "[5/7] Running nine real-browser journeys against the loopback product"
  & npm.cmd run browser:uat
  Assert-LastExitCode "Real-browser acceptance"

  Write-Host "[6/7] Verifying the latest sanitized browser evidence"
  & npm.cmd run browser:uat:check
  Assert-LastExitCode "Sanitized browser evidence"

  Write-Host "[7/7] Re-verifying product health after browser mutation and cleanup"
  & npm.cmd run dev:verify
  Assert-LastExitCode "Post-acceptance product verification"

  $Report = Get-ChildItem `
    -LiteralPath "$ProjectRoot\reports\browser-acceptance" `
    -File `
    -Filter "browser-acceptance-*.json" |
    Sort-Object LastWriteTimeUtc -Descending |
    Select-Object -First 1
  if (-not $Report) {
    throw "No sanitized Batch 8F browser report was created."
  }
  Write-Host "Batch 8F real-browser acceptance passed." -ForegroundColor Green
  Write-Host "Sanitized report: $($Report.FullName)"
} finally {
  if ($null -eq $PreviousBrowserBase) {
    Remove-Item Env:ZERO2_BROWSER_BASE_URL -ErrorAction SilentlyContinue
  } else {
    $env:ZERO2_BROWSER_BASE_URL = $PreviousBrowserBase
  }
  Pop-Location
}
