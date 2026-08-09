Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $projectRoot

Write-Host "This restores the base fail-closed API and worker runtime." -ForegroundColor Yellow
$acknowledgement = Read-Host "Type DISABLE_ZERO2_MANUAL_TEST_SYNC to continue"
if ($acknowledgement -cne "DISABLE_ZERO2_MANUAL_TEST_SYNC") {
    throw "Disable acknowledgement was not provided. No runtime setting was changed."
}

& docker compose -f docker-compose.yml up --detach --no-deps --force-recreate api worker
if ($LASTEXITCODE -ne 0) {
    throw "The base API and worker could not be restored."
}
& npm.cmd run dev:verify
if ($LASTEXITCODE -ne 0) {
    throw "The restored base stack did not pass verification."
}
& docker compose -f docker-compose.yml exec -T api node -e "const fs=require('node:fs');if(process.env.C1_API_SYNC_ENABLED==='true'||process.env.C1_SYNC_SCHEDULE_ENABLED==='true'||fs.existsSync('/run/secrets/clinical_one.json'))process.exit(2)"
if ($LASTEXITCODE -ne 0) {
    throw "The restored API container is not fail-closed."
}

Write-Host "The base fail-closed runtime has been restored." -ForegroundColor Green
