param(
  [string]$ApiUrl = "http://127.0.0.1:3000",
  [string]$WebUrl = "http://127.0.0.1:8080",
  [switch]$SkipStage1Fixture,
  [switch]$SkipBrowserInstall,
  [switch]$SkipDockerBuild
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$NpmCommand = if (Get-Command npm.cmd -ErrorAction SilentlyContinue) { "npm.cmd" } else { "npm" }

function Invoke-CheckedNpm {
  param([string[]]$Arguments, [string]$Step)
  & $NpmCommand @Arguments
  if ($LASTEXITCODE -ne 0) {
    throw "$Step failed with exit code $LASTEXITCODE."
  }
}

function Resolve-LoopbackHttpEndpoint {
  param([string]$Value, [string]$Label)
  try {
    $Endpoint = [Uri]$Value
  } catch {
    throw "$Label must be a valid absolute URL."
  }
  if (-not $Endpoint.IsAbsoluteUri -or $Endpoint.Scheme -ne "http" -or -not $Endpoint.IsLoopback) {
    throw "$Label must use loopback HTTP."
  }
  if ($Endpoint.UserInfo -or $Endpoint.Query -or $Endpoint.Fragment) {
    throw "$Label cannot contain credentials, a query, or a fragment."
  }
  if ($Endpoint.AbsolutePath -ne "/") {
    throw "$Label cannot contain a path."
  }
  return $Endpoint
}

function Restore-ProcessEnvironmentValue {
  param([string]$Name, [AllowNull()][string]$Value)
  if ($null -eq $Value) {
    Remove-Item -LiteralPath "Env:$Name" -ErrorAction SilentlyContinue
  } else {
    Set-Item -LiteralPath "Env:$Name" -Value $Value
  }
}

foreach ($Command in @("node", "npm", "docker")) {
  if (-not (Get-Command $Command -ErrorAction SilentlyContinue)) {
    throw "Required command was not found: $Command"
  }
}

$ApiEndpoint = Resolve-LoopbackHttpEndpoint -Value $ApiUrl -Label "ApiUrl"
$WebEndpoint = Resolve-LoopbackHttpEndpoint -Value $WebUrl -Label "WebUrl"
Push-Location $ProjectRoot
$PreviousApiPort = $env:API_PORT
$PreviousWebPort = $env:WEB_PORT
$PreviousStage1ApiBase = $env:ZERO2_UAT_API_BASE_URL
$PreviousStage1WebBase = $env:ZERO2_UAT_WEB_BASE_URL
$PreviousOperationsBase = $env:ZERO2_OPERATIONS_API_BASE_URL
$PreviousBrowserBase = $env:ZERO2_BROWSER_BASE_URL
try {
  $env:API_PORT = [string]$ApiEndpoint.Port
  $env:WEB_PORT = [string]$WebEndpoint.Port
  $env:ZERO2_UAT_API_BASE_URL = $ApiUrl.TrimEnd("/")
  $env:ZERO2_UAT_WEB_BASE_URL = $WebUrl.TrimEnd("/")
  $env:ZERO2_OPERATIONS_API_BASE_URL = $ApiUrl.TrimEnd("/")
  $env:ZERO2_BROWSER_BASE_URL = $WebUrl.TrimEnd("/")

  Write-Host "[1/10] Verifying the complete Batch 8G source and safety contracts"
  Invoke-CheckedNpm -Arguments @("run", "verify:batch8g") -Step "Batch 8G source verification"

  if ($SkipDockerBuild) {
    Write-Host "[2/10] Verifying the existing local Docker/PostgreSQL product"
    Invoke-CheckedNpm -Arguments @("run", "dev:verify") -Step "Local product verification"
  } else {
    Write-Host "[2/10] Building and starting the current local Docker/PostgreSQL source"
    Invoke-CheckedNpm -Arguments @("run", "dev:up") -Step "Local product build and startup"
  }

  if ($SkipStage1Fixture) {
    Write-Host "[3/10] Synthetic Stage 1 fixture refresh skipped by explicit request"
  } else {
    Write-Host "[3/10] Refreshing the approved synthetic Stage 1 fixture"
    Invoke-CheckedNpm -Arguments @("run", "stage1:uat") -Step "Stage 1 business UAT"
  }

  Write-Host "[4/10] Running the bounded application security and observability UAT"
  Invoke-CheckedNpm -Arguments @("run", "observability:uat") -Step "Application operations UAT"

  Write-Host "[5/10] Verifying sanitized Batch 8G evidence"
  Invoke-CheckedNpm -Arguments @("run", "observability:uat:check") -Step "Application operations evidence"

  if ($SkipBrowserInstall) {
    Write-Host "[6/10] Chromium installation skipped by explicit request"
  } else {
    Write-Host "[6/10] Installing the pinned Chromium runtime when required"
    Invoke-CheckedNpm -Arguments @("run", "browser:install") -Step "Chromium installation"
  }

  Write-Host "[7/10] Re-running the nine accepted real-browser journeys"
  Invoke-CheckedNpm -Arguments @("run", "browser:uat") -Step "Real-browser acceptance"

  Write-Host "[8/10] Verifying sanitized browser evidence"
  Invoke-CheckedNpm -Arguments @("run", "browser:uat:check") -Step "Browser evidence"

  Write-Host "[9/10] Verifying all three sanitized release evidence sets"
  Invoke-CheckedNpm `
    -Arguments @("run", "release:check", "--", "--latest-report", "--latest-browser-report", "--latest-operations-report") `
    -Step "Combined product release evidence"

  Write-Host "[10/10] Re-verifying product health after the bounded probes"
  Invoke-CheckedNpm -Arguments @("run", "dev:verify") -Step "Post-acceptance product verification"

  $Report = Get-ChildItem `
    -LiteralPath "$ProjectRoot\reports\application-operations" `
    -File `
    -Filter "application-operations-*.json" |
    Sort-Object LastWriteTimeUtc -Descending |
    Select-Object -First 1
  if (-not $Report) {
    throw "No sanitized Batch 8G application operations report was created."
  }
  Write-Host "ZERO2 Batch 8G application security and observability passed." -ForegroundColor Green
  Write-Host "Sanitized report: $($Report.FullName)"
} finally {
  Restore-ProcessEnvironmentValue -Name "API_PORT" -Value $PreviousApiPort
  Restore-ProcessEnvironmentValue -Name "WEB_PORT" -Value $PreviousWebPort
  Restore-ProcessEnvironmentValue -Name "ZERO2_UAT_API_BASE_URL" -Value $PreviousStage1ApiBase
  Restore-ProcessEnvironmentValue -Name "ZERO2_UAT_WEB_BASE_URL" -Value $PreviousStage1WebBase
  Restore-ProcessEnvironmentValue -Name "ZERO2_OPERATIONS_API_BASE_URL" -Value $PreviousOperationsBase
  Restore-ProcessEnvironmentValue -Name "ZERO2_BROWSER_BASE_URL" -Value $PreviousBrowserBase
  Pop-Location
}
