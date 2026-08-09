param(
  [string]$ApiBase = "http://127.0.0.1:3000",
  [string]$WebBase = "http://127.0.0.1:8080",
  [string]$Fixture = "",
  [string]$ReportDirectory = "",
  [switch]$AllowRemote,
  [switch]$NoReport
)

$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $PSScriptRoot

$arguments = @(
  "scripts/run-stage1-business-uat.mjs",
  "--api-base", $ApiBase,
  "--web-base", $WebBase
)
if ($Fixture) { $arguments += @("--fixture", $Fixture) }
if ($ReportDirectory) { $arguments += @("--report-directory", $ReportDirectory) }
if ($AllowRemote) { $arguments += "--allow-remote" }
if ($NoReport) { $arguments += "--no-report" }

Push-Location $ProjectRoot
try {
  & node @arguments
  $uatExitCode = $LASTEXITCODE
  if ($uatExitCode -ne 0) {
    throw "Batch 8B Stage 1 business UAT failed safely with exit code $uatExitCode."
  }
} finally {
  Pop-Location
}
