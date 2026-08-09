param(
    [string]$CredentialPath = "..\clinical_one.json",
    [ValidateRange(2, 60)]
    [int]$WindowMinutes = 10,
    [ValidateRange(60, 1800)]
    [int]$TimeoutSeconds = 600,

    [string]$ReportDirectory = ".\reports\clinical-one-uat"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $projectRoot

if (-not (Test-Path -LiteralPath ".env" -PathType Leaf)) {
    throw "Missing project .env. Create and validate the local stack first with npm run dev:setup."
}

$requestedCredentialPath = if ([System.IO.Path]::IsPathRooted($CredentialPath)) {
    $CredentialPath
}
else {
    Join-Path $projectRoot $CredentialPath
}
if (-not (Test-Path -LiteralPath $requestedCredentialPath -PathType Leaf)) {
    throw "The external Clinical One credential file was not found."
}
$resolvedCredentialPath = (Resolve-Path -LiteralPath $requestedCredentialPath).Path
$requestedReportDirectory = if ([System.IO.Path]::IsPathRooted($ReportDirectory)) {
    $ReportDirectory
}
else {
    Join-Path $projectRoot $ReportDirectory
}
$resolvedReportDirectory = [System.IO.Path]::GetFullPath($requestedReportDirectory)
$allowedReportRoot = [System.IO.Path]::GetFullPath((Join-Path $projectRoot "reports\clinical-one-uat"))
$allowedReportPrefix = $allowedReportRoot + [System.IO.Path]::DirectorySeparatorChar
if (
    -not $resolvedReportDirectory.Equals($allowedReportRoot, [System.StringComparison]::OrdinalIgnoreCase) -and
    -not $resolvedReportDirectory.StartsWith($allowedReportPrefix, [System.StringComparison]::OrdinalIgnoreCase)
) {
    throw "ReportDirectory must remain inside reports\clinical-one-uat."
}
$reportName = "stage1-uat-{0}.json" -f ([DateTimeOffset]::UtcNow.ToString("yyyyMMddTHHmmssfffZ"))
$reportPath = Join-Path $resolvedReportDirectory $reportName

Write-Host "This runs one bounded synchronization against the approved Clinical One TEST tenant." -ForegroundColor Yellow
Write-Host "Automatic scheduling remains disabled and the base runtime is restored afterward." -ForegroundColor Yellow
$acknowledgement = Read-Host "Type RUN_ZERO2_TEST_UAT to continue"
if ($acknowledgement -cne "RUN_ZERO2_TEST_UAT") {
    throw "Clinical One UAT acknowledgement was not provided. No runtime setting was changed."
}
$null = New-Item -ItemType Directory -Path $resolvedReportDirectory -Force

$variableNames = @(
    "C1_UAT_ACKNOWLEDGE",
    "C1_UAT_WINDOW_MINUTES",
    "C1_UAT_TIMEOUT_SECONDS",
    "C1_CREDENTIAL_FILE",
    "C1_UAT_REPORT_PATH"
)
$previousValues = @{}
foreach ($name in $variableNames) {
    $existing = Get-Item -LiteralPath "Env:$name" -ErrorAction SilentlyContinue
    $previousValues[$name] = if ($null -eq $existing) { $null } else { $existing.Value }
}

$uatExitCode = 1
try {
    $env:C1_UAT_ACKNOWLEDGE = "RUN_ZERO2_TEST_UAT"
    $env:C1_UAT_WINDOW_MINUTES = [string]$WindowMinutes
    $env:C1_UAT_TIMEOUT_SECONDS = [string]$TimeoutSeconds
    $env:C1_CREDENTIAL_FILE = $resolvedCredentialPath
    $env:C1_UAT_REPORT_PATH = $reportPath

    & npm.cmd run c1:uat
    $uatExitCode = $LASTEXITCODE
}
finally {
    foreach ($name in $variableNames) {
        if ($null -eq $previousValues[$name]) {
            Remove-Item -LiteralPath "Env:$name" -ErrorAction SilentlyContinue
        }
        else {
            Set-Item -LiteralPath "Env:$name" -Value $previousValues[$name]
        }
    }
}

if (Test-Path -LiteralPath $reportPath -PathType Leaf) {
    Write-Host "Sanitized UAT report: $reportPath" -ForegroundColor Cyan
}

if ($uatExitCode -eq 3) {
    throw "Batch 7I completed safely, but no subjects were observed in the bounded window."
}
if ($uatExitCode -ne 0) {
    throw "Batch 7I Clinical One UAT failed safely with exit code $uatExitCode."
}
