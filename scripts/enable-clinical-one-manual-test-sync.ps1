param(
    [string]$CredentialPath = "..\clinical_one.json",
    [string]$AcceptanceId = ""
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

$inspectionOutput = @(& node --import tsx scripts/inspect-clinical-one-uat-acceptance.ts --acceptance-id $AcceptanceId)
if ($LASTEXITCODE -ne 0) {
    throw "The selected Batch 7J acceptance record is invalid."
}
$inspection = ($inspectionOutput -join [Environment]::NewLine) | ConvertFrom-Json
if (
    $inspection.outcome -ne "VALID" -or
    $inspection.authorizations.manualIncrementalTestSync -ne $true -or
    $inspection.authorizations.manualFullTestSync -ne $false -or
    $inspection.authorizations.manualReprocessTestSync -ne $false -or
    $inspection.authorizations.automaticTestSync -ne $false -or
    $inspection.authorizations.productionSync -ne $false
) {
    throw "The acceptance record does not contain the approved manual-incremental-only scope."
}

Write-Host "This enables only manual incremental Clinical One TEST sync." -ForegroundColor Yellow
Write-Host "FULL, REPROCESS, automatic scheduling, and production remain blocked." -ForegroundColor Yellow
$acknowledgement = Read-Host "Type ENABLE_ZERO2_MANUAL_TEST_SYNC to continue"
if ($acknowledgement -cne "ENABLE_ZERO2_MANUAL_TEST_SYNC") {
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
    "C1_SYNC_UAT_ACCEPTANCE_FINGERPRINT"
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
    & docker compose @composeFiles exec -T api node -e "if(process.env.C1_API_SYNC_ENABLED!=='true'||process.env.C1_SYNC_SCHEDULE_ENABLED!=='false'||process.env.C1_CREDENTIAL_FILE!=='/run/secrets/clinical_one.json')process.exit(2)"
    if ($LASTEXITCODE -ne 0) {
        throw "The API container did not retain the required manual-only runtime boundary."
    }
    $activated = $true
}
finally {
    if (-not $activated) {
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

Write-Host "Manual incremental Clinical One TEST sync is enabled." -ForegroundColor Green
Write-Host "Automatic scheduling, FULL, REPROCESS, and production remain disabled." -ForegroundColor Green
Write-Host "Use .\scripts\disable-clinical-one-manual-test-sync.ps1 to return to the fail-closed runtime." -ForegroundColor Cyan
