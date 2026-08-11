param(
  [string]$BaseUrl = "http://localhost:3000",
  [string]$WebUrl = "http://localhost:8080",
  [string]$AdminEmail = "admin@zero2.local",
  [string]$AdminPassword = "Password123!",
  [int]$WaitTimeoutSeconds = 240,
  [switch]$SkipBuild,
  [switch]$RunExtendedTests,
  [switch]$AllowPersistentTestData,
  [switch]$StopAfter
)

$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$EnvPath = Join-Path $ProjectRoot ".env"

function Assert-LastExitCode {
  param([string]$Step)
  if ($LASTEXITCODE -ne 0) {
    throw "$Step failed with exit code $LASTEXITCODE"
  }
}

function Get-ServiceContainerId {
  param([string]$Service)
  $containerId = (& docker compose ps --all --quiet $Service).Trim()
  Assert-LastExitCode "Resolve container for $Service"
  if (-not $containerId) { throw "No container exists for service $Service" }
  return $containerId
}

function Get-DatabaseVolumeName {
  try {
    $containerId = (& docker compose ps --all --quiet db).Trim()
    if (($LASTEXITCODE -ne 0) -or (-not $containerId)) { return "" }
    $volumeName = (& docker inspect --format `
      '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}' `
      $containerId).Trim()
    if (($LASTEXITCODE -ne 0) -or ($volumeName -notmatch '^[A-Za-z0-9][A-Za-z0-9_.-]*$')) {
      return ""
    }
    return $volumeName
  } catch {
    return ""
  }
}

function Write-DatabaseCredentialMismatchDiagnosis {
  param([string]$LogText)
  if ($LogText -notmatch '(?i)(\bP1000\b|password authentication failed)') { return }

  $volumeName = Get-DatabaseVolumeName
  if ($volumeName) {
    $removalCommand = "docker volume rm `"$volumeName`""
  } else {
    $removalCommand = "docker volume ls  # identify the ZERO2 PostgreSQL volume first"
  }

  Write-Warning @"
Database credential mismatch detected.
The existing PostgreSQL volume was initialized with a different password. Changing
POSTGRES_PASSWORD in .env does not update the password stored inside that database.

To preserve the database, restore the previous .env (or its matching database password),
then rerun this verification.

Only if this is disposable local test data, stop the stack and manually recreate the volume:
  npm run dev:down
  $removalCommand
  pwsh -NoProfile -ExecutionPolicy Bypass -File .\scripts\verify_docker_stack.ps1 -RunExtendedTests -WaitTimeoutSeconds $WaitTimeoutSeconds

WARNING: removing that volume permanently deletes its local database. This verifier never
removes Docker volumes automatically.
"@
}

function Assert-OneShotSucceeded {
  param([string]$Service)
  $containerId = Get-ServiceContainerId $Service
  $exitCode = (& docker inspect --format "{{.State.ExitCode}}" $containerId).Trim()
  Assert-LastExitCode "Inspect $Service"
  if ($exitCode -ne "0") { throw "$Service exited with code $exitCode" }
}

function Assert-Healthy {
  param([string]$Service)
  $containerId = Get-ServiceContainerId $Service
  $status = (& docker inspect --format "{{.State.Health.Status}}" $containerId).Trim()
  Assert-LastExitCode "Inspect health for $Service"
  if ($status -ne "healthy") { throw "$Service health is $status" }
}

function Wait-DeploymentHealthy {
  $deadline = [DateTimeOffset]::UtcNow.AddSeconds($WaitTimeoutSeconds)
  do {
    $oneShotsReady = $true
    foreach ($service in @("storage-init", "migrate")) {
      $containerId = Get-ServiceContainerId $service
      $state = (& docker inspect --format `
        "{{.State.Status}}|{{.State.ExitCode}}" $containerId).Trim()
      Assert-LastExitCode "Inspect state for $service"
      $parts = $state.Split("|")
      if (($parts[0] -eq "exited") -and ($parts[1] -ne "0")) {
        throw "$service exited with code $($parts[1])"
      }
      if (($parts[0] -ne "exited") -or ($parts[1] -ne "0")) {
        $oneShotsReady = $false
      }
    }

    $servicesHealthy = $true
    foreach ($service in @("db", "api", "worker", "web")) {
      $containerId = Get-ServiceContainerId $service
      $status = (& docker inspect --format `
        "{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}" `
        $containerId).Trim()
      Assert-LastExitCode "Inspect health for $service"
      if ($status -eq "unhealthy") { throw "$service became unhealthy" }
      if ($status -ne "healthy") { $servicesHealthy = $false }
    }

    if ($oneShotsReady -and $servicesHealthy) { return }
    Start-Sleep -Seconds 2
  } while ([DateTimeOffset]::UtcNow -lt $deadline)
  throw "Docker services did not become healthy within $WaitTimeoutSeconds seconds"
}

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  throw "Docker CLI was not found"
}
if (-not (Test-Path -LiteralPath $EnvPath -PathType Leaf)) {
  throw "Missing .env. Copy .env.example to .env and replace JWT_SECRET first."
}
$envContent = Get-Content -LiteralPath $EnvPath -Raw
if ($envContent -match `
    "JWT_SECRET=replace-this-with-a-random-secret-of-at-least-32-characters") {
  throw "The rejected example JWT_SECRET is still present in .env"
}
if ($envContent -match "POSTGRES_PASSWORD=replace-with-a-random-database-password") {
  throw "The example PostgreSQL password is still present in .env"
}
if (
  $RunExtendedTests -and
  $env:ZERO2_ISOLATED_TEST_STACK -ne "1" -and
  -not $AllowPersistentTestData
) {
  throw @"
The extended regression pack writes synthetic records. This verifier will not
run it against an unconfirmed persistent database.

Use the isolated command:
  .\zero2_extended_test_pack\run_isolated_tests.ps1

Only for an explicitly disposable current database, add:
  -AllowPersistentTestData
"@
}

Push-Location $ProjectRoot
try {
  Write-Host "[1/7] Validating the Docker Compose model"
  & docker compose config --quiet
  Assert-LastExitCode "docker compose config"
  $services = @(& docker compose config --services)
  Assert-LastExitCode "List Compose services"
  foreach ($required in @("db", "storage-init", "migrate", "api", "worker", "web")) {
    if ($services -notcontains $required) { throw "Missing Compose service: $required" }
  }

  Write-Host "[2/7] Building and starting the isolated service graph"
  $upArguments = @("compose", "up", "--detach")
  if (-not $SkipBuild) { $upArguments += "--build" }
  & docker @upArguments
  Assert-LastExitCode "docker compose up"
  Wait-DeploymentHealthy

  Write-Host "[3/7] Verifying one-shot initialization and service health"
  Assert-OneShotSucceeded "storage-init"
  Assert-OneShotSucceeded "migrate"
  foreach ($service in @("db", "api", "worker", "web")) { Assert-Healthy $service }
  & docker compose ps --all
  Assert-LastExitCode "docker compose ps"

  $webHealth = Invoke-WebRequest -UseBasicParsing -Uri "$($WebUrl.TrimEnd('/'))/web-health"
  if ($webHealth.StatusCode -ne 200) { throw "Web health endpoint failed" }
  $webDocument = Invoke-WebRequest -UseBasicParsing -Uri $WebUrl
  if ($webDocument.Content -notmatch "ZERO2 (?:Clinical )?Monitoring Dashboard") {
    throw "Web application shell was not served"
  }

  Write-Host "[4/7] Checking all committed Prisma migrations"
  & docker compose exec -T api ./node_modules/.bin/prisma migrate status
  Assert-LastExitCode "Prisma migration status"
  & docker compose exec -T api npm run db:verify
  Assert-LastExitCode "Database migration and seed verification"

  Write-Host "[5/7] Running the Phase 3 API/worker smoke path"
  & "$PSScriptRoot\smoke_test.ps1" `
    -BaseUrl $BaseUrl `
    -AdminEmail $AdminEmail `
    -AdminPassword $AdminPassword `
    -TimeoutSeconds $WaitTimeoutSeconds
  Assert-LastExitCode "Phase 3 Filter backend smoke test"

  Write-Host "[6/7] Confirming services remain healthy after background work"
  foreach ($service in @("db", "api", "worker", "web")) { Assert-Healthy $service }

  if ($RunExtendedTests) {
    Write-Host "[7/7] Running the extended API regression pack"
    $ExtendedTestPackRoot = Join-Path $ProjectRoot "zero2_extended_test_pack"
    $ExtendedTestScript = Join-Path $ExtendedTestPackRoot "run_extended_tests.ps1"
    if (-not (Test-Path -LiteralPath $ExtendedTestScript -PathType Leaf)) {
      throw "Extended API regression runner was not found: $ExtendedTestScript"
    }
    $extendedTestArguments = @(
      "-NoProfile",
      "-File",
      $ExtendedTestScript,
      "-BaseUrl",
      $BaseUrl
    )
    if ($AllowPersistentTestData) {
      $extendedTestArguments += "-AllowPersistentDatabase"
    }
    & pwsh @extendedTestArguments
    Assert-LastExitCode "Extended API regression pack"
  } else {
    Write-Host "[7/7] Extended API regression pack skipped (use -RunExtendedTests)"
  }

  Write-Host "ZERO2 Phase 3 Filter backend Docker verification passed."
} catch {
  $failure = $_
  Write-Warning "Phase 3 verification failed. Recent service logs follow."
  $logLines = @(& docker compose logs --tail 200 db storage-init migrate api worker web 2>&1)
  $logLines | ForEach-Object { Write-Host $_ }
  Write-DatabaseCredentialMismatchDiagnosis ($logLines | Out-String)
  throw $failure
} finally {
  if ($StopAfter) {
    Write-Host "Stopping containers while preserving named volumes"
    & docker compose down
  }
  Pop-Location
}
