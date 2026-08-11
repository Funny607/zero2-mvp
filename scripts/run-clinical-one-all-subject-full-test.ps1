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

Write-Host "This is a destructive, local TEST-database verification." -ForegroundColor Yellow
Write-Host "Before the run it deletes every Subject and Clinical One snapshot/cursor from the local TEST database." -ForegroundColor Yellow
Write-Host "After the run it deletes all test-created subjects/snapshots again." -ForegroundColor Yellow
Write-Host "Default filter configuration, custom filter profiles, and personal saved views are preserved." -ForegroundColor Yellow
Write-Host "Only the sanitized sync run/report is retained. Production sync remains disabled." -ForegroundColor Yellow
$acknowledgement = Read-Host "Type RUN_ZERO2_ALL_SUBJECT_FULL_SYNC_TEST_AND_DELETE_DATA to continue"
if ($acknowledgement -cne "RUN_ZERO2_ALL_SUBJECT_FULL_SYNC_TEST_AND_DELETE_DATA") {
    throw "Destructive test acknowledgement was not provided. No data was changed."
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
$relativeReportPath = ".\reports\clinical-one-all-subject-full-test\all-subject-full-$timestamp.json"
$absoluteReportPath = Join-Path $projectRoot $relativeReportPath
$testError = $null
$stopError = $null
$cleanupError = $null
$reportError = $null
$restoreError = $null
$testPassed = $false
$initialCleanup = $null
$databaseBeforeCleanup = $null
$databaseAfterCleanup = $null

function Stop-SyncRuntime {
    & docker compose -f docker-compose.yml stop --timeout 120 worker api
    if ($LASTEXITCODE -ne 0) {
        throw "The API and worker could not be stopped safely."
    }
}

function Invoke-TestDatabaseCleanup {
    $cleanupSql = Get-Content `
        -LiteralPath ".\scripts\clinical-one-all-subject-test-cleanup.sql" `
        -Raw
    $output = @(
        $cleanupSql | & docker compose -f docker-compose.yml exec -T db sh -c `
            'psql -X --quiet --tuples-only --no-align -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
    )
    if ($LASTEXITCODE -ne 0) {
        throw "The destructive TEST database cleanup transaction failed."
    }
    $jsonLine = $output |
        Where-Object { $_ -match '^\s*\{' } |
        Select-Object -Last 1
    if ([string]::IsNullOrWhiteSpace($jsonLine)) {
        throw "The cleanup verification result was not returned."
    }
    $state = $jsonLine | ConvertFrom-Json
    $expectedZero = @(
        "subjects",
        "snapshots",
        "snapshotObservations",
        "activeClinicalOneJobs"
    )
    foreach ($property in $expectedZero) {
        if ([int64]$state.$property -ne 0) {
            throw "Cleanup verification failed for $property."
        }
    }
    if (
        [int64]$state.defaultConfigurationProfiles -ne 1 -or
        [int64]$state.defaultActiveVersions -ne 1 -or
        [int64]$state.defaultActiveFilterDefinitions -ne 9
    ) {
        throw "Cleanup verification found a missing or changed default subject-dashboard filter contract."
    }
    return $state
}

function Read-TestDatabaseState {
    $sql = @'
SELECT json_build_object(
  'subjects', (SELECT COUNT(*) FROM "Subject"),
  'snapshots', (SELECT COUNT(*) FROM "ClinicalOneSubjectSnapshot"),
  'snapshotObservations', (SELECT COUNT(*) FROM "ClinicalOneSnapshotObservation"),
  'configurationProfiles', (SELECT COUNT(*) FROM "ConfigurationProfile"),
  'configurationVersions', (SELECT COUNT(*) FROM "ConfigurationVersion"),
  'filterDefinitions', (SELECT COUNT(*) FROM "FilterDefinition"),
  'savedSubjectFilters', (SELECT COUNT(*) FROM "SavedSubjectFilter"),
  'defaultConfigurationProfiles', (
    SELECT COUNT(*) FROM "ConfigurationProfile" WHERE key = 'subject-dashboard'
  ),
  'defaultActiveVersions', (
    SELECT COUNT(*)
    FROM "ConfigurationProfile" AS profile
    JOIN "ConfigurationVersion" AS version
      ON version.id = profile."activeVersionId"
    WHERE profile.key = 'subject-dashboard' AND version.status = 'ACTIVE'
  ),
  'defaultActiveFilterDefinitions', (
    SELECT COUNT(*)
    FROM "ConfigurationProfile" AS profile
    JOIN "FilterDefinition" AS filter
      ON filter."versionId" = profile."activeVersionId"
    WHERE profile.key = 'subject-dashboard'
  )
)::text;
'@
    $output = @(
        $sql | & docker compose -f docker-compose.yml exec -T db sh -c `
            'psql -X --quiet --tuples-only --no-align -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
    )
    if ($LASTEXITCODE -ne 0) {
        throw "The TEST database state could not be read."
    }
    $jsonLine = $output |
        Where-Object { $_ -match '^\s*\{' } |
        Select-Object -Last 1
    if ([string]::IsNullOrWhiteSpace($jsonLine)) {
        throw "The TEST database state result was not returned."
    }
    return $jsonLine | ConvertFrom-Json
}

function Wait-ComposeServicesHealthy {
    param(
        [string[]]$Files,
        [int]$Seconds = 240
    )

    $deadline = (Get-Date).AddSeconds($Seconds)
    while ((Get-Date) -lt $deadline) {
        $allHealthy = $true
        foreach ($service in @("api", "worker")) {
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
    throw "The API and worker did not become healthy within $Seconds seconds."
}

try {
    Write-Host "Refreshing the fail-closed stack and applying migrations." -ForegroundColor Cyan
    & npm.cmd run dev:up
    if ($LASTEXITCODE -ne 0) {
        throw "The fail-closed base stack could not be prepared."
    }

    Write-Host "Stopping the sync runtime before the initial database cleanup." -ForegroundColor Cyan
    Stop-SyncRuntime
    $initialCleanup = Invoke-TestDatabaseCleanup
    Write-Host "Initial Subject cleanup verified; all filter configuration was preserved." -ForegroundColor Green

    $env:C1_HOST_CREDENTIAL_FILE = $resolvedCredentialPath
    $env:C1_SYNC_UAT_ACCEPTANCE_ID = [string]$inspection.acceptanceId
    $env:C1_SYNC_UAT_ACCEPTANCE_FINGERPRINT = [string]$inspection.acceptanceFingerprint
    $env:C1_ALL_SUBJECT_TEST_ACKNOWLEDGE = "RUN_ZERO2_ALL_SUBJECT_FULL_SYNC_TEST"
    $env:C1_ALL_SUBJECT_FULL_TIMEOUT_SECONDS = [string]$TimeoutSeconds
    $env:C1_ALL_SUBJECT_REPORT_PATH = $relativeReportPath

    & docker compose @composeFiles config --quiet
    if ($LASTEXITCODE -ne 0) {
        throw "The all-subject TEST Compose profile is invalid."
    }

    Write-Host "Building and starting the unbounded all-subject TEST runtime." -ForegroundColor Cyan
    & docker compose @composeFiles up --detach --build --no-deps --force-recreate api worker
    if ($LASTEXITCODE -ne 0) {
        throw "The all-subject TEST runtime could not be started."
    }
    Wait-ComposeServicesHealthy -Files $composeFiles

    & docker compose @composeFiles exec -T api node -e `
        "if(process.env.C1_API_SYNC_ENABLED!=='true'||process.env.C1_SYNC_MODE!=='test'||process.env.C1_SYNC_SCHEDULE_ENABLED!=='false'||process.env.C1_LIVE_DEMO_SUBJECT_SCOPE_ACTIVE!=='false'||process.env.C1_APPROVED_SUBJECT_UAT_ACTIVE!=='false'||process.env.C1_CREDENTIAL_FILE!=='/run/secrets/clinical_one.json')process.exit(2)"
    if ($LASTEXITCODE -ne 0) {
        throw "The API container does not have the required all-subject TEST boundary."
    }

    Write-Host "Starting the real all-subject FULL sync. Progress will be printed every 15 seconds." -ForegroundColor Cyan
    & node --env-file-if-exists=.env scripts/run-clinical-one-all-subject-full-test.mjs
    if ($LASTEXITCODE -ne 0) {
        throw "The all-subject FULL sync did not pass."
    }

    $report = Get-Content -LiteralPath $absoluteReportPath -Raw | ConvertFrom-Json
    if ($report.overall -ne "PASS_PENDING_CLEANUP") {
        throw "The all-subject FULL report did not pass before cleanup."
    }
    $databaseBeforeCleanup = Read-TestDatabaseState
    $discovered = [int64]$report.run.discoveredSubjects
    if (
        $discovered -lt 2 -or
        [int64]$databaseBeforeCleanup.subjects -ne $discovered -or
        [int64]$databaseBeforeCleanup.snapshots -ne $discovered -or
        [int64]$databaseBeforeCleanup.snapshotObservations -lt $discovered -or
        [int64]$databaseBeforeCleanup.defaultConfigurationProfiles -ne 1 -or
        [int64]$databaseBeforeCleanup.defaultActiveVersions -ne 1 -or
        [int64]$databaseBeforeCleanup.defaultActiveFilterDefinitions -ne 9 -or
        [int64]$databaseBeforeCleanup.configurationProfiles -ne [int64]$initialCleanup.configurationProfiles -or
        [int64]$databaseBeforeCleanup.configurationVersions -ne [int64]$initialCleanup.configurationVersions -or
        [int64]$databaseBeforeCleanup.filterDefinitions -ne [int64]$initialCleanup.filterDefinitions -or
        [int64]$databaseBeforeCleanup.savedSubjectFilters -ne [int64]$initialCleanup.savedSubjectFilters
    ) {
        throw "Database verification before final cleanup did not match the FULL run counters."
    }
    $testPassed = $true
}
catch {
    $testError = $_
}
finally {
    try {
        Write-Host "Stopping the TEST runtime before mandatory final cleanup." -ForegroundColor Cyan
        Stop-SyncRuntime
    }
    catch {
        $stopError = $_
    }

    try {
        Write-Host "Performing mandatory final database cleanup." -ForegroundColor Cyan
        $databaseAfterCleanup = Invoke-TestDatabaseCleanup
        if ($null -ne $initialCleanup) {
            foreach ($property in @(
                "configurationProfiles",
                "configurationVersions",
                "filterDefinitions",
                "savedSubjectFilters"
            )) {
                if ([int64]$databaseAfterCleanup.$property -ne [int64]$initialCleanup.$property) {
                    throw "Final cleanup changed preserved filter data: $property."
                }
            }
        }
        Write-Host "Final Subject, snapshot, and cursor cleanup verified; all filter configuration was preserved." -ForegroundColor Green
    }
    catch {
        $cleanupError = $_
    }

    if (Test-Path -LiteralPath $absoluteReportPath -PathType Leaf) {
        try {
            $report = Get-Content -LiteralPath $absoluteReportPath -Raw | ConvertFrom-Json
            $report | Add-Member -NotePropertyName databaseBeforeCleanup `
                -NotePropertyValue $databaseBeforeCleanup -Force
            $report.cleanup = [ordered]@{
                verified = ($null -eq $cleanupError)
                subjectsRemaining = if ($null -eq $databaseAfterCleanup) { $null } else { [int64]$databaseAfterCleanup.subjects }
                snapshotsRemaining = if ($null -eq $databaseAfterCleanup) { $null } else { [int64]$databaseAfterCleanup.snapshots }
                snapshotObservationsRemaining = if ($null -eq $databaseAfterCleanup) { $null } else { [int64]$databaseAfterCleanup.snapshotObservations }
                configurationProfilesRemaining = if ($null -eq $databaseAfterCleanup) { $null } else { [int64]$databaseAfterCleanup.configurationProfiles }
                configurationVersionsRemaining = if ($null -eq $databaseAfterCleanup) { $null } else { [int64]$databaseAfterCleanup.configurationVersions }
                filterDefinitionsRemaining = if ($null -eq $databaseAfterCleanup) { $null } else { [int64]$databaseAfterCleanup.filterDefinitions }
                savedSubjectFiltersRemaining = if ($null -eq $databaseAfterCleanup) { $null } else { [int64]$databaseAfterCleanup.savedSubjectFilters }
                defaultConfigurationProfilesRemaining = if ($null -eq $databaseAfterCleanup) { $null } else { [int64]$databaseAfterCleanup.defaultConfigurationProfiles }
                defaultActiveVersionsRemaining = if ($null -eq $databaseAfterCleanup) { $null } else { [int64]$databaseAfterCleanup.defaultActiveVersions }
                defaultActiveFilterDefinitionsRemaining = if ($null -eq $databaseAfterCleanup) { $null } else { [int64]$databaseAfterCleanup.defaultActiveFilterDefinitions }
                activeClinicalOneJobsRemaining = if ($null -eq $databaseAfterCleanup) { $null } else { [int64]$databaseAfterCleanup.activeClinicalOneJobs }
            }
            $report.overall = if (
                $testPassed -and
                $null -eq $stopError -and
                $null -eq $cleanupError
            ) {
                "PASS"
            }
            else {
                "FAIL"
            }
            $report | ConvertTo-Json -Depth 20 |
                Set-Content -LiteralPath $absoluteReportPath -Encoding utf8
        }
        catch {
            $reportError = $_
        }
    }

    try {
        Write-Host "Restoring the fail-closed API and worker with preserved filter configuration." -ForegroundColor Cyan
        & docker compose -f docker-compose.yml up --detach --no-deps --force-recreate api worker
        if ($LASTEXITCODE -ne 0) {
            throw "The fail-closed API and worker could not be restored."
        }
        Wait-ComposeServicesHealthy -Files @("-f", "docker-compose.yml")
        & docker compose -f docker-compose.yml exec -T api node -e `
            "if(process.env.C1_API_SYNC_ENABLED!=='false'||process.env.C1_SYNC_SCHEDULE_ENABLED!=='false')process.exit(2)"
        if ($LASTEXITCODE -ne 0) {
            throw "The restored API is not fail-closed."
        }
    }
    catch {
        $restoreError = $_
    }

    foreach ($name in $environmentNames) {
        if ($null -eq $previousEnvironment[$name]) {
            Remove-Item -LiteralPath "Env:$name" -ErrorAction SilentlyContinue
        }
        else {
            Set-Item -LiteralPath "Env:$name" -Value $previousEnvironment[$name]
        }
    }
}

if ($null -ne $cleanupError) {
    throw "Mandatory final cleanup failed: $($cleanupError.Exception.Message)"
}
if ($null -ne $stopError) {
    throw "Final cleanup ran, but the TEST runtime stop was not verified: $($stopError.Exception.Message)"
}
if ($null -ne $reportError) {
    throw "Final cleanup completed, but the sanitized report could not be finalized: $($reportError.Exception.Message)"
}
if ($null -ne $restoreError) {
    throw "The test data was cleaned, but fail-closed runtime restoration failed: $($restoreError.Exception.Message)"
}
if ($null -ne $testError) {
    throw "All-subject FULL test failed; final cleanup completed: $($testError.Exception.Message)"
}

Write-Host "All current Clinical One TEST subjects were discovered, loaded, projected, and counted successfully." -ForegroundColor Green
Write-Host "All test-created Subject rows/snapshots were deleted afterward; filter profiles and saved views were preserved." -ForegroundColor Green
Write-Host "Sanitized report: $absoluteReportPath" -ForegroundColor Cyan
