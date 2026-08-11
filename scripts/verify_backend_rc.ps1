param(
  [string]$BaseUrl = "http://127.0.0.1:3000",
  [string]$WebUrl = "http://127.0.0.1:8080",
  [string]$AdminEmail = "admin@zero2.local",
  [string]$AdminPassword = "Password123!",
  [int]$WaitTimeoutSeconds = 300,
  [switch]$SkipBuild,
  [switch]$SkipExtendedTests,
  [switch]$SkipClinicalOne,
  [switch]$SkipDependencyAudit,
  [switch]$CreatePackage,
  [switch]$StopAfter
)

$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $PSScriptRoot

function Assert-LastExitCode {
  param([string]$Step)
  if ($LASTEXITCODE -ne 0) {
    throw "$Step failed with exit code $LASTEXITCODE"
  }
}

foreach ($command in @("node", "npm", "docker", "pwsh")) {
  if (-not (Get-Command $command -ErrorAction SilentlyContinue)) {
    throw "Required command was not found: $command"
  }
}

Push-Location $ProjectRoot
$oldBaseUrl = $env:ZERO2_RC_BASE_URL
$oldPassword = $env:ZERO2_RC_PASSWORD
try {
  Write-Host "[1/7] Running frozen source, OpenAPI, authorization, security, database, and reference-client checks"
  & npm.cmd run verify:all
  Assert-LastExitCode "Source Release Candidate verification"

  if ($SkipDependencyAudit) {
    Write-Host "[2/7] Dependency audits skipped by explicit request"
  } else {
    Write-Host "[2/7] Checking production and complete dependency trees"
    & npm.cmd audit --omit=dev --audit-level=high
    Assert-LastExitCode "Backend production dependency audit"
    & npm.cmd audit --audit-level=high
    Assert-LastExitCode "Backend complete dependency audit"
    & npm.cmd --prefix web audit --audit-level=high
    Assert-LastExitCode "Reference-client dependency audit"
  }

  Write-Host "[3/7] Running PostgreSQL, worker, import, Filter, and API end-to-end verification"
  $stackArguments = @{
    BaseUrl = $BaseUrl
    WebUrl = $WebUrl
    AdminEmail = $AdminEmail
    AdminPassword = $AdminPassword
    WaitTimeoutSeconds = $WaitTimeoutSeconds
  }
  if ($SkipBuild) { $stackArguments["SkipBuild"] = $true }
  if (-not $SkipExtendedTests) {
    $stackArguments["RunExtendedTests"] = $true
    # The release-candidate runtime is itself an acceptance environment. Make
    # its intentional synthetic writes explicit instead of bypassing the
    # persistent-database safeguard silently.
    $stackArguments["AllowPersistentTestData"] = $true
  }
  & "$PSScriptRoot\verify_docker_stack.ps1" @stackArguments
  Assert-LastExitCode "Main Docker/PostgreSQL acceptance"

  Write-Host "[4/7] Running five-role authorization, response, security, and performance checks"
  $env:ZERO2_RC_BASE_URL = "$($BaseUrl.TrimEnd('/'))/api/v1"
  $env:ZERO2_RC_PASSWORD = $AdminPassword
  & node scripts/verify-backend-rc-runtime.mjs
  Assert-LastExitCode "Release Candidate runtime gate"

  if ($SkipClinicalOne) {
    Write-Host "[5/7] Fixture Clinical One end-to-end verification skipped by explicit request"
  } else {
    Write-Host "[5/7] Running isolated Clinical One full, incremental, reprocess, and schedule verification"
    $clinicalArguments = @{
      AdminEmail = $AdminEmail
      AdminPassword = $AdminPassword
      WaitTimeoutSeconds = $WaitTimeoutSeconds
    }
    if ($SkipBuild) { $clinicalArguments["SkipBuild"] = $true }
    & "$PSScriptRoot\verify_clinical_one_docker.ps1" @clinicalArguments
    Assert-LastExitCode "Clinical One fixture acceptance"
  }

  Write-Host "[6/7] Confirming the primary stack remains operational"
  $system = Invoke-RestMethod `
    -Method Get `
    -Uri "$($BaseUrl.TrimEnd('/'))/api/v1/health/system"
  if ($system.status -ne "operational") {
    throw "Primary stack health is $($system.status) after Release Candidate verification"
  }

  if ($CreatePackage) {
    Write-Host "[7/7] Creating the reviewed backend Release Candidate archive"
    & npm.cmd run rc:package
    Assert-LastExitCode "Release Candidate packaging"
  } else {
    Write-Host "[7/7] Package creation skipped; use -CreatePackage after merging this change to main"
  }

  Write-Host "ZERO2 backend 2.8.0-rc.1 freeze and acceptance passed."
} catch {
  Write-Warning "Backend Release Candidate verification failed. Recent service logs follow."
  & docker compose logs --tail 200 db storage-init migrate api worker web
  throw
} finally {
  $env:ZERO2_RC_BASE_URL = $oldBaseUrl
  $env:ZERO2_RC_PASSWORD = $oldPassword
  if ($StopAfter) {
    Write-Host "Stopping the primary containers while preserving named volumes"
    & docker compose down
  }
  Pop-Location
}
