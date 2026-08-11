Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $projectRoot

if (-not (Test-Path -LiteralPath ".env" -PathType Leaf)) {
    throw "Missing project .env. Run npm run dev:setup first."
}
& docker info --format "{{.ServerVersion}}" | Out-Null
if ($LASTEXITCODE -ne 0) {
    throw "Docker Desktop is not running or its Linux container engine is unavailable."
}

Write-Host "This stops Clinical One API sync and automatic scheduling." -ForegroundColor Yellow
Write-Host "Existing subjects, snapshots, filters, audit records, and credentials are retained." -ForegroundColor Yellow
$acknowledgement = Read-Host "Type DISABLE_ZERO2_CLINICAL_ONE_SYNC to continue"
if ($acknowledgement -cne "DISABLE_ZERO2_CLINICAL_ONE_SYNC") {
    throw "Disable acknowledgement was not provided. No runtime setting was changed."
}

$composeFiles = @(
    "-f", "docker-compose.yml",
    "-f", "docker-compose.c1-sync-disabled.yml"
)

Write-Host "Restoring the explicit fail-closed API and worker." -ForegroundColor Cyan
& docker compose @composeFiles config --quiet
if ($LASTEXITCODE -ne 0) {
    throw "The fail-closed Compose configuration is invalid."
}
& docker compose @composeFiles up --detach --no-deps --force-recreate api worker
if ($LASTEXITCODE -ne 0) {
    throw "The fail-closed API and worker could not be restored."
}
& npm.cmd run dev:verify
if ($LASTEXITCODE -ne 0) {
    throw "The restored application stack did not pass verification."
}

$env:C1_SYNC_DISABLE_ACKNOWLEDGE = "DISABLE_ZERO2_CLINICAL_ONE_SYNC"
try {
    & node --env-file-if-exists=.env scripts/disable-clinical-one-sync.mjs
    if ($LASTEXITCODE -ne 0) {
        throw "The durable automatic schedule could not be disabled."
    }
}
finally {
    Remove-Item Env:C1_SYNC_DISABLE_ACKNOWLEDGE -ErrorAction SilentlyContinue
}

foreach ($service in @("api", "worker")) {
    & docker compose @composeFiles exec -T $service node -e `
        "if(process.env.C1_API_SYNC_ENABLED==='true'||process.env.C1_SYNC_SCHEDULE_ENABLED==='true'||process.env.C1_UAT_ACTIVE==='true'||process.env.C1_APPROVED_SUBJECT_UAT_ACTIVE==='true'||process.env.C1_LIVE_DEMO_SUBJECT_SCOPE_ACTIVE==='true')process.exit(2)"
    if ($LASTEXITCODE -ne 0) {
        throw "The $service container is not fail-closed."
    }
}

Write-Host "Clinical One sync is disabled and the automatic schedule is off." -ForegroundColor Green
Write-Host "Existing local data and the external/runtime credential file were not deleted." -ForegroundColor Green
