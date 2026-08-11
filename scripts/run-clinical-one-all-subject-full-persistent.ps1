param(
    [string]$CredentialPath = "..\clinical_one.json",
    [string]$AcceptanceId = "",
    [int]$TimeoutSeconds = 14400
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $projectRoot

if ($TimeoutSeconds -lt 300 -or $TimeoutSeconds -gt 28800) {
    throw "TimeoutSeconds must be between 300 and 28800."
}
if (-not (Test-Path -LiteralPath ".env" -PathType Leaf)) {
    throw "Missing project .env. Run npm run dev:setup first."
}

& docker info --format "{{.ServerVersion}}" | Out-Null
if ($LASTEXITCODE -ne 0) {
    throw "Docker Desktop is not running or its Linux container engine is unavailable."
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
    $records = @(
        Get-ChildItem -LiteralPath ".\config\clinical-one\uat-acceptance" `
            -File -Filter "*.json"
    )
    if ($records.Count -ne 1) {
        throw "Specify -AcceptanceId. Automatic selection requires exactly one acceptance JSON record."
    }
    $AcceptanceId = $records[0].BaseName
}
if ($AcceptanceId -notmatch '^[a-z0-9][a-z0-9-]{2,99}$') {
    throw "AcceptanceId has an invalid format."
}

$inspectionOutput = @(
    & node --import tsx scripts/inspect-clinical-one-uat-acceptance.ts `
        --acceptance-id $AcceptanceId
)
if ($LASTEXITCODE -ne 0) {
    throw "The selected Clinical One UAT acceptance record is invalid."
}
$inspection = ($inspectionOutput -join [Environment]::NewLine) | ConvertFrom-Json
if (
    $inspection.outcome -ne "VALID" -or
    $inspection.authorizations.manualFullTestSync -ne $true -or
    $inspection.authorizations.productionSync -ne $false
) {
    throw "The acceptance record does not authorize a manual full TEST sync."
}

Write-Host "This loads every current subject accessible in the configured Clinical One TEST study." -ForegroundColor Yellow
Write-Host "The resulting Subject rows, snapshots, mapped projections, and default filter profile will be retained for UI inspection." -ForegroundColor Yellow
Write-Host "It does not delete existing local subjects and it does not enable automatic scheduling or production sync." -ForegroundColor Yellow
$acknowledgement = Read-Host "Type RUN_ZERO2_PERSISTENT_ALL_SUBJECT_FULL_SYNC to continue"
if ($acknowledgement -cne "RUN_ZERO2_PERSISTENT_ALL_SUBJECT_FULL_SYNC") {
    throw "Persistent Full Sync acknowledgement was not provided. No runtime setting was changed."
}

$composeFiles = @(
    "-f", "docker-compose.yml",
    "-f", "docker-compose.c1-all-subject-test.yml"
)
$environmentNames = @(
    "C1_HOST_CREDENTIAL_FILE",
    "C1_SYNC_UAT_ACCEPTANCE_ID",
    "C1_SYNC_UAT_ACCEPTANCE_FINGERPRINT",
    "C1_ALL_SUBJECT_TEST_ACKNOWLEDGE",
    "C1_ALL_SUBJECT_RETAIN_DATA",
    "C1_ALL_SUBJECT_FULL_TIMEOUT_SECONDS",
    "C1_ALL_SUBJECT_REPORT_PATH"
)
$previousEnvironment = @{}
foreach ($name in $environmentNames) {
    $existing = Get-Item -LiteralPath "Env:$name" -ErrorAction SilentlyContinue
    $previousEnvironment[$name] = if ($null -eq $existing) {
        $null
    }
    else {
        $existing.Value
    }
}

$timestamp = (Get-Date).ToUniversalTime().ToString("yyyyMMddTHHmmssfffZ")
$relativeReportPath = ".\reports\clinical-one-all-subject-persistent\all-subject-full-persistent-$timestamp.json"
$absoluteReportPath = Join-Path $projectRoot $relativeReportPath
$runError = $null
$databaseState = $null
$runPassed = $false

function Wait-ComposeServicesHealthy {
    param(
        [string[]]$Files,
        [string[]]$Services,
        [int]$Seconds = 240
    )

    $deadline = (Get-Date).AddSeconds($Seconds)
    while ((Get-Date) -lt $deadline) {
        $allHealthy = $true
        foreach ($service in $Services) {
            $containerId = @(& docker compose @Files ps --quiet $service) |
                Select-Object -First 1
            if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($containerId)) {
                $allHealthy = $false
                continue
            }
            $state = @(
                & docker inspect --format `
                    '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' `
                    ($containerId.Trim())
            ) | Select-Object -First 1
            if ($LASTEXITCODE -ne 0 -or $state -ne "healthy") {
                $allHealthy = $false
            }
        }
        if ($allHealthy) {
            return
        }
        Start-Sleep -Seconds 2
    }
    throw "The required Docker services did not become healthy within $Seconds seconds."
}

function Read-PersistentDatabaseState {
    $sql = @'
SELECT json_build_object(
  'subjects', (SELECT COUNT(*) FROM "Subject"),
  'snapshots', (SELECT COUNT(*) FROM "ClinicalOneSubjectSnapshot"),
  'snapshotObservations', (SELECT COUNT(*) FROM "ClinicalOneSnapshotObservation"),
  'configurationProfiles', (SELECT COUNT(*) FROM "ConfigurationProfile"),
  'configurationVersions', (SELECT COUNT(*) FROM "ConfigurationVersion"),
  'filterDefinitions', (SELECT COUNT(*) FROM "FilterDefinition"),
  'savedSubjectFilters', (SELECT COUNT(*) FROM "SavedSubjectFilter")
)::text;
'@
    $output = @(
        $sql | & docker compose -f docker-compose.yml exec -T db sh -c `
            'psql -X --quiet --tuples-only --no-align -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
    )
    if ($LASTEXITCODE -ne 0) {
        throw "The persistent TEST database state could not be read."
    }
    $jsonLine = $output |
        Where-Object { $_ -match '^\s*\{' } |
        Select-Object -Last 1
    if ([string]::IsNullOrWhiteSpace($jsonLine)) {
        throw "The persistent TEST database state result was not returned."
    }
    return $jsonLine | ConvertFrom-Json
}

try {
    Write-Host "Starting PostgreSQL and ensuring the default filter profile is present." -ForegroundColor Cyan
    & docker compose -f docker-compose.yml up --detach db
    if ($LASTEXITCODE -ne 0) {
        throw "PostgreSQL could not be started."
    }
    Wait-ComposeServicesHealthy -Files @("-f", "docker-compose.yml") -Services @("db")

    & docker compose -f docker-compose.yml build migrate
    if ($LASTEXITCODE -ne 0) {
        throw "The migration/seed image could not be built."
    }
    & docker compose -f docker-compose.yml run --rm --no-deps migrate `
        sh -c "npm run db:migrate:deploy && npm run db:seed:prod"
    if ($LASTEXITCODE -ne 0) {
        throw "The database migrations and default filter profile could not be restored."
    }

    Write-Host "Refreshing and verifying the local application stack." -ForegroundColor Cyan
    & npm.cmd run dev:up -- --skip-build
    if ($LASTEXITCODE -ne 0) {
        throw "The local application stack could not be prepared."
    }

    $env:C1_HOST_CREDENTIAL_FILE = $resolvedCredentialPath
    $env:C1_SYNC_UAT_ACCEPTANCE_ID = [string]$inspection.acceptanceId
    $env:C1_SYNC_UAT_ACCEPTANCE_FINGERPRINT = [string]$inspection.acceptanceFingerprint
    $env:C1_ALL_SUBJECT_TEST_ACKNOWLEDGE = "RUN_ZERO2_ALL_SUBJECT_FULL_SYNC_TEST"
    $env:C1_ALL_SUBJECT_RETAIN_DATA = "true"
    $env:C1_ALL_SUBJECT_FULL_TIMEOUT_SECONDS = [string]$TimeoutSeconds
    $env:C1_ALL_SUBJECT_REPORT_PATH = $relativeReportPath

    & docker compose @composeFiles config --quiet
    if ($LASTEXITCODE -ne 0) {
        throw "The persistent all-subject TEST Compose profile is invalid."
    }

    Write-Host "Starting the all-subject TEST runtime. The API credentials remain mounted read-only outside the repository." -ForegroundColor Cyan
    & docker compose @composeFiles up --detach --build --no-deps --force-recreate api worker
    if ($LASTEXITCODE -ne 0) {
        throw "The persistent all-subject TEST runtime could not be started."
    }
    Wait-ComposeServicesHealthy -Files $composeFiles -Services @("api", "worker")

    & docker compose @composeFiles exec -T api node -e `
        "if(process.env.C1_API_SYNC_ENABLED!=='true'||process.env.C1_SYNC_MODE!=='test'||process.env.C1_SYNC_SCHEDULE_ENABLED!=='false'||process.env.C1_LIVE_DEMO_SUBJECT_SCOPE_ACTIVE!=='false'||process.env.C1_APPROVED_SUBJECT_UAT_ACTIVE!=='false'||process.env.C1_CREDENTIAL_FILE!=='/run/secrets/clinical_one.json')process.exit(2)"
    if ($LASTEXITCODE -ne 0) {
        throw "The API container does not have the required persistent all-subject TEST boundary."
    }

    Write-Host "Starting the real persistent all-subject FULL sync. Progress will be printed every 15 seconds." -ForegroundColor Cyan
    & node --env-file-if-exists=.env scripts/run-clinical-one-all-subject-full-test.mjs
    if ($LASTEXITCODE -ne 0) {
        throw "The persistent all-subject FULL sync did not pass."
    }

    $report = Get-Content -LiteralPath $absoluteReportPath -Raw | ConvertFrom-Json
    if ($report.overall -ne "PASS_PERSISTED") {
        throw "The persistent all-subject FULL report did not pass."
    }
    $databaseState = Read-PersistentDatabaseState
    $discovered = [int64]$report.run.discoveredSubjects
    if (
        $discovered -lt 2 -or
        [int64]$databaseState.subjects -ne $discovered -or
        [int64]$databaseState.snapshots -ne $discovered -or
        [int64]$databaseState.snapshotObservations -lt $discovered -or
        [int64]$databaseState.configurationProfiles -lt 1 -or
        [int64]$databaseState.configurationVersions -lt 1 -or
        [int64]$databaseState.filterDefinitions -lt 1
    ) {
        throw "The retained database rows or restored filter profile do not match the FULL run counters."
    }

    $report | Add-Member -NotePropertyName retainedDatabase `
        -NotePropertyValue $databaseState -Force
    $report | Add-Member -NotePropertyName runtime `
        -NotePropertyValue ([ordered]@{
            apiSourceEnabled = $true
            mode = "test"
            automaticScheduleEnabled = $false
            allSubjectScope = $true
            productionSyncEnabled = $false
        }) -Force
    $report | ConvertTo-Json -Depth 20 |
        Set-Content -LiteralPath $absoluteReportPath -Encoding utf8
    $runPassed = $true
}
catch {
    $runError = $_
}
finally {
    foreach ($name in $environmentNames) {
        if ($null -eq $previousEnvironment[$name]) {
            Remove-Item -LiteralPath "Env:$name" -ErrorAction SilentlyContinue
        }
        else {
            Set-Item -LiteralPath "Env:$name" -Value $previousEnvironment[$name]
        }
    }
}

if ($null -ne $runError) {
    throw "Persistent all-subject FULL sync failed; existing database data was not deleted: $($runError.Exception.Message)"
}
if (-not $runPassed) {
    throw "Persistent all-subject FULL sync did not reach a verified terminal state."
}

Write-Host "Persistent all-subject FULL sync passed." -ForegroundColor Green
Write-Host "Retained Subject rows: $([int64]$databaseState.subjects)" -ForegroundColor Green
Write-Host "Retained Clinical One snapshots: $([int64]$databaseState.snapshots)" -ForegroundColor Green
Write-Host "Restored filter definitions: $([int64]$databaseState.filterDefinitions)" -ForegroundColor Green
Write-Host "The all-subject TEST API runtime remains enabled; automatic scheduling and production sync remain disabled." -ForegroundColor Green
Write-Host "Open http://127.0.0.1:8080 and refresh the Subjects page." -ForegroundColor Cyan
Write-Host "Sanitized report: $absoluteReportPath" -ForegroundColor Cyan
