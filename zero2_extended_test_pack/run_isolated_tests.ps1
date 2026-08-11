param(
  [int]$WaitTimeoutSeconds = 300
)

$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$VerifierPath = Join-Path $ProjectRoot "scripts\verify_docker_stack.ps1"
$EnvPath = Join-Path $ProjectRoot ".env"

function Get-FreeTcpPort {
  $listener = [System.Net.Sockets.TcpListener]::new(
    [System.Net.IPAddress]::Loopback,
    0
  )
  try {
    $listener.Start()
    return ([System.Net.IPEndPoint]$listener.LocalEndpoint).Port
  } finally {
    $listener.Stop()
  }
}

function Restore-EnvironmentValue {
  param(
    [string]$Name,
    [AllowNull()][string]$Value
  )
  if ($null -eq $Value) {
    Remove-Item -LiteralPath "Env:$Name" -ErrorAction SilentlyContinue
  } else {
    Set-Item -LiteralPath "Env:$Name" -Value $Value
  }
}

foreach ($command in @("docker", "pwsh")) {
  if (-not (Get-Command $command -ErrorAction SilentlyContinue)) {
    throw "Required command was not found: $command"
  }
}
if (-not (Test-Path -LiteralPath $VerifierPath -PathType Leaf)) {
  throw "Docker verification script not found: $VerifierPath"
}
if (-not (Test-Path -LiteralPath $EnvPath -PathType Leaf)) {
  throw "Missing .env. Run npm run dev:setup first."
}

$Timestamp = (Get-Date).ToUniversalTime().ToString("yyyyMMddHHmmss")
$ProjectName = "zero2-pytest-$Timestamp-$PID".ToLowerInvariant()
if ($ProjectName -notmatch "^[a-z0-9][a-z0-9_-]+$") {
  throw "Generated Compose project name is invalid."
}
$ApiPort = Get-FreeTcpPort
do { $WebPort = Get-FreeTcpPort } while ($WebPort -eq $ApiPort)
$BaseUrl = "http://127.0.0.1:$ApiPort"
$WebUrl = "http://127.0.0.1:$WebPort"

$PreviousProjectName = $env:COMPOSE_PROJECT_NAME
$PreviousApiPort = $env:API_PORT
$PreviousWebPort = $env:WEB_PORT
$PreviousIsolationMarker = $env:ZERO2_ISOLATED_TEST_STACK
$TestExitCode = 1

Push-Location $ProjectRoot
try {
  $env:COMPOSE_PROJECT_NAME = $ProjectName
  $env:API_PORT = [string]$ApiPort
  $env:WEB_PORT = [string]$WebPort
  $env:ZERO2_ISOLATED_TEST_STACK = "1"

  Write-Host "Starting disposable ZERO2 test project $ProjectName"
  Write-Host "API: $BaseUrl"
  Write-Host "Web: $WebUrl"

  & pwsh -NoProfile -ExecutionPolicy Bypass -File $VerifierPath `
    -BaseUrl $BaseUrl `
    -WebUrl $WebUrl `
    -WaitTimeoutSeconds $WaitTimeoutSeconds `
    -RunExtendedTests `
    -StopAfter
  $TestExitCode = $LASTEXITCODE
  if ($TestExitCode -ne 0) {
    throw "Isolated Docker verification failed with exit code $TestExitCode"
  }
  Write-Host "Isolated ZERO2 API regression verification passed."
} finally {
  Write-Host "Removing only disposable project $ProjectName and its volumes"
  & docker compose -p $ProjectName down `
    --volumes `
    --remove-orphans `
    --timeout 30
  if (($LASTEXITCODE -ne 0) -and ($TestExitCode -eq 0)) {
    $TestExitCode = $LASTEXITCODE
  }

  Restore-EnvironmentValue "COMPOSE_PROJECT_NAME" $PreviousProjectName
  Restore-EnvironmentValue "API_PORT" $PreviousApiPort
  Restore-EnvironmentValue "WEB_PORT" $PreviousWebPort
  Restore-EnvironmentValue "ZERO2_ISOLATED_TEST_STACK" $PreviousIsolationMarker
  Pop-Location
}

exit $TestExitCode
