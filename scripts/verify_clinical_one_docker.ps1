param(
  [string]$BaseUrl = "",
  [int]$ApiPort = 3100,
  [int]$WebPort = 8180,
  [string]$AdminEmail = "admin@zero2.local",
  [string]$AdminPassword = "Password123!",
  [string]$ProjectName = "zero2-c1-e2e",
  [int]$WaitTimeoutSeconds = 240,
  [switch]$SkipBuild,
  [switch]$KeepStack
)

$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$EffectiveBaseUrl = if ($BaseUrl) { $BaseUrl } else { "http://localhost:$ApiPort/api/v1" }
$BaseCompose = Join-Path $ProjectRoot "docker-compose.yml"
$E2eCompose = Join-Path $ProjectRoot "docker-compose.c1-e2e.yml"
$EnvPath = Join-Path $ProjectRoot ".env"
$Compose = @(
  "compose",
  "--project-name", $ProjectName,
  "--file", $BaseCompose,
  "--file", $E2eCompose
)

function Assert-ExitCode([string]$Step) {
  if ($LASTEXITCODE -ne 0) { throw "$Step failed with exit code $LASTEXITCODE" }
}

function Get-ContainerId([string]$Service) {
  $id = (& docker @Compose ps --all --quiet $Service).Trim()
  Assert-ExitCode "Resolve $Service container"
  if (-not $id) { throw "No container exists for service $Service" }
  return $id
}

function Wait-Healthy {
  $deadline = [DateTimeOffset]::UtcNow.AddSeconds($WaitTimeoutSeconds)
  while ([DateTimeOffset]::UtcNow -lt $deadline) {
    $ready = $true
    foreach ($service in @("storage-init", "migrate")) {
      $id = Get-ContainerId $service
      $state = (& docker inspect --format "{{.State.Status}}|{{.State.ExitCode}}" $id).Trim()
      Assert-ExitCode "Inspect $service"
      $parts = $state.Split("|")
      if ($parts[0] -eq "exited" -and $parts[1] -ne "0") {
        throw "$service exited with code $($parts[1])"
      }
      if ($parts[0] -ne "exited" -or $parts[1] -ne "0") { $ready = $false }
    }
    foreach ($service in @("db", "api", "worker", "web")) {
      $id = Get-ContainerId $service
      $health = (& docker inspect --format `
        "{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}" $id).Trim()
      Assert-ExitCode "Inspect $service health"
      if ($health -eq "unhealthy") { throw "$service became unhealthy" }
      if ($health -ne "healthy") { $ready = $false }
    }
    if ($ready) { return }
    Start-Sleep -Seconds 2
  }
  throw "The isolated Clinical One E2E stack did not become healthy"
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

Push-Location $ProjectRoot
$oldBaseUrl = $env:ZERO2_E2E_BASE_URL
$oldEmail = $env:ZERO2_E2E_ADMIN_EMAIL
$oldPassword = $env:ZERO2_E2E_ADMIN_PASSWORD
$oldTimeout = $env:ZERO2_E2E_TIMEOUT_SECONDS
$oldApiPort = $env:API_PORT
$oldWebPort = $env:WEB_PORT
try {
  $env:API_PORT = [string]$ApiPort
  $env:WEB_PORT = [string]$WebPort
  Write-Host "[1/4] Validating the isolated Compose model"
  & docker @Compose config --quiet
  Assert-ExitCode "docker compose config"

  Write-Host "[2/4] Starting PostgreSQL, API, worker, and web containers"
  $up = @("up", "--detach")
  if (-not $SkipBuild) { $up += "--build" }
  & docker @Compose @up
  Assert-ExitCode "docker compose up"
  Wait-Healthy
  & docker @Compose exec -T api npm run db:verify
  Assert-ExitCode "Database migration and seed verification"

  Write-Host "[3/4] Running fixture-to-dashboard acceptance checks"
  $env:ZERO2_E2E_BASE_URL = $EffectiveBaseUrl
  $env:ZERO2_E2E_ADMIN_EMAIL = $AdminEmail
  $env:ZERO2_E2E_ADMIN_PASSWORD = $AdminPassword
  $env:ZERO2_E2E_TIMEOUT_SECONDS = [string]$WaitTimeoutSeconds
  & npm run c1:e2e
  Assert-ExitCode "Clinical One E2E request flow"

  Write-Host "[4/4] Confirming all long-running services remain healthy"
  foreach ($service in @("db", "api", "worker", "web")) {
    $id = Get-ContainerId $service
    $health = (& docker inspect --format "{{.State.Health.Status}}" $id).Trim()
    if ($health -ne "healthy") { throw "$service health is $health" }
  }
  Write-Host "Clinical One Docker/PostgreSQL verification passed."
} catch {
  Write-Warning "Clinical One verification failed. Recent logs follow."
  & docker @Compose logs --tail 200 db migrate api worker web
  throw
} finally {
  $env:ZERO2_E2E_BASE_URL = $oldBaseUrl
  $env:ZERO2_E2E_ADMIN_EMAIL = $oldEmail
  $env:ZERO2_E2E_ADMIN_PASSWORD = $oldPassword
  $env:ZERO2_E2E_TIMEOUT_SECONDS = $oldTimeout
  $env:API_PORT = $oldApiPort
  $env:WEB_PORT = $oldWebPort
  if (-not $KeepStack) {
    Write-Host "Removing only the isolated $ProjectName containers and volumes"
    & docker @Compose down --volumes --remove-orphans
  }
  Pop-Location
}
