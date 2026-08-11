param(
    [string]$CredentialPath = "..\clinical_one.json",
    [string]$ApprovedSubjectNumber = "",
    [ValidateRange(60, 1800)]
    [int]$TimeoutSeconds = 600,
    [string]$ReportDirectory = ".\reports\clinical-one-approved-subject-uat"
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

if ([string]::IsNullOrWhiteSpace($ApprovedSubjectNumber)) {
    $ApprovedSubjectNumber = Read-Host "Input the same approved Clinical One TEST Subject Number that passed Stage B"
}
$ApprovedSubjectNumber = $ApprovedSubjectNumber.Trim()
if ($ApprovedSubjectNumber -cnotmatch '^[A-Za-z0-9][A-Za-z0-9._/-]{0,99}$') {
    throw "The approved TEST Subject Number format is invalid. No runtime setting was changed."
}

$requestedReportDirectory = if ([System.IO.Path]::IsPathRooted($ReportDirectory)) {
    $ReportDirectory
}
else {
    Join-Path $projectRoot $ReportDirectory
}
$resolvedReportDirectory = [System.IO.Path]::GetFullPath($requestedReportDirectory)
$allowedReportRoot = [System.IO.Path]::GetFullPath((Join-Path $projectRoot "reports\clinical-one-approved-subject-uat"))
$allowedReportPrefix = $allowedReportRoot + [System.IO.Path]::DirectorySeparatorChar
if (
    -not $resolvedReportDirectory.Equals($allowedReportRoot, [System.StringComparison]::OrdinalIgnoreCase) -and
    -not $resolvedReportDirectory.StartsWith($allowedReportPrefix, [System.StringComparison]::OrdinalIgnoreCase)
) {
    throw "ReportDirectory must remain inside reports\clinical-one-approved-subject-uat."
}
$reportName = "approved-subject-uat-{0}.json" -f ([DateTimeOffset]::UtcNow.ToString("yyyyMMddTHHmmssfffZ"))
$reportPath = Join-Path $resolvedReportDirectory $reportName

Write-Host "This runs one approved TEST subject through the real API, v6 mapping, local database, sensitive source projection, and dashboard." -ForegroundColor Yellow
Write-Host "It uses REPROCESS, does not advance the normal incremental cursor, and restores the fail-closed runtime afterward." -ForegroundColor Yellow
Write-Host "This component UAT does not replace Batch 7I/7J incremental acceptance." -ForegroundColor Yellow
$acknowledgement = Read-Host "Type RUN_ZERO2_APPROVED_SUBJECT_UAT to continue"
if ($acknowledgement -cne "RUN_ZERO2_APPROVED_SUBJECT_UAT") {
    throw "Approved-subject UAT acknowledgement was not provided. No runtime setting was changed."
}
$null = New-Item -ItemType Directory -Path $resolvedReportDirectory -Force

$variableNames = @(
    "C1_UAT_ACKNOWLEDGE",
    "C1_UAT_WINDOW_MINUTES",
    "C1_UAT_TIMEOUT_SECONDS",
    "C1_CREDENTIAL_FILE",
    "C1_UAT_REPORT_PATH",
    "C1_UAT_ACTIVE",
    "C1_APPROVED_SUBJECT_UAT_ACTIVE",
    "C1_UAT_APPROVED_SUBJECT_NUMBER"
)
$previousValues = @{}
foreach ($name in $variableNames) {
    $existing = Get-Item -LiteralPath "Env:$name" -ErrorAction SilentlyContinue
    $previousValues[$name] = if ($null -eq $existing) { $null } else { $existing.Value }
}

$uatExitCode = 1
try {
    $env:C1_UAT_ACKNOWLEDGE = "RUN_ZERO2_APPROVED_SUBJECT_UAT"
    $env:C1_UAT_WINDOW_MINUTES = "10"
    $env:C1_UAT_TIMEOUT_SECONDS = [string]$TimeoutSeconds
    $env:C1_CREDENTIAL_FILE = $resolvedCredentialPath
    $env:C1_UAT_REPORT_PATH = $reportPath
    $env:C1_UAT_ACTIVE = "false"
    $env:C1_APPROVED_SUBJECT_UAT_ACTIVE = "true"
    $env:C1_UAT_APPROVED_SUBJECT_NUMBER = $ApprovedSubjectNumber

    & npm.cmd run c1:uat:approved-subject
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
    $ApprovedSubjectNumber = $null
}

if (Test-Path -LiteralPath $reportPath -PathType Leaf) {
    Write-Host "Sanitized approved-subject UAT report: $reportPath" -ForegroundColor Cyan
}
if ($uatExitCode -ne 0) {
    throw "Batch 7K approved-subject Clinical One UAT failed safely with exit code $uatExitCode."
}
