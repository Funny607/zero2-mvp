param(
    [string]$CredentialPath = "",
    [string]$AcceptanceId = ""
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $projectRoot

$mappingVersion = "zero2-test-stage1-1.0.0.37-v6"

function Get-ProjectEnvValue {
    param([string]$Name)

    if (-not (Test-Path -LiteralPath ".env" -PathType Leaf)) {
        return ""
    }
    $escapedName = [regex]::Escape($Name)
    $line = Get-Content -LiteralPath ".env" |
        Where-Object { $_ -match "^\s*${escapedName}=" } |
        Select-Object -First 1
    if ($null -eq $line) {
        return ""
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

function Test-PathInsideProject {
    param([string]$Path)

    $projectPrefix = $projectRoot + [System.IO.Path]::DirectorySeparatorChar
    return (
        $Path.Equals($projectRoot, [System.StringComparison]::OrdinalIgnoreCase) -or
        $Path.StartsWith($projectPrefix, [System.StringComparison]::OrdinalIgnoreCase)
    )
}

function Read-ValidatedCredential {
    param([string]$Path)

    $item = Get-Item -LiteralPath $Path -Force
    if (-not $item.PSIsContainer -and $item.Length -gt 0 -and $item.Length -le 16384) {
        if (($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
            throw "Credential file links are not accepted."
        }
        $document = Get-Content -LiteralPath $item.FullName -Raw | ConvertFrom-Json
        $keys = @($document.PSObject.Properties.Name | Sort-Object)
        if (
            $keys.Count -eq 2 -and
            $keys[0] -ceq "clientId" -and
            $keys[1] -ceq "clientSecret" -and
            $document.clientId -is [string] -and
            $document.clientSecret -is [string] -and
            $document.clientId.Length -gt 0 -and
            $document.clientSecret.Length -gt 0 -and
            $document.clientId.Length -le 4096 -and
            $document.clientSecret.Length -le 4096 -and
            $document.clientId -ceq $document.clientId.Trim() -and
            $document.clientSecret -ceq $document.clientSecret.Trim()
        ) {
            return $document
        }
    }
    throw "Credential JSON must contain exactly clientId and clientSecret."
}

function Copy-CredentialOutsideProject {
    param(
        [string]$SourcePath,
        [object]$Credential
    )

    $directory = Join-Path (Split-Path $projectRoot -Parent) "zero2-runtime-secrets"
    New-Item -ItemType Directory -Path $directory -Force | Out-Null
    $destination = Join-Path $directory "clinical_one.json"
    $temporary = Join-Path $directory (".clinical_one_{0}.tmp" -f [guid]::NewGuid().ToString("N"))
    try {
        $safeDocument = [ordered]@{
            clientId = [string]$Credential.clientId
            clientSecret = [string]$Credential.clientSecret
        } | ConvertTo-Json -Compress
        [System.IO.File]::WriteAllText(
            $temporary,
            $safeDocument + [Environment]::NewLine,
            [System.Text.UTF8Encoding]::new($false)
        )
        Move-Item -LiteralPath $temporary -Destination $destination -Force
    }
    finally {
        Remove-Item -LiteralPath $temporary -Force -ErrorAction SilentlyContinue
    }
    Write-Host "A credential file found inside the project was copied to the external runtime-secret directory." -ForegroundColor Yellow
    Write-Host "Remove the original in-project credential file after this run." -ForegroundColor Yellow
    return (Resolve-Path -LiteralPath $destination).Path
}

function Resolve-CredentialPath {
    param([string]$RequestedPath)

    $candidates = [System.Collections.Generic.List[string]]::new()
    if (-not [string]::IsNullOrWhiteSpace($RequestedPath)) {
        $candidates.Add($RequestedPath.Trim().Trim('"'))
    }
    else {
        foreach ($name in @(
            "C1_HOST_CREDENTIAL_FILE",
            "C1_CREDENTIAL_FILE",
            "C1_ADMIN_CREDENTIAL_STORE"
        )) {
            $processValue = [Environment]::GetEnvironmentVariable($name)
            $projectValue = Get-ProjectEnvValue -Name $name
            if (-not [string]::IsNullOrWhiteSpace($processValue)) {
                $candidates.Add($processValue.Trim())
            }
            if (-not [string]::IsNullOrWhiteSpace($projectValue)) {
                $candidates.Add($projectValue.Trim())
            }
        }
        $discoveryValues = @(
            [Environment]::GetEnvironmentVariable("C1_CREDENTIAL_DISCOVERY_PATHS"),
            (Get-ProjectEnvValue -Name "C1_CREDENTIAL_DISCOVERY_PATHS")
        )
        foreach ($configured in @($discoveryValues -split '\|')) {
            if (-not [string]::IsNullOrWhiteSpace($configured)) {
                $candidates.Add($configured.Trim())
            }
        }
        $candidates.Add((Join-Path (Split-Path $projectRoot -Parent) "clinical_one.json"))
        $candidates.Add((Join-Path (Split-Path $projectRoot -Parent) "clinical\clinical_one.json"))
        $candidates.Add((Join-Path $projectRoot "clinical_one.json"))
        $candidates.Add((Join-Path $projectRoot "config\clinical_one.json"))
        $candidates.Add((Join-Path (Split-Path $projectRoot -Parent) "zero2-runtime-secrets\clinical_one.json"))
    }

    $seen = [System.Collections.Generic.HashSet[string]]::new(
        [System.StringComparer]::OrdinalIgnoreCase
    )
    foreach ($candidate in $candidates) {
        $absolute = if ([System.IO.Path]::IsPathRooted($candidate)) {
            $candidate
        }
        else {
            Join-Path $projectRoot $candidate
        }
        if (-not $seen.Add([System.IO.Path]::GetFullPath($absolute))) {
            continue
        }
        if (-not (Test-Path -LiteralPath $absolute -PathType Leaf)) {
            continue
        }
        try {
            $resolved = (Resolve-Path -LiteralPath $absolute).Path
            $credential = Read-ValidatedCredential -Path $resolved
            if (Test-PathInsideProject -Path $resolved) {
                $external = Copy-CredentialOutsideProject `
                    -SourcePath $resolved `
                    -Credential $credential
                $credential = $null
                return $external
            }
            $credential = $null
            return $resolved
        }
        catch {
            if (-not [string]::IsNullOrWhiteSpace($RequestedPath)) {
                throw "The requested Clinical One credential file is invalid: $($_.Exception.Message)"
            }
        }
    }

    $entered = Read-Host "Clinical One credential JSON path"
    if ([string]::IsNullOrWhiteSpace($entered)) {
        throw "No valid Clinical One credential file was found."
    }
    return Resolve-CredentialPath -RequestedPath $entered
}

function Inspect-Acceptance {
    param([string]$Id)

    $previousPreference = $PSNativeCommandUseErrorActionPreference
    $PSNativeCommandUseErrorActionPreference = $false
    try {
        $output = @(
            & node --import tsx scripts/inspect-clinical-one-uat-acceptance.ts `
                --acceptance-id $Id 2>$null
        )
        $exitCode = $LASTEXITCODE
    }
    finally {
        $PSNativeCommandUseErrorActionPreference = $previousPreference
    }
    if ($exitCode -ne 0) {
        return $null
    }
    try {
        return (($output -join [Environment]::NewLine) | ConvertFrom-Json)
    }
    catch {
        return $null
    }
}

function Test-AcceptanceScope {
    param([object]$Inspection)

    return (
        $null -ne $Inspection -and
        $Inspection.outcome -eq "VALID" -and
        $Inspection.mappingVersion -eq $mappingVersion -and
        $Inspection.authorizations.manualIncrementalTestSync -eq $true -and
        $Inspection.authorizations.manualFullTestSync -eq $true -and
        $Inspection.authorizations.manualReprocessTestSync -eq $true -and
        $Inspection.authorizations.productionSync -eq $false
    )
}

function Resolve-Acceptance {
    param([string]$RequestedId)

    if (-not [string]::IsNullOrWhiteSpace($RequestedId)) {
        if ($RequestedId -notmatch '^[a-z0-9][a-z0-9-]{2,99}$') {
            throw "AcceptanceId has an invalid format."
        }
        $inspection = Inspect-Acceptance -Id $RequestedId
        if (-not (Test-AcceptanceScope -Inspection $inspection)) {
            throw "The requested v6 all-subject TEST acceptance record is invalid."
        }
        return $inspection
    }

    $records = @(
        Get-ChildItem -LiteralPath ".\config\clinical-one\uat-acceptance" `
            -File -Filter "*.json" |
            Sort-Object LastWriteTimeUtc -Descending
    )
    foreach ($record in $records) {
        $inspection = Inspect-Acceptance -Id $record.BaseName
        if (Test-AcceptanceScope -Inspection $inspection) {
            return $inspection
        }
    }
    throw "No valid v6 all-subject TEST acceptance record was found."
}

if (-not (Test-Path -LiteralPath ".env" -PathType Leaf)) {
    throw "Missing project .env. Run npm run dev:setup first."
}
& docker info --format "{{.ServerVersion}}" | Out-Null
if ($LASTEXITCODE -ne 0) {
    throw "Docker Desktop is not running or its Linux container engine is unavailable."
}

$resolvedCredentialPath = Resolve-CredentialPath -RequestedPath $CredentialPath
$inspection = Resolve-Acceptance -RequestedId $AcceptanceId

Write-Host "This enables Clinical One TEST sync for every accessible subject." -ForegroundColor Yellow
Write-Host "Manual FULL, INCREMENTAL, and REPROCESS become available." -ForegroundColor Yellow
Write-Host "No sync run is queued and the automatic schedule stays disabled." -ForegroundColor Yellow
Write-Host "Production sync remains blocked." -ForegroundColor Yellow
$acknowledgement = Read-Host "Type ENABLE_ZERO2_ALL_SUBJECT_TEST_SYNC to continue"
if ($acknowledgement -cne "ENABLE_ZERO2_ALL_SUBJECT_TEST_SYNC") {
    throw "Activation acknowledgement was not provided. No runtime setting was changed."
}

Write-Host "Preparing the base stack." -ForegroundColor Cyan
& npm.cmd run dev:up
if ($LASTEXITCODE -ne 0) {
    throw "The base stack did not verify successfully."
}

$environmentNames = @(
    "C1_HOST_CREDENTIAL_FILE",
    "C1_SYNC_UAT_ACCEPTANCE_ID",
    "C1_SYNC_UAT_ACCEPTANCE_FINGERPRINT"
)
$previousEnvironment = @{}
foreach ($name in $environmentNames) {
    $existing = Get-Item -LiteralPath "Env:$name" -ErrorAction SilentlyContinue
    $previousEnvironment[$name] = if ($null -eq $existing) { $null } else { $existing.Value }
}

$composeFiles = @(
    "-f", "docker-compose.yml",
    "-f", "docker-compose.c1-all-subject-test.yml"
)
$disabledComposeFiles = @(
    "-f", "docker-compose.yml",
    "-f", "docker-compose.c1-sync-disabled.yml"
)
$activated = $false
try {
    $env:C1_HOST_CREDENTIAL_FILE = $resolvedCredentialPath
    $env:C1_SYNC_UAT_ACCEPTANCE_ID = [string]$inspection.acceptanceId
    $env:C1_SYNC_UAT_ACCEPTANCE_FINGERPRINT = [string]$inspection.acceptanceFingerprint

    Write-Host "Stopping API and worker while the durable schedule is made manual-only." -ForegroundColor Cyan
    & docker compose stop api worker
    if ($LASTEXITCODE -ne 0) {
        throw "The base API and worker could not be stopped before activation."
    }

    $manualOnlySql = @'
\set ON_ERROR_STOP on
BEGIN;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "ClinicalOneSyncRun"
    WHERE mode = 'test'
      AND status IN ('PENDING', 'RUNNING', 'RETRY_WAIT')
  ) THEN
    RAISE EXCEPTION 'C1_MANUAL_UI_ENABLE_REFUSED_ACTIVE_SYNC';
  END IF;
END
$$;
UPDATE "ClinicalOneSyncConfiguration"
SET
  "scheduleEnabled" = false,
  "nextRunAt" = NULL,
  "updatedAt" = CURRENT_TIMESTAMP
WHERE mode = 'test';
COMMIT;
SELECT CASE
  WHEN EXISTS (
    SELECT 1
    FROM "ClinicalOneSyncConfiguration"
    WHERE mode = 'test' AND "scheduleEnabled" = true
  ) THEN 'SCHEDULE_ENABLED'
  ELSE 'SCHEDULE_DISABLED'
END;
'@
    $scheduleResult = @(
        $manualOnlySql | & docker compose exec -T db sh -c `
            'psql -X --quiet --tuples-only --no-align -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
    )
    if (
        $LASTEXITCODE -ne 0 -or
        -not ($scheduleResult -contains "SCHEDULE_DISABLED")
    ) {
        throw "The durable Clinical One schedule could not be verified as disabled."
    }

    & docker compose @composeFiles config --quiet
    if ($LASTEXITCODE -ne 0) {
        throw "The all-subject TEST Compose configuration is invalid."
    }
    & docker compose @composeFiles up --detach --build --no-deps --force-recreate api worker
    if ($LASTEXITCODE -ne 0) {
        throw "The all-subject TEST API and worker could not be started."
    }
    & npm.cmd run dev:verify
    if ($LASTEXITCODE -ne 0) {
        throw "The enabled application stack did not pass verification."
    }
    foreach ($service in @("api", "worker")) {
        & docker compose @composeFiles exec -T $service node -e `
            "if(process.env.C1_API_SYNC_ENABLED!=='true'||process.env.C1_SYNC_MODE!=='test'||process.env.C1_SYNC_SCHEDULE_ENABLED!=='false'||process.env.C1_LIVE_DEMO_SUBJECT_SCOPE_ACTIVE!=='false'||process.env.C1_APPROVED_SUBJECT_UAT_ACTIVE!=='false'||process.env.C1_CREDENTIAL_FILE!=='/run/secrets/clinical_one.json')process.exit(2)"
        if ($LASTEXITCODE -ne 0) {
            throw "The $service container does not have the required all-subject TEST boundary."
        }
    }
    $activated = $true
}
finally {
    if (-not $activated) {
        Write-Warning "Activation failed. Restoring the explicit fail-closed runtime."
        & docker compose @disabledComposeFiles up --detach --no-deps --force-recreate api worker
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

Write-Host "Clinical One all-subject TEST sync is enabled." -ForegroundColor Green
Write-Host "No sync was started automatically; automatic scheduling is disabled." -ForegroundColor Green
Write-Host "Use the Synchronisation page for manual runs, or configure the schedule deliberately." -ForegroundColor Cyan
Write-Host "Open http://127.0.0.1:8080" -ForegroundColor Cyan
