param(
    [switch]$Execute,
    [string]$BackupRoot = "..\zero2-backups",
    [string]$ExpectedDatabaseName = "zero2_dashboard"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $projectRoot

function Get-EnvValue {
    param(
        [string]$Name,
        [string]$DefaultValue = ""
    )

    $escapedName = [regex]::Escape($Name)
    $line = Get-Content -LiteralPath ".env" |
        Where-Object { $_ -match "^\s*${escapedName}=" } |
        Select-Object -First 1
    if (-not $line) {
        return $DefaultValue
    }

    $value = $line.Substring($line.IndexOf("=") + 1).Trim()
    if (
        $value.Length -ge 2 -and
        (
            ($value.StartsWith('"') -and $value.EndsWith('"')) -or
            ($value.StartsWith("'") -and $value.EndsWith("'"))
        )
    ) {
        return $value.Substring(1, $value.Length - 2)
    }
    return $value
}

function Invoke-DatabaseJson {
    param([string]$Sql)

    $output = @(
        $Sql | & docker compose exec -T db sh -c `
            'psql -X --quiet --tuples-only --no-align -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
    )
    if ($LASTEXITCODE -ne 0) {
        throw "The local PostgreSQL query failed."
    }
    $jsonLine = $output |
        Where-Object { $_ -match '^\s*\{' } |
        Select-Object -Last 1
    if ([string]::IsNullOrWhiteSpace($jsonLine)) {
        throw "The local PostgreSQL query did not return the expected JSON state."
    }
    return $jsonLine | ConvertFrom-Json
}

function Read-DatabaseState {
    $sql = @'
SELECT json_build_object(
  'database', current_database(),
  'subjects', (SELECT COUNT(*) FROM "Subject"),
  'monitoringValues', (SELECT COUNT(*) FROM "MonitoringValue"),
  'manualValues', (SELECT COUNT(*) FROM "ManualValue"),
  'fieldOverrides', (SELECT COUNT(*) FROM "FieldOverride"),
  'fieldProjections', (SELECT COUNT(*) FROM "SubjectFieldProjection"),
  'stageStatuses', (SELECT COUNT(*) FROM "SubjectStageStatus"),
  'reportInstances', (SELECT COUNT(*) FROM "ReportInstance"),
  'snapshots', (SELECT COUNT(*) FROM "ClinicalOneSubjectSnapshot"),
  'snapshotObservations', (SELECT COUNT(*) FROM "ClinicalOneSnapshotObservation"),
  'subjectAuditLogs', (SELECT COUNT(*) FROM "AuditLog" WHERE "subjectId" IS NOT NULL),
  'syncCursors', (SELECT COUNT(*) FROM "ClinicalOneSyncCursor" WHERE mode = 'test'),
  'activeJobs', (
    SELECT COUNT(*)
    FROM "BackgroundJob"
    WHERE status IN ('PENDING', 'RUNNING', 'RETRY_WAIT')
  ),
  'activeImportBatches', (
    SELECT COUNT(*)
    FROM "ImportBatch"
    WHERE status IN ('PENDING', 'RUNNING', 'RETRY_WAIT')
  ),
  'activeLegacySyncJobs', (
    SELECT COUNT(*)
    FROM "SyncJob"
    WHERE status IN ('PENDING', 'RUNNING', 'RETRY_WAIT')
  ),
  'nonTestSnapshots', (
    SELECT COUNT(*) FROM "ClinicalOneSubjectSnapshot" WHERE mode <> 'test'
  ),
  'nonTestCursors', (
    SELECT COUNT(*) FROM "ClinicalOneSyncCursor" WHERE mode <> 'test'
  ),
  'nonTestConfigurations', (
    SELECT COUNT(*) FROM "ClinicalOneSyncConfiguration" WHERE mode <> 'test'
  ),
  'nonTestRuns', (
    SELECT COUNT(*) FROM "ClinicalOneSyncRun" WHERE mode <> 'test'
  ),
  'configurationProfiles', (SELECT COUNT(*) FROM "ConfigurationProfile"),
  'configurationVersions', (SELECT COUNT(*) FROM "ConfigurationVersion"),
  'filterDefinitions', (SELECT COUNT(*) FROM "FilterDefinition"),
  'savedSubjectFilters', (SELECT COUNT(*) FROM "SavedSubjectFilter"),
  'users', (SELECT COUNT(*) FROM "User"),
  'sites', (SELECT COUNT(*) FROM "Site"),
  'monitoringFields', (SELECT COUNT(*) FROM "MonitoringField"),
  'importBatches', (SELECT COUNT(*) FROM "ImportBatch"),
  'rawEvents', (SELECT COUNT(*) FROM "RawC1Event")
)::text;
'@
    return Invoke-DatabaseJson -Sql $sql
}

function Assert-ZeroSubjectState {
    param([object]$State)

    foreach ($property in @(
        "subjects",
        "monitoringValues",
        "manualValues",
        "fieldOverrides",
        "fieldProjections",
        "stageStatuses",
        "reportInstances",
        "snapshots",
        "snapshotObservations",
        "subjectAuditLogs",
        "syncCursors",
        "activeJobs",
        "activeImportBatches",
        "activeLegacySyncJobs"
    )) {
        if ([int64]$State.$property -ne 0) {
            throw "Local TEST reset verification failed: $property is not zero."
        }
    }
}

function Assert-PreservedState {
    param(
        [object]$Before,
        [object]$After
    )

    foreach ($property in @(
        "configurationProfiles",
        "configurationVersions",
        "filterDefinitions",
        "savedSubjectFilters",
        "users",
        "sites",
        "monitoringFields",
        "importBatches",
        "rawEvents"
    )) {
        if ([int64]$Before.$property -ne [int64]$After.$property) {
            throw "Local TEST reset changed preserved data: $property."
        }
    }

    if ([int64]$After.filterDefinitions -lt 9) {
        throw "The default filter contract is missing after the reset."
    }
}

if (-not (Test-Path -LiteralPath ".env" -PathType Leaf)) {
    throw "Missing .env. Run npm run dev:setup first."
}
if (-not (Test-Path -LiteralPath ".\scripts\clear-local-test-subject-data.sql" -PathType Leaf)) {
    throw "Missing scripts\clear-local-test-subject-data.sql."
}
if ($ExpectedDatabaseName -notmatch '^[A-Za-z][A-Za-z0-9_]{0,62}$') {
    throw "ExpectedDatabaseName has an unsafe format."
}

& node scripts/dev-stack.mjs validate
if ($LASTEXITCODE -ne 0) {
    throw "The local ZERO2 environment is invalid."
}

$bindAddress = Get-EnvValue -Name "BIND_ADDRESS" -DefaultValue "127.0.0.1"
$clinicalOneMode = Get-EnvValue -Name "CLINICAL_ONE_MODE"
$syncMode = Get-EnvValue -Name "C1_SYNC_MODE"
$databaseName = Get-EnvValue -Name "POSTGRES_DB"
if ($bindAddress -notin @("127.0.0.1", "localhost", "::1")) {
    throw "This reset is restricted to a loopback-only local stack."
}
if ($clinicalOneMode -cne "test" -or $syncMode -cne "test") {
    throw "This reset is restricted to Clinical One TEST mode."
}
if ($databaseName -cne $ExpectedDatabaseName) {
    throw "POSTGRES_DB does not match the explicitly expected local database."
}

& docker info --format "{{.ServerVersion}}" | Out-Null
if ($LASTEXITCODE -ne 0) {
    throw "Docker Desktop is not running or its Linux engine is unavailable."
}
& docker compose config --quiet
if ($LASTEXITCODE -ne 0) {
    throw "The local Docker Compose configuration is invalid."
}

$dbContainer = @(& docker compose ps --quiet db) | Select-Object -First 1
if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($dbContainer)) {
    throw "The current ZERO2 Compose project does not have a running db service."
}
$dbHealth = @(
    & docker inspect --format `
        '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' `
        ($dbContainer.Trim())
) | Select-Object -First 1
if ($LASTEXITCODE -ne 0 -or $dbHealth -ne "healthy") {
    throw "The current ZERO2 PostgreSQL service is not healthy."
}

$before = Read-DatabaseState
if ([string]$before.database -cne $ExpectedDatabaseName) {
    throw "The running PostgreSQL database is not the explicitly expected database."
}
if (
    [int64]$before.nonTestSnapshots -ne 0 -or
    [int64]$before.nonTestCursors -ne 0 -or
    [int64]$before.nonTestConfigurations -ne 0 -or
    [int64]$before.nonTestRuns -ne 0
) {
    throw "Non-TEST Clinical One state exists. Refusing to clear any data."
}
if ([int64]$before.filterDefinitions -lt 9) {
    throw "The default filter contract is already incomplete. Restore it before resetting subjects."
}

Write-Host "ZERO2 local TEST reset preview" -ForegroundColor Cyan
Write-Host "Database: $($before.database)"
Write-Host "Subjects to remove: $([int64]$before.subjects)"
Write-Host "Snapshots to remove: $([int64]$before.snapshots)"
Write-Host "Mapped projections to remove: $([int64]$before.fieldProjections)"
Write-Host "Subject audit rows to remove: $([int64]$before.subjectAuditLogs)"
Write-Host "Active jobs to cancel: $([int64]$before.activeJobs)"
Write-Host "Active import batches to cancel: $([int64]$before.activeImportBatches)"
Write-Host "Active legacy sync jobs to cancel: $([int64]$before.activeLegacySyncJobs)"
Write-Host "Filters preserved: $([int64]$before.filterDefinitions)"
Write-Host "Saved views preserved: $([int64]$before.savedSubjectFilters)"
Write-Host "Users preserved: $([int64]$before.users)"
Write-Host "Import history/raw events preserved: $([int64]$before.importBatches)/$([int64]$before.rawEvents)"

if (-not $Execute) {
    Write-Host "Preview only; no backup was created and no row was changed." -ForegroundColor Green
    Write-Host "Run again with -Execute when the displayed target and counts are correct." -ForegroundColor Yellow
    return
}

Write-Warning "This permanently removes local TEST Subject rows and their projections after creating a sensitive backup."
$acknowledgement = Read-Host "Type CLEAR_ZERO2_LOCAL_TEST_SUBJECT_DATA to continue"
if ($acknowledgement -cne "CLEAR_ZERO2_LOCAL_TEST_SUBJECT_DATA") {
    throw "The exact reset acknowledgement was not provided. No row was changed."
}

$resolvedBackupRoot = if ([System.IO.Path]::IsPathRooted($BackupRoot)) {
    [System.IO.Path]::GetFullPath($BackupRoot)
}
else {
    [System.IO.Path]::GetFullPath((Join-Path $projectRoot $BackupRoot))
}
$projectPrefix = $projectRoot + [System.IO.Path]::DirectorySeparatorChar
if (
    $resolvedBackupRoot.Equals($projectRoot, [System.StringComparison]::OrdinalIgnoreCase) -or
    $resolvedBackupRoot.StartsWith($projectPrefix, [System.StringComparison]::OrdinalIgnoreCase)
) {
    throw "BackupRoot must remain outside the repository. No row was changed."
}

$npmCommand = if (Get-Command npm.cmd -ErrorAction SilentlyContinue) {
    "npm.cmd"
}
else {
    "npm"
}

Write-Host "Creating a sensitive backup before reset..." -ForegroundColor Cyan
$backupStartedAt = (Get-Date).ToUniversalTime().AddSeconds(-5)
& $npmCommand run ops:backup -- --output $resolvedBackupRoot
if ($LASTEXITCODE -ne 0) {
    throw "The mandatory backup failed. No row was changed."
}
$backupManifest = Get-ChildItem -LiteralPath $resolvedBackupRoot `
    -Filter "manifest.json" -File -Recurse |
    Where-Object { $_.LastWriteTimeUtc -ge $backupStartedAt } |
    Sort-Object LastWriteTimeUtc -Descending |
    Select-Object -First 1
if ($null -eq $backupManifest) {
    throw "The completed backup manifest could not be confirmed. No row was changed."
}

$resetError = $null
$restartError = $null
$restoreRequired = $false
try {
    Write-Host "Stopping local writer services..." -ForegroundColor Cyan
    $restoreRequired = $true
    & docker compose stop --timeout 600 web api worker
    if ($LASTEXITCODE -ne 0) {
        throw "The local writer services could not be stopped."
    }

    Write-Host "Clearing local TEST subject and projection data in one transaction..." -ForegroundColor Cyan
    Get-Content -LiteralPath ".\scripts\clear-local-test-subject-data.sql" -Raw |
        & docker compose exec -T db sh -c `
            'psql -X -P pager=off -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
    if ($LASTEXITCODE -ne 0) {
        throw "The transactional local TEST reset failed."
    }
}
catch {
    $resetError = $_
}
finally {
    if ($restoreRequired) {
        try {
            Write-Host "Restoring the fail-closed local stack..." -ForegroundColor Cyan
            & $npmCommand run dev:up -- --skip-build
            if ($LASTEXITCODE -ne 0) {
                throw "The fail-closed local stack could not be restored."
            }
            & $npmCommand run dev:verify
            if ($LASTEXITCODE -ne 0) {
                throw "The restored local stack did not pass verification."
            }
            foreach ($service in @("api", "worker")) {
                & docker compose exec -T $service node -e `
                    "if(process.env.C1_API_SYNC_ENABLED!=='false'||process.env.C1_SYNC_SCHEDULE_ENABLED!=='false')process.exit(2)"
                if ($LASTEXITCODE -ne 0) {
                    throw "The restored $service service is not fail-closed."
                }
            }
        }
        catch {
            $restartError = $_
        }
    }
}

if ($null -ne $resetError) {
    throw "Local TEST reset failed; the backup remains available: $($resetError.Exception.Message)"
}
if ($null -ne $restartError) {
    throw "Subject data was cleared, but stack restoration requires attention: $($restartError.Exception.Message)"
}

$after = Read-DatabaseState
Assert-ZeroSubjectState -State $after
Assert-PreservedState -Before $before -After $after

Write-Host "Local TEST subject-data reset passed." -ForegroundColor Green
Write-Host "Subjects, snapshots, mapped projections, subject status rows, subject audit rows, and TEST cursors are now empty." -ForegroundColor Green
Write-Host "Users, sites, configuration versions, default filters, saved views, import history, and raw events were preserved." -ForegroundColor Green
Write-Host "Clinical One API sync and automatic scheduling are disabled after the reset." -ForegroundColor Green
Write-Host "Sensitive backup manifest: $($backupManifest.FullName)" -ForegroundColor Yellow
Write-Host "Open http://127.0.0.1:8080 and press Ctrl+F5 to test the empty UI state." -ForegroundColor Cyan
