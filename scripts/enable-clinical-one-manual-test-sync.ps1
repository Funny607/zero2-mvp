param(
    [string]$CredentialPath = "..\clinical_one.json",
    [string]$AcceptanceId = "",
    [string]$ApprovedSubjectNumber = ""
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $projectRoot

if (-not (Test-Path -LiteralPath ".env" -PathType Leaf)) {
    throw "Missing project .env. Run npm run dev:setup first."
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
$projectPrefix = $projectRoot + [System.IO.Path]::DirectorySeparatorChar
if (
    $resolvedCredentialPath.Equals($projectRoot, [System.StringComparison]::OrdinalIgnoreCase) -or
    $resolvedCredentialPath.StartsWith($projectPrefix, [System.StringComparison]::OrdinalIgnoreCase)
) {
    throw "The Clinical One credential file must remain outside the repository."
}

if ([string]::IsNullOrWhiteSpace($AcceptanceId)) {
    $records = @(Get-ChildItem -LiteralPath ".\config\clinical-one\uat-acceptance" -File -Filter "*.json")
    if ($records.Count -ne 1) {
        throw "Specify -AcceptanceId. Automatic selection requires exactly one acceptance JSON record."
    }
    $AcceptanceId = $records[0].BaseName
}
if ($AcceptanceId -notmatch '^[a-z0-9][a-z0-9-]{2,99}$') {
    throw "AcceptanceId has an invalid format."
}

if ([string]::IsNullOrWhiteSpace($ApprovedSubjectNumber)) {
    $ApprovedSubjectNumber = Read-Host "Input the approved Clinical One TEST Subject Number for the bounded live demonstration"
}
$ApprovedSubjectNumber = $ApprovedSubjectNumber.Trim()
if ($ApprovedSubjectNumber -cnotmatch '^[A-Za-z0-9][A-Za-z0-9._/-]{0,99}$') {
    throw "The approved TEST Subject Number format is invalid. No runtime setting was changed."
}

$inspectionOutput = @(& node --import tsx scripts/inspect-clinical-one-uat-acceptance.ts --acceptance-id $AcceptanceId)
if ($LASTEXITCODE -ne 0) {
    throw "The selected Batch 7J acceptance record is invalid."
}
$inspection = ($inspectionOutput -join [Environment]::NewLine) | ConvertFrom-Json
if (
    $inspection.outcome -ne "VALID" -or
    $inspection.authorizations.manualIncrementalTestSync -ne $true -or
    $inspection.authorizations.manualFullTestSync -ne $true -or
    $inspection.authorizations.manualReprocessTestSync -ne $true -or
    $inspection.authorizations.automaticTestSync -ne $true -or
    $inspection.authorizations.productionSync -ne $false
) {
    throw "The acceptance record does not contain the customer-authorised live TEST scope."
}

Write-Host "This enables real Clinical One TEST API sync for one approved subject, verifies FULL sync, and enables the automatic schedule." -ForegroundColor Yellow
Write-Host "Incremental, FULL, and scheduled discovery remain bounded to that approved TEST subject for this demonstration." -ForegroundColor Yellow
Write-Host "Production sync remains blocked. Sensitive source values are Admin-only and read-only." -ForegroundColor Yellow
$acknowledgement = Read-Host "Type ENABLE_ZERO2_LIVE_DEMO_SYNC to continue"
if ($acknowledgement -cne "ENABLE_ZERO2_LIVE_DEMO_SYNC") {
    throw "Activation acknowledgement was not provided. No runtime setting was changed."
}

Write-Host "Refreshing the fail-closed base stack and applying all migrations." -ForegroundColor Cyan
& npm.cmd run dev:up
if ($LASTEXITCODE -ne 0) {
    throw "The fail-closed base stack did not verify successfully."
}

$variableNames = @(
    "C1_HOST_CREDENTIAL_FILE",
    "C1_SYNC_UAT_ACCEPTANCE_ID",
    "C1_SYNC_UAT_ACCEPTANCE_FINGERPRINT",
    "C1_LIVE_DEMO_ACKNOWLEDGE",
    "C1_LIVE_DEMO_SUBJECT_NUMBER",
    "C1_LIVE_DEMO_SUBJECT_SCOPE_ACKNOWLEDGE"
)
$previousValues = @{}
foreach ($name in $variableNames) {
    $existing = Get-Item -LiteralPath "Env:$name" -ErrorAction SilentlyContinue
    $previousValues[$name] = if ($null -eq $existing) { $null } else { $existing.Value }
}

$composeFiles = @(
    "-f", "docker-compose.yml",
    "-f", "docker-compose.c1-manual-test.yml"
)
$activated = $false
try {
    $env:C1_HOST_CREDENTIAL_FILE = $resolvedCredentialPath
    $env:C1_SYNC_UAT_ACCEPTANCE_ID = [string]$inspection.acceptanceId
    $env:C1_SYNC_UAT_ACCEPTANCE_FINGERPRINT = [string]$inspection.acceptanceFingerprint
    $env:C1_LIVE_DEMO_ACKNOWLEDGE = "ENABLE_ZERO2_LIVE_DEMO_SYNC"
    $env:C1_LIVE_DEMO_SUBJECT_NUMBER = $ApprovedSubjectNumber
    $env:C1_LIVE_DEMO_SUBJECT_SCOPE_ACKNOWLEDGE = "LIMIT_ZERO2_LIVE_DEMO_TO_APPROVED_SUBJECT"

    & docker compose @composeFiles config --quiet
    if ($LASTEXITCODE -ne 0) {
        throw "The manual TEST sync Compose profile is invalid."
    }
    & docker compose @composeFiles up --detach --build --no-deps --force-recreate api worker
    if ($LASTEXITCODE -ne 0) {
        throw "The manual TEST sync runtime could not be started."
    }

    & npm.cmd run dev:verify
    if ($LASTEXITCODE -ne 0) {
        throw "The manual TEST sync runtime did not pass stack verification."
    }
    & docker compose @composeFiles exec -T api node -e "if(process.env.C1_API_SYNC_ENABLED!=='true'||process.env.C1_SYNC_SCHEDULE_ENABLED!=='false'||process.env.C1_CREDENTIAL_FILE!=='/run/secrets/clinical_one.json'||process.env.C1_LIVE_DEMO_SUBJECT_SCOPE_ACTIVE!=='true'||process.env.C1_LIVE_DEMO_SUBJECT_SCOPE_ACKNOWLEDGE!=='LIMIT_ZERO2_LIVE_DEMO_TO_APPROVED_SUBJECT')process.exit(2)"
    if ($LASTEXITCODE -ne 0) {
        throw "The API container did not retain the required secret-mounted TEST runtime boundary."
    }
    & node --env-file-if-exists=.env scripts/activate-clinical-one-live-demo.mjs
    if ($LASTEXITCODE -ne 0) {
        throw "The live Clinical One FULL sync and automatic schedule could not be activated."
    }
    $activated = $true
}
finally {
    if (-not $activated) {
        $env:C1_LIVE_DEMO_ACKNOWLEDGE = "DISABLE_ZERO2_LIVE_DEMO_SYNC"
        & node --env-file-if-exists=.env scripts/deactivate-clinical-one-live-demo.mjs
        & docker compose -f docker-compose.yml up --detach --no-deps --force-recreate api worker
    }
    foreach ($name in $variableNames) {
        if ($null -eq $previousValues[$name]) {
            Remove-Item -LiteralPath "Env:$name" -ErrorAction SilentlyContinue
        }
        else {
            Set-Item -LiteralPath "Env:$name" -Value $previousValues[$name]
        }
    }
}

$ApprovedSubjectNumber = $null

Write-Host "Real Clinical One TEST sync is enabled and the approved-subject FULL verification completed successfully." -ForegroundColor Green
Write-Host "Automatic scheduling, FULL, INCREMENTAL, and REPROCESS are enabled within the one-subject demonstration scope; production remains disabled." -ForegroundColor Green
Write-Host "Use .\scripts\disable-clinical-one-live-demo.ps1 to return to the fail-closed runtime." -ForegroundColor Cyan
